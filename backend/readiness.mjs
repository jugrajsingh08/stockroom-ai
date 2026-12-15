import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { isDeepStrictEqual } from "node:util";
let stage = "configuration",
  server,
  client;
const ensure = (ok) => {
  if (!ok) throw Error();
};
try {
  const { query, transaction } = await import("./dist/db.js");
  ensure(
    process.env.DB_MODE === "supabase" &&
      process.env.PROVISION_DEMO === "false" &&
      process.argv[2] === "--apply" &&
      new URL(process.env.DATABASE_URL).hostname.endsWith(
        ".pooler.supabase.com",
      ),
  );
  async function snapshot() {
    return transaction(async (q, protocol) => {
      ensure(protocol);
      await q("set transaction isolation level repeatable read, read only");
      const [row] = await q(`select
 (select jsonb_agg(p order by p.id) from products p) products,
 (select jsonb_agg(i order by i.product_id) from inventory i) inventory,
 (select jsonb_agg(s order by s.id) from sales s) sales,
 (select jsonb_agg(u order by u.id) from users u) users,
 (select jsonb_agg(jsonb_build_array(id,role,key_hash) order by id) from agents) agents`);
      return row;
    });
  }
  stage = "baseline";
  const before = await snapshot();
  ensure(before.products.some((p) => p.sku === "IX3088-500"));
  console.log(
    "TLS verified. Baseline products, inventory, sales and users:",
    before.products.length,
    before.inventory.length,
    before.sales.length,
    before.users.length,
  );
  const verify = async () => {
    const after = await snapshot();
    for (const k of ["products", "inventory", "sales", "agents"])
      ensure(isDeepStrictEqual(before[k], after[k]));
    for (const u of before.users)
      ensure(
        isDeepStrictEqual(
          u,
          after.users.find((x) => x.id === u.id),
        ),
      );
    console.log(
      "All original catalog, inventory, sales, human accounts including hashes and agent digests match.",
    );
  };
  stage = "migration";
  await import("./migrate.mjs");
  ensure(!process.exitCode);
  await verify();
  process.env.PORT = "43137";
  process.argv.push("--production");
  ({ server } = await import("./dist/index.js"));
  if (!server.listening) await once(server, "listening");
  const origin = "http://127.0.0.1:43137";
  async function request(path, h = {}, method = "GET", body, status = 200) {
    const r = await fetch(origin + "/api/" + path, {
      method,
      headers: { "Content-Type": "application/json", ...h },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
    if (r.status !== status) {
      console.log("Unexpected HTTP status", r.status);
      throw Error();
    }
    return r.json();
  }
  const auth = {};
  for (const role of ["admin", "manager", "analyst"]) {
    stage = role + " login";
    const data = await request("login", {}, "POST", {
      email: role + "@demo.test",
      password: process.env[role.toUpperCase() + "_PASSWORD"],
    });
    ensure(data.actor.role === role);
    auth[role] = { Authorization: "Bearer " + data.token };
    ensure(
      (await request("inventory", auth[role])).length ===
        before.products.filter((p) => !p.archived).length,
    );
    console.log(role, "login and inventory passed");
  }
  stage = "agent and MCP";
  const headers = { "X-API-Key": process.env.VIEWER_API_KEY };
  const grants = (await request("agent/v1", headers)).data.grants;
  client = new Client({ name: "stockroom-readiness", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
      requestInit: { headers },
    }),
  );
  ensure((await client.listTools()).tools.length === grants.length);
  const stock = await client.callTool({ name: "get_inventory", arguments: {} });
  ensure(stock.structuredContent.data.count === before.inventory.length);
  const metrics = await client.callTool({
    name: "get_dashboard_metrics",
    arguments: { days: 7 },
  });
  ensure(
    metrics.structuredContent.data.stock ===
      before.inventory.reduce((s, p) => s + p.stock, 0),
  );
  console.log(
    "Agent authenticated, MCP initialize, list and inventory / dashboard reads passed.",
  );
  stage = "temporary product";
  const sku = "CHECK-" + randomUUID().toUpperCase();
  try {
    const p = await request(
      "products",
      auth.admin,
      "POST",
      {
        name: "Temporary readiness check",
        sku,
        price: 1,
        category: "Test",
        source_url: "https://www.nike.com/",
      },
      201,
    );
    await request(
      "inventory/" + p.id,
      auth.analyst,
      "PATCH",
      { stock: 8 },
      403,
    );
    await request("inventory/" + p.id, auth.manager, "PATCH", { stock: 7 });
    ensure(
      (await request("inventory", auth.admin)).find((r) => r.sku === sku)
        .stock === 7,
    );
    await request("products/" + p.id, auth.manager, "DELETE", undefined, 403);
    await request("products/" + p.id, auth.admin, "DELETE");
    console.log(
      "Temporary create, stock update, forbidden operations and archive passed",
    );
  } finally {
    stage = "cleanup";
    await transaction(async (q) => {
      const [p] = await q(
        "select id from products where sku=$1 and name='Temporary readiness check' for update",
        [sku],
      );
      if (p) {
        await q("delete from inventory where product_id=$1", [p.id]);
        await q("delete from products where id=$1 and sku=$2", [p.id, sku]);
      }
    });
    await verify();
  }
  stage = "Gemini reads";
  for (const [message, name] of [
    [
      "Use get_low_stock_products to list stock below 10 units.",
      "get_low_stock_products",
    ],
    [
      "Use get_dashboard_metrics to report the last 7 days.",
      "get_dashboard_metrics",
    ],
  ]) {
    const r = await request("ai/chat", auth.analyst, "POST", { message });
    const result = r.results.find((x) => x.name === name);
    ensure(result && !result.approval);
    if (name === "get_low_stock_products")
      ensure(
        result.data.count ===
          before.inventory.filter((x) => x.stock < 10).length,
      );
    else ensure(result.data.revenue === metrics.structuredContent.data.revenue);
    console.log("Live Gemini matched", name);
  }
  await verify();
} catch (e) {
  console.error(
    "Stopped at",
    stage,
    /^[A-Z0-9_]{3,40}$/.test(e.code ?? "") ? e.code : "verification failed",
  );
  process.exitCode = 1;
} finally {
  await client?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await (await import("./dist/db.js")).closeDatabase();
}
