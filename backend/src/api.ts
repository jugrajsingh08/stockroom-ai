import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { parseSheet, workbook } from "./sheets.js";
import { assistant } from "./assistant.js";
import { z } from "zod";
import { query, secret } from "./db.js";
import { agentAPI, authenticateAgent, management } from "./agent.js";
import { tools, manifest } from "./discovery.js";
import {
  audit,
  authorize,
  change,
  dashboard,
  Failure,
  importRows,
  kindSchema,
  list,
  type Actor,
} from "./services.js";

export const api = express.Router();
api.use("/agent/v1", agentAPI);
api.use(express.json({ limit: "32kb" }));
const invalid = () => new Failure(401, "Invalid or expired credentials");
api.post(
  "/login",
  rateLimit({
    windowMs: 60000,
    limit: 20,
    message: { error: "Try again in a minute" },
  }),
  async (req, res) => {
    const { email, password } = z
      .strictObject({
        email: z.email().toLowerCase(),
        password: z
          .string()
          .min(1)
          .max(72)
          .refine((v) => Buffer.byteLength(v) <= 72),
      })
      .parse(req.body);
    const [u] = await query(
      "select id,email as name,role,password_hash from users where email=$1",
      [email],
    );
    const valid = await bcrypt.compare(
      password,
      u?.password_hash ?? "$2b$12$" + ".".repeat(53),
    );
    if (!u || !valid) throw invalid();
    const actor = { id: u.id, name: u.name, role: u.role };
    await audit(query, actor, "login", {});
    res.json({
      actor,
      token: jwt.sign({}, secret, {
        subject: String(u.id),
        expiresIn: "4h",
        algorithm: "HS256",
      }),
    });
  },
);
api.use(async (req, res, next) => {
  const key = req.get("x-api-key");
  let actor: Actor;
  if (key) {
    actor = await authenticateAgent(key);
    if (actor.permissions)
      throw new Failure(403, "Use the versioned agent API");
  } else {
    let sub;
    try {
      sub = jwt.verify(
        req.get("authorization")?.match(/^Bearer (.+)$/)?.[1] ?? "",
        secret,
        { algorithms: ["HS256"] },
      ).sub;
    } catch {
      throw invalid();
    }
    if (typeof sub !== "string" || !/^\d+$/.test(sub)) throw invalid();
    [actor] = await query(
      "select id,email as name,role from users where id=$1",
      [sub],
    );
  }
  if (!actor) throw invalid();
  authorize(actor, "read");
  res.locals.actor = actor;
  res.set("Cache-Control", "no-store");
  next();
});
api.use("/ai", assistant);
api.use("/agents", management);
api.get("/developer", (_, res) => {
  if (res.locals.actor.role === "viewer")
    throw new Failure(403, "Human session required");
  res.json({ manifest, tools });
});
api.get("/me", (_, res) => {
  res.json(res.locals.actor);
});
for (const kind of ["products", "inventory", "sales", "audit"] as const) {
  api.get("/" + kind, async (_, res) => {
    res.json(await list(res.locals.actor, kind));
  });
}
api.get("/dashboard", async (req, res) => {
  res.json(await dashboard(res.locals.actor, req.query.days));
});
api.post("/products", async (req, res) => {
  res
    .status(201)
    .json(await change(res.locals.actor, "create", null, req.body));
});
api.put("/products/:id", async (req, res) => {
  res.json(await change(res.locals.actor, "update", req.params.id, req.body));
});
api.delete("/products/:id", async (req, res) => {
  res.json(await change(res.locals.actor, "delete", req.params.id, null));
});
api.patch("/inventory/:id", async (req, res) => {
  res.json(await change(res.locals.actor, "stock", req.params.id, req.body));
});
api.get("/:kind/export", async (req, res) => {
  const kind = kindSchema.parse(req.params.kind);
  const format = z.enum(["xlsx", "csv"]).parse(req.query.format);
  const rows = await list(res.locals.actor, kind);
  const file = workbook(kind, format, rows);
  await audit(query, res.locals.actor, "export." + kind, {
    format,
    count: rows.length,
  });
  res.attachment(kind + "." + format).send(file);
});
api.post(
  "/:kind/import",
  (req, res, next) => {
    authorize(res.locals.actor, "write");
    next();
  },
  express.raw({ type: "application/octet-stream", limit: "2mb" }),
  async (req, res) => {
    const kind = kindSchema.parse(req.params.kind);
    if (!Buffer.isBuffer(req.body))
      throw new Failure(400, "Send CSV or XLSX as binary");
    const rows = parseSheet(req.body);
    res.json(await importRows(res.locals.actor, kind, rows));
  },
);
export const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof Failure)
    res.status(err.status).json({ error: err.message });
  else if (err instanceof z.ZodError) {
    const issue = err.issues[0];
    res.status(400).json({ error: issue.path.join(".") + " " + issue.message });
  } else if (err.code === "23505")
    res.status(409).json({ error: "SKU already exists" });
  else if (err.status === 413)
    res.status(413).json({ error: "File or request too large" });
  else if (err.status === 400)
    res.status(400).json({ error: "Invalid request" });
  else res.status(500).json({ error: "Internal server error" });
};
