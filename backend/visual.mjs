import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { once } from "node:events";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const before = process.argv.includes("--before");
const folder = before ? "test-results/before" : "test-results/review";
await mkdir(folder, { recursive: true });
Object.assign(process.env, {
  DB_MODE: "embedded",
  DATABASE_URL: "",
  BRAND_CONFIG: "",
  NODE_ENV: "test",
  PORT: "43139",
  JWT_SECRET: randomUUID(),
  ADMIN_PASSWORD: randomUUID(),
  MANAGER_PASSWORD: randomUUID(),
  ANALYST_PASSWORD: randomUUID(),
  VIEWER_API_KEY: randomUUID(),
});
process.argv.push("--production");
const { server } = await import("./dist/index.js");
if (!server.listening) await once(server, "listening");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.status());
  });
  if (!before)
    await page.addInitScript({ path: require.resolve("axe-core/axe.min.js") });
  await page.goto("http://127.0.0.1:43139", { waitUntil: "networkidle" });

  const capture = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() =>
      Promise.all([...document.images].map((i) => i.decode().catch(() => {}))),
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: folder + "/" + name + ".png",
      animations: "disabled",
    });
    const check = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth - innerWidth,
      images: document.images.length,
      broken: [...document.images].filter((i) => !i.naturalWidth).length,
    }));
    console.log(name, check);
    if (check.width > 0 || check.broken > 0) errors.push(name);
    if (!before) {
      const result = await page.evaluate(async () => {
        if (!window.axe) return null;
        const r = await window.axe.run(document, {
          runOnly: {
            type: "tag",
            values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
          },
        });
        return r.violations.map((v) => [
          v.id,
          v.nodes.length,
          v.nodes[0].target[0],
        ]);
      });
      console.log("WCAG", JSON.stringify(result));
      if (!result || result.length) errors.push(name + " accessibility");
    }
  };
  await capture("login");
  if (!before) {
    await page.setViewportSize({ width: 390, height: 844 });
    await capture("login-mobile");
    await page.setViewportSize({ width: 1440, height: 1000 });
    const catalog = await page.evaluate(
      async (urls) =>
        Promise.all(
          urls.map(async (sku) => {
            const image = new Image();
            image.src = "/catalog/" + sku + ".webp";
            await image.decode();
            return image.naturalWidth > 0 && image.naturalHeight > 0;
          }),
        ),
      Object.keys(require("../docs/product-images.json")),
    );
    if (catalog.length !== 15 || catalog.includes(false))
      errors.push("Catalog images");
    console.log("Decoded catalog images", catalog.length);
  }
  await page.locator("[name=email]").fill("admin@demo.test");
  await page.locator("[name=password]").fill(process.env.ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Revenue trend").waitFor();
  await page.waitForTimeout(before ? 1700 : 250);
  if (!before) {
    const base = "http://127.0.0.1:43139/api/";
    const login = await fetch(base + "login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "admin@demo.test",
        password: process.env.ADMIN_PASSWORD,
      }),
    });
    const agent = await fetch(base + "agents", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer " + (await login.json()).token,
      },
      body: JSON.stringify({
        name: "Warehouse sync",
        permissions: ["get_inventory", "adjust_stock"],
      }),
    });
    const proposal = await fetch(base + "agent/v1/tools/adjust_stock", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": (await agent.json()).key,
      },
      body: JSON.stringify({ sku: "IX3088-500", stock: 20 }),
    });
    if (proposal.status !== 202) errors.push("approval preview");
  }
  for (const name of [
    "Overview",
    "Inventory",
    "Products",
    "Sales",
    "Command Center",
    "Developer Portal",
    "Agents",
  ]) {
    await page.getByRole("button", { name, exact: true }).click();
    if (name === "Agents")
      await page.getByText("Agent keys", { exact: true }).waitFor();
    if (name === "Developer Portal")
      await page.getByText("Tool catalog", { exact: false }).first().waitFor();
    await page.waitForTimeout(180);
    const slug = name.toLowerCase().replace(" ", "-");
    await capture(slug);
    if (!before && name === "Products") {
      await page.getByLabel("Next page").click();
      await capture("products-last");
      await page.getByLabel("Previous page").click();
      await page.getByRole("button", { name: "Add product" }).click();
      await capture("product-dialog");
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached" });
    }
    if (!before) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(180);
      await capture(slug + "-mobile");
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
  }
  console.log("Issues", errors);
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
