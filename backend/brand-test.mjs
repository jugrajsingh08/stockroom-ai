import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
Object.assign(process.env, {
  DB_MODE: "embedded",
  DATABASE_URL: "",
  NODE_ENV: "test",
  BRAND_CONFIG: "sample-data/adidas.json",
  JWT_SECRET: randomUUID(),
  ADMIN_PASSWORD: randomUUID(),
  ANALYST_PASSWORD: randomUUID(),
  MANAGER_PASSWORD: randomUUID(),
  VIEWER_API_KEY: randomUUID(),
});
const { initialize, brandName, query, transaction } =
  await import("./dist/db.js");
const { ingest, readBrand } = await import("./dist/brand.js");
await initialize();
assert.equal(brandName, "Adidas");
const [counts] = await query(
  "select count(*)::int n, (select count(*)::int from sales) sales from products p join inventory i on p.id=i.product_id where p.source_url like 'https://www.adidas.com/%' and stock>=0",
);
assert.equal(counts.n, 2);
assert.ok(counts.sales > 0);
await assert.rejects(
  transaction((q) => ingest(readBrand(process.env.BRAND_CONFIG), q)),
  /overwrite/,
);
await initialize();
assert.equal(
  (await query("select count(*)::int n from sales"))[0].n,
  counts.sales,
);
console.log(
  "Adidas CSV, provenance, protected re-run, synthetic inventory and sales verified",
  counts,
);
