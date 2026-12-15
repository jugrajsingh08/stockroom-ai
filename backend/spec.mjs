import { writeFileSync } from "node:fs";
process.env.DB_MODE = "embedded";
process.env.DATABASE_URL = "";
process.env.NODE_ENV = "test";
process.env.BRAND_CONFIG = "";
const { manifest, openapi } = await import("./dist/discovery.js");
for (const [name, doc] of Object.entries({
  openapi: openapi,
  "agent-manifest": manifest,
}))
  writeFileSync("docs/" + name + ".json", JSON.stringify(doc, null, 2) + "\n");
