import express from "express";
import { initialize, root, brandName } from "./db.js";
import { api, errors } from "./api.js";
import { manifest, openapi } from "./discovery.js";
import { mcp } from "./mcp.js";
import { resolve } from "node:path";
import { z } from "zod";

try {
  await initialize();
} catch {
  console.error(
    "Database startup failed. Check connectivity, TLS, schema, RLS and credential lengths.",
  );
  process.exit(1);
}
const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65535)
  .parse(process.env.PORT ?? 43123);
const app = express();
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  });
  next();
});
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.get("/api/health", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ status: "ok", brand: brandName });
});
app.get("/.well-known/stockroom-agent.json", (_, res) => {
  res.json(manifest);
});
app.use("/mcp", mcp);
app.get("/openapi.json", (_, res) => {
  res.json(openapi);
});
app.use("/api", api, errors);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Unknown endpoint" });
});

if (process.argv.includes("--production")) {
  const frontend = resolve(root, "frontend/dist");
  app.use(express.static(frontend));
  app.get("/{*path}", (_req, res) =>
    res.sendFile(resolve(frontend, "index.html")),
  );
}

export const server = app.listen(
  port,
  process.env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1",
  () => console.log(`Stockroom API listening on port ${port}`),
);
