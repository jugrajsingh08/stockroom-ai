import express, {
  type ErrorRequestHandler,
  type RequestHandler,
} from "express";
import { rateLimit } from "express-rate-limit";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { digest, query, transaction } from "./db.js";
import {
  audit,
  authorize,
  dashboard,
  Failure,
  sku,
  type Actor,
} from "./services.js";
import { manifest, tools } from "./discovery.js";
import { executeTool } from "./tools.js";

const identity =
  "select id,name,role,(to_jsonb(a)->'permissions') permissions from agents a where (to_jsonb(a)->>'revoked_at') is null and ";
export async function authenticateAgent(value?: string): Promise<Actor> {
  if (!value || value.length > 256)
    throw new Failure(401, "Valid agent key required");
  const [agent] = await query(identity + "key_hash=$1", [digest(value)]);
  if (!agent || agent.role !== "viewer")
    throw new Failure(401, "Invalid or revoked agent key");
  return agent;
}
export const agentAuth: RequestHandler = async (req, res, next) => {
  const bearer = req.get("authorization");
  const header = req.get("x-api-key");
  if (bearer && header)
    throw new Failure(401, "Use a single authentication method");
  res.locals.actor = await authenticateAgent(
    header ?? bearer?.match(/^Bearer ([^ ]+)$/i)?.[1],
  );
  next();
};
export const granted = (a: Actor) =>
  tools.filter((t) =>
    a.permissions ? a.permissions.includes(t.name) : !t.requiresApproval,
  );
