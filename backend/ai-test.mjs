import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
Object.assign(process.env, {
  DATABASE_URL: "",
  DB_MODE: "embedded",
  NODE_ENV: "test",
  PORT: "43130",
  JWT_SECRET: randomUUID(),
  ADMIN_PASSWORD: randomUUID(),
  ANALYST_PASSWORD: randomUUID(),
  BRAND_CONFIG: "",
  MANAGER_PASSWORD: randomUUID(),
  VIEWER_API_KEY: randomUUID(),
});
process.argv.push("--production");
const { server } = await import("./dist/index.js");
const { executeTool, declarations } = await import("./dist/tools.js");
const { query } = await import("./dist/db.js");
const base = "http://127.0.0.1:43130";
if (!server.listening) await once(server, "listening");
try {
  async function post(path, body, headers = {}, expected = 200) {
    const binary = Buffer.isBuffer(body);
    const res = await fetch(base + "/api/" + path, {
      method: "POST",
      body: binary ? body : JSON.stringify(body),
      headers: {
        ...headers,
        "Content-Type": binary
          ? "application/octet-stream"
          : "application/json",
      },
    });
    const data = await res.json();
    if (res.status !== expected) {
      console.log(
        path,
        res.status,
        [
          "Gemini quota",
          "Model unavailable",
          "Gemini rejected",
          "Gemini timed",
          "Gemini access",
        ].find((p) => data.error?.startsWith(p)) ?? "unexpected response",
      );
      throw Error("Unexpected status");
    }
    return data;
  }
  async function login(role) {
    const { token, actor } = await post("login", {
      email: role + "@demo.test",
      password: process.env[role.toUpperCase() + "_PASSWORD"],
    });
    return { actor, h: { Authorization: "Bearer " + token } };
  }
  const admin = await login("admin"),
    manager = await login("manager");
  const viewer = { id: 1, name: "Viewer", role: "viewer" };
  const inventory = readFileSync("sample-data/inventory.csv");
  const saleFile = readFileSync("sample-data/sales.csv");
  const sku = "IX3088-500";
  const p = {
    sku: "PROBE1",
    name: "Test",
    price: 100,
    category: "Shoes",
    source_url: "https://www.nike.com/",
  };
  const args = {
    search_products: { query: "Nike" },
    get_product: { sku },
    create_product: p,
    update_product: { sku, changes: { price: 90 } },
    delete_product: { sku },
    adjust_stock: { sku, stock: 22 },
    export_inventory: { format: "xlsx", threshold: 10 },
    export_sales: { format: "csv" },
    import_inventory: { validate_only: false },
    import_sales: { validate_only: true },
  };
  for (const { name } of declarations) {
    const result = await executeTool(name, args[name] ?? {}, {
      actor: admin.actor,
      file: name === "import_sales" ? saleFile : inventory,
    });
    assert.ok(result.data);
    if (name === "export_inventory") assert.equal(result.data.count, 5);
    if (result.commit)
      await assert.rejects(
        executeTool(name, args[name], { actor: viewer, file: inventory }),
        { status: 403 },
      );
  }
  await assert.rejects(
    executeTool("delete_product", { sku }, { actor: manager.actor }),
    { status: 403 },
  );
  await assert.rejects(
    executeTool("adjust_stock", { sku, stock: -1 }, { actor: admin.actor }),
  );
  await assert.rejects(
    executeTool(
      "import_inventory",
      { validate_only: true },
      { actor: admin.actor, file: Buffer.from("sku,stock\nIX3088-500,-1") },
    ),
    { status: 400 },
  );
  assert.equal(
    (await query("select stock from inventory where product_id=1"))[0].stock,
    4,
  );
  console.log(
    "16 tool schemas, data reads, validation, proposal isolation and RBAC passed",
  );
  const staged = await executeTool("adjust_stock", { sku, stock: 19 }, manager);
  await query("update inventory set stock=5 where product_id=1");
  await assert.rejects(staged.commit(manager.actor), { status: 409 });
  await query("update inventory set stock=4 where product_id=1");
  const restore = await executeTool("adjust_stock", { sku, stock: 4 }, manager);
  await restore.commit(manager.actor);
  console.log("Stale inventory proposal rejected and fresh proposal accepted");
  if (process.argv.includes("--live")) {
    const chat = async (message, extra = {}) => {
      const r = await post("ai/chat", { message, ...extra }, admin.h);
      console.log(
        "Live tool calls",
        r.results.map((x) => x.name),
      );
      return r;
    };
    const first = await chat(
      "Get the low-stock products below 10 units. Use get_low_stock_products.",
    );
    assert.equal(first.results[0]?.data.count, 5);
    const second = await chat(
      "Set inventory for SKU IX3088-500 to exactly 17 units.",
      { conversation: first.conversation },
    );
    const id = second.results.at(-1)?.approval;
    assert.ok(id);
    await post("ai/decision", { id, approve: true }, manager.h, 409);
    await post("ai/decision", { id, approve: true, stock: 99 }, admin.h, 409);
    await post("ai/decision", { id, approve: true }, admin.h);
    await post("ai/decision", { id, approve: true }, admin.h, 409);
    assert.equal(
      (await query("select stock from inventory where product_id=1"))[0].stock,
      17,
    );
    console.log("Identity, tamper rejection, commit and replay checks passed");
    const { id: attachment } = await post("ai/upload", inventory, manager.h);
    const proposal = await post(
      "ai/chat",
      { message: "Import this spreadsheet into inventory.", attachment },
      manager.h,
    );
    const pending = proposal.results.at(-1);
    console.log(
      "Upload tools",
      proposal.results.map((r) => r.name),
    );
    assert.ok(pending?.approval);
    await post(
      "ai/decision",
      { id: pending.approval, approve: false },
      manager.h,
    );
    assert.equal(
      (await query("select stock from inventory where product_id=1"))[0].stock,
      17,
    );
    console.log("Manager upload, preview and cancellation passed");
    const out = await chat("Export all low-stock products as Excel.");
    assert.equal(out.results.at(-1)?.download?.name, "inventory.xlsx");
    const exportFile = out.results.at(-1).download;
    const book = XLSX.read(Buffer.from(exportFile.base64, "base64"), {
      type: "buffer",
    });
    assert.equal(XLSX.utils.sheet_to_json(book.Sheets.inventory).length, 4);
    const csv = await chat("Download last month's sales as CSV.");
    const salesFile = csv.results.at(-1).download;
    assert.equal(salesFile.name, "sales.csv");
    const dates = Buffer.from(salesFile.base64, "base64")
      .toString()
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((r) => r.split(",").at(-1));
    const now = new Date();
    const prev = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
    )
      .toISOString()
      .slice(0, 7);
    assert.ok(dates.length && dates.every((d) => d.startsWith(prev)));
    const excel = XLSX.write(
      XLSX.read(saleFile, { type: "buffer", raw: true }),
      { type: "buffer", bookType: "xlsx" },
    );
    const salesUpload = await post("ai/upload", excel, admin.h);
    const validation = await chat(
      "Validate this sales file before importing. Only validate it.",
      { attachment: salesUpload.id },
    );
    assert.equal(validation.results.at(-1).data.valid, true);
    assert.ok(!validation.results.at(-1).approval);
    const multi = await chat(
      "Use get_inventory for SKU IX3088-500 first. Then use get_sales for that SKU to compare the stock with sales.",
    );
    assert.ok(
      multi.results.some((r) => r.name === "get_inventory") &&
        multi.results.some((r) => r.name === "get_sales"),
    );
    console.log(
      "Verified Excel rows, calendar month CSV dates, XLSX validation and multiple tool calls",
    );
  }
} finally {
  server.close();
}
