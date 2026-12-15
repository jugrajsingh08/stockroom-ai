// Run from the project root after building. Default mode is read-only.
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import { once } from "node:events";
import assert from "node:assert/strict";

let phase = "private configuration";
let server;
try {
  const env = parse(readFileSync(".env"));
  const action = process.argv[2] ?? "inspect";
  assert.ok(["inspect", "provision", "verify"].includes(action));
  assert.ok(env.DB_MODE === "supabase" && env.DATABASE_URL);
  for (const key of [
    "DATABASE_URL",
    "DB_MODE",
    "JWT_SECRET",
    "ADMIN_PASSWORD",
    "MANAGER_PASSWORD",
    "VIEWER_API_KEY",
    "DATABASE_CA_FILE",
    "PROVISION_DEMO",
  ]) {
    assert.ok(process.env[key] === undefined || process.env[key] === env[key]);
  }
  const uri = new URL(env.DATABASE_URL);
  assert.ok(/\.(supabase\.co|supabase\.com)$/.test(uri.hostname));
  assert.ok(!uri.search && !uri.hash && uri.password);
  assert.ok(env.JWT_SECRET?.length >= 32 && env.VIEWER_API_KEY?.length >= 32);
  for (const password of [env.ADMIN_PASSWORD, env.MANAGER_PASSWORD])
    assert.ok(password?.length >= 12 && Buffer.byteLength(password) <= 72);
  process.env.PROVISION_DEMO = action === "provision" ? "true" : "false";
  if (action === "verify") assert.equal(env.PROVISION_DEMO, "false");
  phase = "verified TLS connection";
  const { transaction, initialize } = await import("./dist/db.js");
  await transaction(async (q, protocol) => {
    assert.ok(["TLSv1.2", "TLSv1.3"].includes(protocol));
    if (action !== "provision") await q("SET TRANSACTION READ ONLY");
    await q("SET LOCAL search_path TO public");
    await q("SET LOCAL lock_timeout='5s'");
    const [tls] = await q(
      "select ssl from pg_stat_ssl where pid=pg_backend_pid()",
    );
    console.log(
      "Verified client TLS:",
      protocol,
      "PostgreSQL backend leg reports SSL:",
      tls?.ssl,
    );
    if (!uri.hostname.endsWith(".pooler.supabase.com"))
      assert.equal(tls?.ssl, true);
    phase = "schema inspection";
    if (action === "provision")
      await q("select pg_advisory_xact_lock(789043123)");
    const [state] = await q(`select count(*)::int as total,
      count(*) filter(where relname in ('products','inventory','sales','agents','users','audit_logs') and relkind='r' and relrowsecurity)::int as protected
      from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','v','m','f','S')`);
    console.log(
      "Public relations including sequences:",
      state.total,
      "Stockroom tables with RLS:",
      state.protected,
    );
    if (action === "inspect") return;
    const apply = async (file) => {
      const sql = readFileSync("backend/sql/" + file + ".sql", "utf8");
      assert.ok(/BEGIN;/.test(sql) && /COMMIT;\s*$/.test(sql));
      await q(sql.replace("BEGIN;", "").replace(/COMMIT;\s*$/, ""));
    };
    if (!state.total && action === "provision") {
      phase = "schema creation";
      await apply("schema");
    } else assert.equal(state.protected, 6);
    phase = "catalog inspection";
    const counts = async () =>
      (
        await q(`select (select count(*)::int from products) products,
      (select count(*)::int from inventory) inventory,(select count(*)::int from sales) sales`)
      )[0];
    const before = await counts();
    console.log("Existing counts", before);
    if (
      !before.products &&
      !before.sales &&
      !before.inventory &&
      action === "provision"
    ) {
      phase = "empty catalog seed";
      const [seq] = await q(
        "select last_value::int as n,is_called from products_id_seq",
      );
      assert.ok(seq.n === 1 && !seq.is_called);
      await apply("seed");
      assert.deepEqual(await counts(), {
        products: 15,
        inventory: 15,
        sales: 555,
      });
      console.log("Validated 15 products, 15 inventory rows and 555 sales");
    } else console.log("Seed skipped");
  });
  if (action !== "inspect") {
    phase = "account initialization";
    await initialize();
    process.env.PROVISION_DEMO = "false";
    phase = "application startup";
    process.env.PORT = "43129";
    ({ server } = await import("./dist/index.js"));
    if (!server.listening) await once(server, "listening");
    const api = async (
      path,
      headers = {},
      method = "GET",
      body,
      status = 200,
    ) => {
      const r = await fetch("http://127.0.0.1:43129/api/" + path, {
        method,
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      assert.equal(r.status, status);
      return r.json();
    };
    const actors = [];
    for (const role of ["admin", "manager"]) {
      phase = role + " login";
      const data = await api("login", {}, "POST", {
        email: role + "@demo.test",
        password: env[role.toUpperCase() + "_PASSWORD"],
      });
      assert.equal(data.actor.role, role);
      actors.push({ Authorization: "Bearer " + data.token });
      console.log(role, "login passed");
    }
    phase = "agent authentication";
    actors.push({ "x-api-key": env.VIEWER_API_KEY });
    assert.equal((await api("me", actors[2])).role, "viewer");
    phase = "RBAC and reads";
    await api("inventory", {}, "GET", undefined, 401);
    for (const [i, actor] of actors.entries()) {
      const inv = await api("inventory", actor);
      const sales = await api("sales", actor);
      const dashboard = await api("dashboard", actor);
      assert.equal(dashboard.products, inv.length);
      assert.equal(
        dashboard.stock,
        inv.reduce((s, p) => s + p.stock, 0),
      );
      await api("audit", actor, "GET", undefined, i === 0 ? 200 : 403);
      // Deliberately invalid inputs ensure permission tests cannot change business data.
      await api("products/0", actor, "DELETE", undefined, i === 0 ? 400 : 403);
      await api(
        "inventory/0",
        actor,
        "PATCH",
        { stock: -1 },
        i === 2 ? 403 : 400,
      );
      console.log(
        ["Admin", "Manager", "Viewer"][i],
        "RBAC passed. Inventory",
        inv.length,
        "sales",
        sales.length,
      );
    }
  }
  console.log(action, "passed");
} catch (error) {
  const code = String(error?.code ?? "");
  console.error(
    "Stopped at",
    phase,
    /^[A-Z0-9_]{3,55}$/.test(code) ? code : "check failed",
  );
  process.exitCode = 1;
} finally {
  server?.close();
}
