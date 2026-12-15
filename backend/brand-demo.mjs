// Always use a separate embedded database for catalog demonstrations.
import { resolve } from "node:path";
if (!process.argv[2]) throw Error("Supply a brand JSON file");
Object.assign(process.env, {
  BRAND_CONFIG: resolve(process.argv[2]),
  NODE_ENV: "development",
  DB_MODE: "embedded",
  DATABASE_URL: "",
  PORT: process.env.BRAND_PORT || "43132",
});
process.argv.push("--production");
await import("./dist/index.js");
