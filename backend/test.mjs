import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";
Object.assign(process.env, {
  DATABASE_URL: "",
  BRAND_CONFIG: "",
  DB_MODE: "embedded",
  NODE_ENV: "test",
  PORT: "43125",
  JWT_SECRET: randomUUID(),
  ADMIN_PASSWORD: randomUUID(),
  MANAGER_PASSWORD: randomUUID(),
  ANALYST_PASSWORD: randomUUID(),
  VIEWER_API_KEY: randomUUID(),
});
process.argv.push("--production");
const { server } = await import("./dist/index.js");
const base = "http://127.0.0.1:43125";
let vite;
try {
  const call = async (
    path,
    headers = {},
    method = "GET",
    body,
    status = 200,
  ) => {
    const binary = Buffer.isBuffer(body);
    const r = await fetch(base + "/api/" + path, {
      headers: {
        ...headers,
        "Content-Type": binary
          ? "application/octet-stream"
          : "application/json",
      },
      method,
      body: binary ? body : JSON.stringify(body),
    });
    assert.equal(r.status, status, path + " " + r.status);
    return path.includes("export")
      ? Buffer.from(await r.arrayBuffer())
      : r.json();
  };
  assert.match(await (await fetch(base + "/")).text(), /Stockroom/);
  assert.equal((await call("health")).status, "ok");
  await call("inventory", {}, "GET", undefined, 401);
  const login = async (role) => ({
    Authorization:
      "Bearer " +
      (
        await call("login", {}, "POST", {
          email: role + "@demo.test",
          password: process.env[role.toUpperCase() + "_PASSWORD"],
        })
      ).token,
  });
  const a = await login("admin"),
    m = await login("manager"),
    v = { "x-api-key": process.env.VIEWER_API_KEY };
  const inv = await call("inventory", v);
  assert.equal(inv.length, 15);
  const { query, initialize } = await import("./dist/db.js");
  await initialize();
  assert.equal((await query("select count(*)::int n from users"))[0].n, 3);
  assert.equal((await query("select count(*)::int n from agents"))[0].n, 1);
  await assert.rejects(
    query("update inventory set stock=-1 where product_id=1"),
    { code: "23514" },
  );
  await assert.rejects(
    query("insert into inventory(product_id) values(999999)"),
    { code: "23503" },
  );
  const sales = await call("sales", a);
  assert.equal(sales.length, 555);
  for (const days of [7, 30, 90]) {
    const d = await call("dashboard?days=" + days, m);
    const subset = sales.filter((s) => s.sold_on >= d.series[0].day);
    assert.equal(
      d.units,
      subset.reduce((sum, s) => sum + s.quantity, 0),
    );
    assert.equal(
      d.revenue,
      subset.reduce((sum, s) => sum + s.quantity * s.unit_price, 0),
    );
    assert.equal(
      d.stock,
      inv.reduce((sum, p) => sum + p.stock, 0),
    );
    assert.equal(d.low, inv.filter((p) => p.stock < 10).length);
  }
  await call(
    "login",
    {},
    "POST",
    { email: "admin@demo.test", password: randomUUID() },
    401,
  );
  await call("me", { Authorization: "Bearer invalid" }, "GET", undefined, 401);
  await call("me", { "x-api-key": randomUUID() }, "GET", undefined, 401);
  for (const actor of [m, v]) {
    await call("audit", actor, "GET", undefined, 403);
    await call("products", actor, "POST", {}, actor === m ? 400 : 403);
    await call("products/1", actor, "PUT", {}, actor === m ? 400 : 403);
    await call("products/1", actor, "DELETE", undefined, 403);
  }
  await call("sales/import", v, "POST", Buffer.from(""), 403);
  if (process.argv.includes("--browser")) {
    const { browserTest } = await import("./browser.mjs");
    await browserTest(base);
  }
  assert.equal((await call("dashboard", m)).series.length, 30);
  console.log("Seed sales:", sales.length);
  await call("products/1", m, "DELETE", undefined, 403);
  await call("inventory/1", v, "PATCH", { stock: 2 }, 403);
  await call("inventory/1", m, "PATCH", { stock: -1 }, 400);
  await call("inventory/1", m, "PATCH", { stock: 7 });
  const p = {
    sku: "TEST-1",
    name: "Example",
    category: "Shoes",
    source_url: "https://www.nike.com/",
    price: 12.34,
  };
  const { id } = await call("products", a, "POST", p, 201);
  await call("products", a, "POST", p, 409);
  await call("products/" + id, a, "PUT", { ...p, name: "Changed" });
  assert.equal(
    (await call("products", a)).find((x) => x.id === id).name,
    "Changed",
  );
  await call("products/" + id, a, "DELETE");
  assert.ok(!(await call("products", a)).some((x) => x.id === id));
  await call(
    "inventory/import",
    m,
    "POST",
    Buffer.from("sku,stock\nIX3088-500,66\nUNKNOWN,10"),
    400,
  );
  assert.equal((await call("inventory", m)).find((p) => p.id === 1).stock, 7);
  for (const kind of ["inventory", "sales"])
    for (const format of ["csv", "xlsx"]) {
      const data = await call(kind + "/export?format=" + format, m);
      assert.ok((await call(kind + "/import", m, "POST", data)).count > 0);
    }
  assert.ok((await call("audit", a)).length > 5);
  console.log(
    "Production, roles, CRUD, validation, rollback, file round trips and audit passed",
  );
  vite = await createServer({
    root: "frontend",
    server: { host: "127.0.0.1", port: 43124, strictPort: true },
  });
  await vite.listen();
  assert.equal(
    (await (await fetch("http://127.0.0.1:43124/api/health")).json()).status,
    "ok",
  );
  console.log("Vite proxy passed");
} finally {
  await vite?.close();
  server.close();
}
