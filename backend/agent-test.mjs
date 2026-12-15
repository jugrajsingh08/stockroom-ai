import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
Object.assign(process.env, {
  NODE_ENV: "test",
  BRAND_CONFIG: "",
  DB_MODE: "embedded",
  DATABASE_URL: "",
  PORT: "43131",
  JWT_SECRET: randomUUID(),
  ADMIN_PASSWORD: randomUUID(),
  MANAGER_PASSWORD: randomUUID(),
  ANALYST_PASSWORD: randomUUID(),
  VIEWER_API_KEY: randomUUID(),
});
process.argv.push("--production");
const { server } = await import("./dist/index.js");
if (!server.listening) await once(server, "listening");
const base = "http://127.0.0.1:43131";
const clients = [];
const v = "/api/agent/v1";
async function req(path, headers = {}, method = "GET", body, status = 200) {
  const r = await fetch(base + path, {
    headers: { ...headers, "Content-Type": "application/json" },
    method,
    body: JSON.stringify(body),
  });
  assert.equal(r.status, status, method + " " + path + " status " + r.status);
  return r.json();
}
async function human(role) {
  const r = await req("/api/login", {}, "POST", {
    email: role + "@demo.test",
    password: process.env[role.toUpperCase() + "_PASSWORD"],
  });
  return { Authorization: "Bearer " + r.token };
}
async function connect(transport) {
  const c = new Client({ name: "test", version: "1.0.0" });
  clients.push(c);
  await c.connect(transport);
  return c;
}
try {
  const admin = await human("admin"),
    manager = await human("manager"),
    analyst = await human("analyst");
  const viewer = { "x-api-key": process.env.VIEWER_API_KEY };
  await req("/api/agents", manager, "GET", undefined, 403);
  await req("/api/inventory/1", analyst, "PATCH", { stock: 9 }, 403);
  await req("/api/products", analyst, "POST", {}, 403);
  assert.equal(
    (await fetch(base + "/api/sales/export?format=csv", { headers: analyst }))
      .status,
    200,
  );
  const created = await req(
    "/api/products",
    manager,
    "POST",
    {
      name: "sample",
      sku: "TEST-2",
      category: "Test",
      price: 5,
      source_url: "https://example.org/",
    },
    201,
  );
  await req("/api/products/" + created.id, manager, "DELETE", undefined, 403);
  await req("/api/products/" + created.id, admin, "DELETE");
  await req(v, admin, "GET", undefined, 401);
  await req(v, {}, "GET", undefined, 401);
  await req("/mcp", {}, "POST", {}, 401);
  await req(
    "/mcp",
    { ...viewer, Origin: "https://example.invalid" },
    "POST",
    {},
    403,
  );
  const spec = await req("/openapi.json");
  assert.equal(Object.keys(spec.paths).length, 10);
  assert.equal((await req("/.well-known/stockroom-agent.json")).base, v);
  assert.equal(
    (await req(v + "/products?limit=3&page=2", viewer)).data.length,
    3,
  );
  assert.equal(
    (await req(v + "/inventory/low-stock", viewer)).pagination.total,
    5,
  );
  assert.equal((await req(v + "/sales?limit=5", viewer)).pagination.total, 555);
  assert.equal((await req(v + "/products/1", viewer)).data.sku, "IX3088-500");
  assert.equal(
    (await req(v + "/dashboard?days=7", viewer)).data.series.length,
    7,
  );
  assert.equal(
    (await req(v + "/products?limit=0", viewer, "GET", undefined, 400)).error
      .code,
    "INVALID_INPUT",
  );
  const defs = (await req("/api/agents", admin)).tools;
  assert.equal(defs.length, 16);
  const make = (name, permissions) =>
    req("/api/agents", admin, "POST", { name, permissions }, 201);
  const one = await make("Restricted", ["get_inventory", "adjust_stock"]);
  const other = await make(
    "Other",
    defs.map((t) => t.name),
  );
  const key = { "X-API-Key": one.key },
    key2 = { "X-API-Key": other.key };
  assert.equal((await req(v + "/tools", key)).data.length, 2);
  await req(v + "/sales", key, "GET", undefined, 403);
  await req("/api/sales", key, "GET", undefined, 403);
  await req(v + "/tools/delete_product", key, "POST", {}, 403);
  await req(
    v + "/tools/adjust_stock",
    key,
    "POST",
    { sku: "IX3088-500", stock: -1 },
    400,
  );
  assert.equal(
    (await req(v + "/inventory?sku=IX3088-500", key)).data[0].stock,
    4,
  );
  console.log(
    "Human roles, key isolation, discovery, pagination, filters and error contracts passed",
  );
  const http = await connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: key },
    }),
  );
  const stdio = await connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve("mcp-server/dist/index.js")],
      env: { STOCKROOM_MCP_URL: base + "/mcp", STOCKROOM_AGENT_KEY: other.key },
    }),
  );
  assert.equal((await http.listTools()).tools.length, 2);
  assert.equal((await stdio.listTools()).tools.length, 16);
  const get = { name: "get_inventory", arguments: { sku: "IX3088-500" } };
  for (const client of [http, stdio])
    assert.equal(
      (await client.callTool(get)).structuredContent.data.rows[0].stock,
      4,
    );
  assert.equal(
    (await http.callTool({ name: "get_sales", arguments: {} })).isError,
    true,
  );
  const adjust = {
    name: "adjust_stock",
    arguments: { sku: "IX3088-500", stock: 13 },
  };
  const result = await http.callTool(adjust);
  const id = result.structuredContent.requestId;
  assert.ok(id);
  assert.equal((await req(v + "/requests/" + id, key)).data.status, "pending");
  assert.equal(
    (await req(v + "/inventory?sku=IX3088-500", key)).data[0].stock,
    4,
  );
  await req(v + "/requests/" + id, key2, "GET", undefined, 404);
  const decision = "/api/agents/requests/" + id;
  await req(decision, key, "POST", { approve: true }, 403);
  await req(decision, manager, "POST", { approve: true }, 403);
  await req(decision, admin, "POST", { approve: true, stock: 70 }, 400);
  await req(decision, admin, "POST", { approve: true });
  await req(decision, admin, "POST", { approve: true }, 409);
  assert.equal(
    (await stdio.callTool(get)).structuredContent.data.rows[0].stock,
    13,
  );
  const file_base64 = Buffer.from("sku,stock\nIX3088-500,45").toString(
    "base64",
  );
  const pending = await stdio.callTool({
    name: "import_inventory",
    arguments: { validate_only: false, file_base64 },
  });
  await req(
    "/api/agents/requests/" + pending.structuredContent.requestId,
    admin,
    "POST",
    { approve: false },
  );
  assert.equal(
    (await stdio.callTool(get)).structuredContent.data.rows[0].stock,
    13,
  );
  await req("/api/agents/" + one.id, admin, "PATCH", {
    permissions: ["get_inventory"],
  });
  await req(v + "/tools/adjust_stock", key, "POST", adjust.arguments, 403);
  assert.equal((await http.listTools()).tools.length, 1);
  await req("/api/agents/" + one.id, admin, "PATCH", {
    permissions: ["get_inventory", "adjust_stock"],
  });
  const p = (
    await req(v + "/tools/adjust_stock", key, "POST", adjust.arguments, 202)
  ).data;
  await req("/api/agents/" + one.id, admin, "DELETE");
  await req(
    "/api/agents/requests/" + p.requestId,
    admin,
    "POST",
    { approve: true },
    409,
  );
  await req(v, key, "GET", undefined, 401);
  await assert.rejects(http.listTools());
  const logs = await req("/api/agents", admin);
  assert.ok(logs.logs.some((r) => r.action === "agent.decision"));
  assert.ok(!JSON.stringify(logs).includes(one.key));
  console.log(
    "HTTP and stdio MCP initialization, list, calls, approvals, cancellation, replay, audit and revocation passed",
  );
} finally {
  for (const c of clients) await c.close();
  server.close();
}
