import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import ipaddr from "ipaddr.js";
import * as XLSX from "xlsx";
import { z } from "zod";
import { product } from "./product.js";
import type { Query } from "./db.js";

const config = z.strictObject({
  name: z.string().trim().min(1).max(60),
  slug: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/),
  url: z.url({ protocol: /^https$/ }),
  feed: z.string().optional(),
  csv: z.string().optional(),
  days: z.number().int().min(1).max(365).default(90),
});
export function readBrand(path: string) {
  const settings = config.parse(JSON.parse(readFileSync(path, "utf8")));
  const home = new URL(settings.url);
  if (home.username || home.password || home.port || home.search || home.hash)
    throw Error("Use a public brand URL");
  return { ...settings, origin: home.origin, directory: dirname(path) };
}
type Brand = ReturnType<typeof readBrand>;
async function feedRows(brand: Brand) {
  const url = new URL(brand.feed!, brand.url);
  if (
    url.origin !== brand.origin ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("Invalid feed origin");
  const { address } = await lookup(url.hostname, { family: 4 });
  if (ipaddr.parse(address).range() !== "unicast")
    throw Error("Public feeds only");
  const body = await new Promise<string>((ok, fail) => {
    const request = get(
      {
        hostname: address,
        servername: url.hostname,
        headers: { Host: url.hostname, Accept: "application/json" },
        path: url.pathname,
        agent: false,
        signal: AbortSignal.timeout(10000),
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          fail(Error());
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 2000000) res.destroy(Error());
          else chunks.push(chunk);
        });
        res.on("error", fail);
        res.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
      },
    );
    request.on("error", fail);
  });
  const payload = JSON.parse(body);
  return Array.isArray(payload) ? payload : payload.products;
}
export async function ingest(brand: Brand, q: Query) {
  const [state] = await q(
    "select exists(select 1 from products) or exists(select 1 from sales) or exists(select 1 from inventory) as populated",
  );
  if (state.populated) throw Error("Refusing to overwrite catalog");
  let raw: unknown;
  if (brand.feed) {
    try {
      raw = await feedRows(brand);
    } catch {
      if (!brand.csv) throw Error("Brand feed unavailable");
      console.warn("Feed unavailable. Using configured CSV.");
    }
  }
  if (!raw && brand.csv) {
    const csv = readFileSync(resolve(brand.directory, brand.csv));
    if (csv.length > 2000000) throw Error("CSV too large");
    const sheet = XLSX.read(csv, {
      type: "buffer",
      raw: true,
      sheetRows: 1002,
    });
    raw = XLSX.utils.sheet_to_json(sheet.Sheets[sheet.SheetNames[0]]);
  }
  const entries = z
    .array(
      product.extend({
        price: z
          .union([z.number(), z.string().regex(/^\d+(\.\d{1,2})?$/)])
          .transform(Number)
          .pipe(product.shape.price),
      }),
    )
    .min(1)
    .max(1000)
    .parse(raw);
  if (
    new Set(entries.map((p) => p.sku)).size !== entries.length ||
    entries.some((p) => new URL(p.source_url).origin !== brand.origin)
  )
    throw Error("Duplicate or off-origin product");
  await q(
    "create table brand_source (name text, origin text, synthetic boolean, initialized_at timestamptz default now())",
  );
  await q("alter table brand_source enable row level security");
  await q(
    "insert into brand_source(name,origin,synthetic) values($1,$2,true)",
    [brand.name, brand.origin],
  );
  for (const p of entries)
    await q(
      "insert into products(sku,name,category,price,source_url) values($1,$2,$3,$4,$5)",
      [p.sku, p.name, p.category, p.price, p.source_url],
    );
  await q(
    "insert into inventory(product_id,stock) select id,(id*37+68)%101 from products",
  );
  await q(
    "insert into sales(product_id,quantity,unit_price,sold_on) select id,1+(id*7+d*13+d*d)%8,price,current_date-d from products cross join generate_series(0,$1::int-1) d where (id*11+d*7+d/3)%17<7",
    [brand.days],
  );
}