function requireTool(a: Actor, name: string) {
  if (!tools.some((t) => t.name === name))
    throw new Failure(404, "Unknown tool");
  if (!granted(a).some((t) => t.name === name))
    throw new Failure(403, "Tool not granted");
}
type Pending = {
  id: string;
  agentId: number;
  agent: string;
  tool: string;
  expires: number;
  status: string;
  details: unknown;
  commit?: (actor: Actor) => Promise<unknown>;
};
const requests = new Map<string, Pending>();
function sweep() {
  for (const [id, p] of requests) {
    if (p.expires < Date.now() && p.status === "pending") {
      p.status = "expired";
      delete p.commit;
      p.details = null;
    }
    if (p.expires + 300000 < Date.now() && p.status !== "executing")
      requests.delete(id);
  }
}
setInterval(sweep, 30000).unref();
export async function invoke(a: Actor, name: string, input: unknown) {
  sweep();
  try {
    requireTool(a, name);
    const args = z.record(z.string(), z.unknown()).parse(input);
    let file: Buffer | undefined;
    if (name.startsWith("import_")) {
      const encoded = z.string().max(2796204).base64().parse(args.file_base64);
      file = Buffer.from(encoded, "base64");
      delete args.file_base64;
    }
    const result = await executeTool(
      name,
      args,
      { actor: { ...a, proposalOnly: !!a.permissions }, file },
      "agent",
    );
    if (!result.commit)
      return {
        data: result.data,
        download: result.download,
        preview: result.preview,
      };
    if (
      requests.size >= 128 ||
      [...requests.values()].filter(
        (p) => p.agentId === a.id && p.status === "pending",
      ).length >= 8
    )
      throw new Failure(429, "Pending approval limit reached");
    const id = randomUUID(),
      expires = Date.now() + 300000;
    requests.set(id, {
      id,
      expires,
      agentId: a.id,
      agent: a.name,
      tool: name,
      status: "pending",
      details: { ...result.data, preview: result.preview },
      commit: result.commit,
    });
    await audit(query, a, "agent.request", {
      id,
      tool: name,
      status: "pending",
    });
    return { requestId: id, status: "pending", expires, summary: result.data };
  } catch (e) {
    await audit(query, a, "agent.denied", {
      tool: tools.some((t) => t.name === name) ? name : "unknown",
      status: "rejected",
    });
    throw e;
  }
}
const int = (max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(max));
const paging = {
  page: int(1000000).optional(),
  limit: int(100).optional(),
  q: z.string().trim().min(1).max(120).optional(),
  sku: sku.optional(),
};
const catalog = {
  ...paging,
  category: z.string().trim().min(1).max(80).optional(),
};
const filters = {
  products: z.strictObject(catalog),
  inventory: z.strictObject(catalog),
  low: z.strictObject({
    ...catalog,
    threshold: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().max(10000000))
      .optional(),
  }),
  sales: z.strictObject({
    ...paging,
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  }),
};
const ops = {
  products: "search_products",
  inventory: "get_inventory",
  low: "get_low_stock_products",
  sales: "get_sales",
};
export async function pageData(
  actor: Actor,
  kind: keyof typeof filters,
  input: unknown,
) {
  authorize(actor, "read");
  const f = filters[kind].parse(input);
  const { page = 1, limit = 25 } = f;
  const params: unknown[] = [];
  function bind(v: unknown) {
    params.push(v);
    return "$" + params.length;
  }
  const where: string[] = [];
  if (f.q)
    where.push(
      "strpos(lower(p.name || ' ' || p.sku),lower(" + bind(f.q) + "))>0",
    );
  if (f.sku) where.push("p.sku=" + bind(f.sku));
  if ("category" in f && f.category)
    where.push("lower(p.category)=lower(" + bind(f.category) + ")");
  const sales = kind === "sales";
  if (!sales) where.push("not p.archived");
  if (kind === "low")
    where.push("i.stock<" + bind("threshold" in f ? (f.threshold ?? 10) : 10));
  if ("from" in f && f.from) where.push("s.sold_on>=" + bind(f.from));
  if ("to" in f && f.to) where.push("s.sold_on<=" + bind(f.to));
  if ("from" in f && f.from && f.to && f.from > f.to)
    throw new Failure(400, "Invalid date range");
  const projection = sales
    ? "s.id,p.sku,p.name,s.quantity,s.unit_price::float8,s.sold_on::text"
    : "p.id,p.sku,p.name,p.category,p.price::float8,p.source_url" +
      (kind === "products" ? "" : ",i.stock,i.updated_at");
  const join = sales
    ? "join sales s on p.id=s.product_id"
    : kind === "products"
      ? ""
      : "join inventory i on p.id=i.product_id";
  const order = sales
    ? "sold_on desc,id desc"
    : kind === "products"
      ? "id"
      : "stock,id";
  const [row] = await query(
    `with matches as (select ${projection} from products p ${join} where ${where.join(" and ") || "true"})
 select (select count(*)::int from matches) as total,coalesce((select json_agg(t) from (select * from matches order by ${order} limit ${bind(limit)} offset ${bind((page - 1) * limit)}) t),'[]') as items`,
    params,
  );
  return {
    data: row.items,
    pagination: {
      page,
      limit,
      total: row.total,
      pages: Math.ceil(row.total / limit),
    },
  };
}
export const agentAPI = express.Router();
export const agentLimit = rateLimit({
  windowMs: 60000,
  limit: 180,
  message: { error: { code: "RATE_LIMIT", message: "Retry in a minute" } },
});
agentAPI.use(agentLimit, agentAuth, express.json({ limit: "3mb" }));
agentAPI.get("/", (_, res) => {
  res.json({
    data: { ...manifest, grants: granted(res.locals.actor).map((t) => t.name) },
  });
});
agentAPI.get("/tools", (_, res) => {
  res.json({ data: granted(res.locals.actor) });
});
agentAPI.post("/tools/:name", async (req, res) => {
  const data = await invoke(res.locals.actor, req.params.name, req.body);
  res.status("requestId" in data ? 202 : 200).json({ data });
});
agentAPI.get("/requests/:id", (req, res) => {
  sweep();
  const p = requests.get(req.params.id);
  if (!p || p.agentId !== res.locals.actor.id)
    throw new Failure(404, "Request not found");
  res.json({
    data: { id: p.id, status: p.status, expires: p.expires, tool: p.tool },
  });
});
for (const kind of Object.keys(ops) as (keyof typeof ops)[]) {
  agentAPI.get(
    kind === "low" ? "/inventory/low-stock" : "/" + kind,
    async (req, res) => {
      const a = res.locals.actor;
      requireTool(a, ops[kind]);
      const result = await pageData(a, kind, req.query);
      await audit(query, a, "agent.list." + kind, {
        status: "success",
        count: result.data.length,
      });
      res.json(result);
    },
  );
}
agentAPI.get("/products/:id", async (req, res) => {
  const a = res.locals.actor;
  requireTool(a, "get_product");
  const [item] = await query(
    "select id,sku,name,category,price::float8,source_url from products where id=$1 and not archived",
    [int(2147483647).parse(req.params.id)],
  );
  if (!item) throw new Failure(404, "Product not found");
  await audit(query, a, "agent.product", { id: item.id });
  res.json({ data: item });
});
agentAPI.get("/dashboard", async (req, res) => {
  const a = res.locals.actor;
  requireTool(a, "get_dashboard_metrics");
  const { days } = z
    .strictObject({ days: int(365).optional() })
    .parse(req.query);
  const data = await dashboard(a, days);
  await audit(query, a, "agent.dashboard", { status: "success" });
  res.json({ data });
});
agentAPI.use(() => {
  throw new Failure(404, "Unknown agent endpoint");
});
export function problem(err: unknown) {
  const status =
    err instanceof Failure
      ? err.status
      : err instanceof z.ZodError
        ? 400
        : [400, 413, 415].includes(Number((err as { status?: number })?.status))
          ? Number((err as { status: number }).status)
          : 500;
  const codes: Record<number, string> = {
    400: "INVALID_INPUT",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    409: "CONFLICT",
    413: "TOO_LARGE",
    415: "UNSUPPORTED_MEDIA",
    429: "RATE_LIMIT",
  };
  return {
    status,
    error: {
      code: codes[status] ?? "INTERNAL",
      message:
        err instanceof Failure
          ? err.message
          : status === 500
            ? "Service error"
            : "Invalid request parameters or payload",
    },
  };
}
export const agentErrors: ErrorRequestHandler = async (
  err,
  req,
  res,
  _next,
) => {
  const { status, error } = problem(err);
  if (res.locals.actor && status < 500)
    await audit(query, res.locals.actor, "agent.rejected", {
      method: req.method,
      code: error.code,
    }).catch(() => {});
  res.status(status).json({ error });
};
agentAPI.use(agentErrors);

