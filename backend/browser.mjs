import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
export async function browserTest(base) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await mkdir("test-results", { recursive: true });
    const page = await browser.newPage({
      viewport: { width: 1360, height: 900 },
    });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    page.on("dialog", (d) => d.accept());
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const input = (key, value) =>
      page.locator('input[name="' + key + '"]').fill(value);
    const screenshot = async (name) => {
      await page.screenshot({ path: "test-results/" + name + ".png" });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name + " overflow",
      );
    };
    for (const role of ["admin", "manager"]) {
      await page.goto(base);
      await input("email", role + "@demo.test");
      await input("password", process.env[role.toUpperCase() + "_PASSWORD"]);
      await click("Sign in");
      await page.getByText("Revenue trend").waitFor();
      await page.locator(".recharts-area-curve").first().waitFor();
      await page.getByLabel("Reporting period").selectOption("7");
      await page
        .getByRole("group", { name: "Daily revenue for 7 days" })
        .waitFor();
      await click("Units");
      await page.getByText("Units sold trend").waitFor();
      await click("Revenue");
      await page.waitForTimeout(1700);
      await screenshot(role);
      if (role === "admin") {
        await click("Agents");
        await page.getByText("Agent keys", { exact: true }).waitFor();
        await click("New agent");
        await input("name", "Browser reports");
        await page.locator('input[value="get_inventory"]').check();
        await click("Create key");
        await click("I saved the key");
        await page.getByText("Browser reports", { exact: true }).waitFor();
        await screenshot("agents");
        await page
          .getByText("Browser reports", { exact: true })
          .locator("../..")
          .getByRole("button", { name: "Revoke" })
          .click();
        await page.getByText("Revoked", { exact: true }).waitFor();
      }
      await click("Developer Portal");
      await page.getByText("Read-only API explorer").waitFor();
      await page
        .getByLabel("Agent key", { exact: true })
        .fill(process.env.VIEWER_API_KEY);
      await click("Run GET");
      await page.getByText("Response", { exact: true }).waitFor();
      assert.ok(
        (await page.locator("pre").nth(1).innerText()).startsWith("200"),
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await screenshot("developer");
      await page.setViewportSize({ width: 390, height: 844 });
      await screenshot("developer-mobile");
      await page.setViewportSize({ width: 1360, height: 900 });
      await click("Command Center");
      await page.getByLabel("Message Stockroom AI").waitFor();
      await screenshot("command-" + role);
      await page.setViewportSize({ width: 390, height: 844 });
      await screenshot("command-mobile");
      await page.setViewportSize({ width: 1360, height: 900 });
      if (role === "admin" && process.argv.includes("--live")) {
        await page
          .getByLabel("Message Stockroom AI")
          .fill(
            "Generate a dashboard for the last 7 days using generate_dashboard.",
          );
        await click("Send");
        await page
          .getByText("Dashboard generated from Stockroom records.")
          .waitFor({ timeout: 50000 });
        await screenshot("command-dashboard");
        await page
          .locator("input[type=file]")
          .setInputFiles("sample-data/inventory.csv");
        await page
          .getByLabel("Message Stockroom AI")
          .fill("Import this spreadsheet into inventory.");
        await click("Send");
        await page.getByText("Confirm changes").waitFor({ timeout: 50000 });
        await screenshot("command-review");
        await click("Cancel");
        await page.getByText("import inventory cancelled.").waitFor();
      }
      await click("Products");
      if (role === "admin") {
        await click("List view");
        await click("Grid view");
        await click("Add product");
        for (const [k, v] of Object.entries({
          sku: "UI-TEST",
          name: "UI Example",
          category: "Shoes",
          price: "20",
          source_url: "https://www.nike.com/",
        }))
          await input(k, v);
        await click("Save changes");
        const row = page.getByRole("row").filter({ hasText: "UI-TEST" });
        await row.getByText("Edit").click();
        await input("name", "UI Updated");
        await click("Save changes");
        await click("Delete UI Updated");
        await row.waitFor({ state: "detached" });
      } else assert.equal(await page.getByText("Add product").count(), 1);
      await click("Inventory");
      await page.getByPlaceholder("Search name or SKU").fill("IX3088-500");
      await click("Adjust");
      await input("stock", role === "admin" ? "11" : "4");
      await click("Save changes");
      await page
        .getByText(role === "admin" ? "11 units" : "4 units", { exact: true })
        .waitFor();
      if (role === "manager") {
        await page.setViewportSize({ width: 390, height: 844 });
        await screenshot("mobile");
        for (const section of ["Inventory", "Sales"]) {
          await click(section);
          for (const format of ["CSV", "XLSX"]) {
            const [download] = await Promise.all([
              page.waitForEvent("download"),
              click(format),
            ]);
            const file = await download.path();
            const response = page.waitForResponse((r) =>
              r.url().endsWith("/import"),
            );
            await page.locator("header input[type=file]").setInputFiles({
              name: download.suggestedFilename(),
              mimeType: "application/octet-stream",
              buffer: await (await import("node:fs/promises")).readFile(file),
            });
            assert.equal((await response).status(), 200);
            await page.getByText(/rows imported/).waitFor();
          }
        }
      }
      await click("Sign out");
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
      console.log(role, "browser flow passed");
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
