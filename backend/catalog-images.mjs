import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
const dir = "frontend/public/catalog";
mkdirSync(dir, { recursive: true });
const urls = readFileSync("backend/sql/seed.sql", "utf8").match(
  /https:\/\/www\.nike\.com\/t\/[^']+/g,
);
const sources = existsSync("docs/product-images.json")
  ? JSON.parse(readFileSync("docs/product-images.json"))
  : {};
async function get(url) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(14000),
    redirect: "error",
  });
  if (!r.ok) throw Error(String(r.status));
  return r;
}
async function item(page) {
  const sku = page.split("/").at(-1);
  if (sources[sku] && existsSync(dir + "/" + sku + ".webp")) return;
  try {
    const html = await (await get(page)).text();
    const src = html.match(
      /<meta property="og:image" content="(https:\/\/static\.nike\.com\/a\/images\/[^"]+)"/,
    )?.[1];
    if (!src) throw Error("missing");
    const image = src.replace("/t_default/", "/w_400,f_webp,q_85/");
    const data = Buffer.from(await (await get(image)).arrayBuffer());
    if (data.subarray(8, 12).toString() !== "WEBP") throw Error("format");
    writeFileSync(dir + "/" + sku + ".webp", data);
    sources[sku] = { page, image };
    console.log(sku, data.length);
  } catch (e) {
    console.log(sku, e.message);
  }
}
for (let i = 0; i < urls.length; i += 4)
  await Promise.all(urls.slice(i, i + 4).map(item));
writeFileSync(
  "docs/product-images.json",
  JSON.stringify(sources, null, 2) + "\n",
);