export const management = express.Router();
management.use(async (_, res, next) => {
  authorize(res.locals.actor, "admin");
  const [state] = await query(
    "select count(*)::int n from information_schema.columns where table_schema='public' and table_name='agents' and column_name in ('permissions','revoked_at')",
  );
  if (state.n !== 2)
    throw new Failure(
      503,
      "Agent management needs database migration 002. See the deployment guide.",
    );
  next();
});
management.get("/", async (_, res) => {
  sweep();
  const agents = await query(
    "select id,name,permissions,revoked_at from agents order by id desc",
  );
  const logs = await query(
    "select l.id,a.name,l.action,l.details->>'status' status,l.created_at from audit_logs l join agents a on a.id=l.agent_id order by l.id desc limit 100",
  );
  res.json({
    agents,
    logs,
    tools,
    pending: [...requests.values()]
      .filter((p) => p.status === "pending")
      .map(({ commit, ...safe }) => safe),
  });
});
const scopes = z
  .array(z.enum(tools.map((t) => t.name)))
  .min(1)
  .max(tools.length);
management.patch("/:id", async (req, res) => {
  const id = int(2147483647).parse(req.params.id);
  const { permissions } = z
    .strictObject({ permissions: scopes })
    .parse(req.body);
  await transaction(async (q) => {
    const rows = await q(
      "update agents set permissions=$2 where id=$1 and revoked_at is null returning id",
      [id, [...new Set(permissions)]],
    );
    if (!rows.length) throw new Failure(404, "Active agent not found");
    await audit(q, res.locals.actor, "agent.permissions", { id, permissions });
  });
  for (const p of requests.values())
    if (p.agentId === id && p.status === "pending") {
      p.status = "cancelled";
      delete p.commit;
    }
  res.json({ updated: true });
});
management.post("/", async (req, res) => {
  const { name, permissions } = z
    .strictObject({
      name: z.string().trim().min(2).max(60),
      permissions: scopes,
    })
    .parse(req.body);
  const key = "sr_" + randomBytes(32).toString("base64url");
  const id = await transaction(async (q) => {
    const [row] = await q(
      "insert into agents(name,key_hash,permissions) values($1,$2,$3) on conflict(name) do nothing returning id",
      [name, digest(key), [...new Set(permissions)]],
    );
    if (!row) throw new Failure(409, "Agent name already used");
    await audit(q, res.locals.actor, "agent.created", {
      id: row.id,
      permissions,
    });
    return row.id;
  });
  res.status(201).json({ id, key });
});
management.delete("/:id", async (req, res) => {
  const id = int(2147483647).parse(req.params.id);
  await transaction(async (q) => {
    const rows = await q(
      "update agents set revoked_at=now() where id=$1 and revoked_at is null returning id",
      [id],
    );
    if (!rows.length) throw new Failure(404, "Active agent not found");
    await audit(q, res.locals.actor, "agent.revoked", { id });
  });
  for (const p of requests.values())
    if (p.agentId === id && p.status === "pending") {
      p.status = "revoked";
      delete p.commit;
    }
  res.json({ revoked: true });
});
management.post("/requests/:id", async (req, res) => {
  const admin = res.locals.actor;
  const { approve } = z.strictObject({ approve: z.boolean() }).parse(req.body);
  sweep();
  const p = requests.get(req.params.id);
  if (!p || p.status !== "pending" || !p.commit) {
    await audit(query, admin, "agent.decision", { status: "rejected" });
    throw new Failure(409, "Expired or used request");
  }
  const commit = p.commit;
  delete p.commit;
  p.status = "executing";
  try {
    const [agent] = await query(identity + "id=$1", [p.agentId]);
    if (!agent) throw new Failure(409, "Agent revoked");
    requireTool(agent, p.tool);
    if (approve) await commit(admin);
    p.status = approve ? "approved" : "rejected";
  } catch (e) {
    p.status = "failed";
    throw e;
  } finally {
    const data = {
      request: p.id,
      agentId: p.agentId,
      status: p.status,
      tool: p.tool,
    };
    await audit(query, admin, "agent.decision", data);
    await audit(
      query,
      { role: "viewer", name: p.agent, id: p.agentId },
      "agent.decision",
      data,
    );
  }
  res.json({ status: p.status });
});
