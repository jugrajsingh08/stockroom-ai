import { z } from "zod";
import {
  audit,
  authorize,
  change,
  dashboard,
  Failure,
  importRows,
  list,
  product,
  sku,
  stock,
  validateRows,
  type Actor,
} from "./services.js";
import { query } from "./db.js";
import { parseSheet, workbook } from "./sheets.js";

type Result = {
  data: Record<string, unknown>;
  commit?: (actor: Actor) => Promise<unknown>;
  download?: { name: string; base64: string };
  preview?: unknown[];
};
type Context = { actor: Actor; file?: Buffer };
function tool<T extends z.ZodObject>(
  description: string,
  schema: T,
  permission: "read" | "admin" | "write",
  run: (input: z.output<T>, ctx: Context) => Promise<Result>,
) {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  const parametersJsonSchema = JSON.parse(
    JSON.stringify(json, (key, value) =>
      ["$schema", "additionalProperties", "multipleOf", "pattern"].includes(
        key,
      ) ||
      (key === "format" && typeof value === "string")
        ? undefined
        : value,
    ),
  );
  return {
    permission,
    inputSchema: json,
    description,
    parametersJsonSchema,
    async invoke(args: unknown, ctx: Context) {
      if (!ctx.actor.proposalOnly) authorize(ctx.actor, permission);
      return run(schema.parse(args), ctx);
    },
  };
}
const period = z.strictObject({
  days: z.number().int().min(1).max(365).optional(),
});
const threshold = stock
  .optional()
  .describe("Stock strictly below this value. Default 10.");
const format = z.enum(["xlsx", "csv"]);
const dates = {
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  sku: sku.optional(),
};
const filters = z.strictObject(dates);
async function sales(a: Actor, f: z.infer<typeof filters>) {
  if (f.from && f.to && f.from > f.to)
    throw new Failure(400, "Start date must precede end date.");
  return (await list(a, "sales")).filter(
    (r) =>
      (!f.sku || r.sku === f.sku) &&
      (!f.from || r.sold_on >= f.from) &&
      (!f.to || r.sold_on <= f.to),
  );
}
async function inventory(a: Actor, code?: string) {
  const rows = await list(a, "inventory");
  return rows
    .filter((p) => !code || p.sku === code)
    .map(({ id, sku, name, stock, category, price, source_url }) => ({
      id,
      sku,
      name,
      stock,
      category,
      price,
      source_url,
    }));
}
async function one(a: Actor, code: string) {
  const [p] = await inventory(a, code);
  if (!p) throw new Failure(404, "Active SKU not found.");
  return p;
}
const page = (rows: unknown[]) => ({
  data: {
    count: rows.length,
    rows: rows.slice(0, 30),
    truncated: rows.length > 30,
  },
});
const upload = (kind: "sales" | "inventory") =>
  tool(
    "Validate the attached " +
      kind +
      " file. Set validate_only true for checking without importing.",
    z.strictObject({ validate_only: z.boolean() }),
    "write",
    async ({ validate_only }, { actor, file }) => {
      if (!file)
        throw new Failure(400, "Attach a spreadsheet to this message.");
      const rows = validateRows(actor, kind, parseSheet(file));
      const codes = new Set((await inventory(actor)).map((p) => p.sku));
      const missing = rows.findIndex((r) => !codes.has(r.sku));
      if (missing >= 0)
        throw new Failure(
          400,
          "Unknown or archived SKU at data row " + (missing + 1),
        );
      return {
        data: {
          valid: true,
          rows: rows.length,
          mode: validate_only
            ? "Validation only"
            : kind === "sales"
              ? "Append sales. Repeat imports duplicate records."
              : "Replace listed stock counts",
        },
        preview: rows,
        commit: validate_only ? undefined : (a) => importRows(a, kind, rows),
      };
    },
  );
function download(
  kind: "sales" | "inventory",
  type: "csv" | "xlsx",
  rows: Record<string, unknown>[],
): Result {
  return {
    data: { count: rows.length, format: type },
    download: {
      name: kind + "." + type,
      base64: workbook(kind, type, rows).toString("base64"),
    },
  };
}
const catalog = {
  search_products: tool(
    "Search active names, categories and SKUs.",
    z.strictObject({ query: z.string().trim().min(1).max(120) }),
    "read",
    async ({ query }, { actor }) =>
      page(
        (await inventory(actor)).filter((p) =>
          [p.name, p.sku, p.category]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
        ),
      ),
  ),
  get_product: tool(
    "Look up an active SKU.",
    z.strictObject({ sku }),
    "read",
    async (f, { actor }) => ({ data: await one(actor, f.sku) }),
  ),
  create_product: tool(
    "Propose a product with all required fields supplied by user. Initial stock zero.",
    product,
    "write",
    async (p) => ({ data: p, commit: (a) => change(a, "create", null, p) }),
  ),
  update_product: tool(
    "Propose changes to an existing SKU. Supply only requested fields.",
    z.strictObject({ sku, changes: product.partial() }),
    "write",
    async (f, { actor }) => {
      const { id, stock: current, ...before } = await one(actor, f.sku);
      if (!Object.keys(f.changes).length)
        throw new Failure(400, "Specify fields to change.");
      const after = product.parse({ ...before, ...f.changes });
      return {
        data: { before, after },
        commit: (a) => change(a, "update", id, after, before),
      };
    },
  ),
  delete_product: tool(
    "Propose archiving a product. Retains historical sales.",
    z.strictObject({ sku }),
    "admin",
    async (f, { actor }) => {
      const p = await one(actor, f.sku);
      return { data: p, commit: (a) => change(a, "delete", p.id, null, p) };
    },
  ),
  get_inventory: tool(
    "Get current inventory, optionally for a SKU.",
    z.strictObject({ sku: sku.optional() }),
    "read",
    async (f, { actor }) => page(await inventory(actor, f.sku)),
  ),
  adjust_stock: tool(
    "Propose setting an absolute stock count. Read stock first for relative changes.",
    z.strictObject({ sku, stock }),
    "write",
    async (f, { actor }) => {
      const p = await one(actor, f.sku);
      return {
        data: { sku: p.sku, name: p.name, before: p.stock, after: f.stock },
        commit: (a) => change(a, "stock", p.id, { stock: f.stock }, p),
      };
    },
  ),
  get_low_stock_products: tool(
    "Find products below a stock threshold.",
    z.strictObject({ threshold }),
    "read",
    async ({ threshold = 10 }, { actor }) =>
      page((await inventory(actor)).filter((p) => p.stock < threshold)),
  ),
  get_sales: tool(
    "Inclusive ISO date filters. Totals include all matches. Rows limited to latest 30.",
    filters,
    "read",
    async (f, { actor }) => {
      const rows = await sales(actor, f);
      return {
        data: {
          ...page(rows).data,
          units: rows.reduce((s, r) => s + r.quantity, 0),
          revenue:
            Math.round(
              rows.reduce((s, r) => s + r.quantity * r.unit_price, 0) * 100,
            ) / 100,
        },
      };
    },
  ),
  get_dashboard_metrics: tool(
    "Revenue, units, current stock and low stock counts. Default 30 days.",
    period,
    "read",
    async ({ days = 30 }, { actor }) => {
      const { series, ...data } = await dashboard(actor, days);
      return { data: { days, ...data } };
    },
  ),
  generate_dashboard: tool(
    "Render an interactive sales dashboard with daily revenue.",
    period,
    "read",
    async ({ days = 30 }, { actor }) => ({
      data: { days, ...(await dashboard(actor, days)) },
    }),
  ),
  analyze_restock_requirements: tool(
    "Estimate needed units from trailing demand minus current stock. Defaults to 30 historical days and 14 days of coverage.",
    period.extend({ cover_days: z.number().int().min(1).max(180).optional() }),
    "read",
    async ({ days = 30, cover_days = 14 }, { actor }) => {
      const d = await dashboard(actor, days);
      const sold = await sales(actor, {
        from: d.series[0].day,
        to: d.series.at(-1).day,
      });
      const totals = new Map<string, number>();
      for (const r of sold)
        totals.set(r.sku, (totals.get(r.sku) ?? 0) + r.quantity);
      const rows = (await inventory(actor))
        .map(({ sku, name, stock }) => {
          const units = totals.get(sku) ?? 0;
          return {
            sku,
            name,
            stock,
            units,
            reorder: Math.max(
              0,
              Math.ceil((units * cover_days) / days) - stock,
            ),
          };
        })
        .filter((r) => r.reorder > 0)
        .sort((a, b) => b.reorder - a.reorder);
      return { data: { days, cover_days, ...page(rows).data } };
    },
  ),
  import_inventory: upload("inventory"),
  import_sales: upload("sales"),
  export_inventory: tool(
    "Download inventory. Omit threshold for all stock. Use 10 for low stock.",
    z.strictObject({ format, threshold }),
    "read",
    async (f, { actor }) =>
      download(
        "inventory",
        f.format,
        (await inventory(actor)).filter(
          (r) => f.threshold === undefined || r.stock < f.threshold,
        ),
      ),
  ),
  export_sales: tool(
    "Download sales filtered by inclusive ISO dates and optional SKU.",
    filters.extend({ format }),
    "read",
    async (f, { actor }) => download("sales", f.format, await sales(actor, f)),
  ),
};
export const toolDefinitions = Object.entries(catalog).map(
  ([name, { description, inputSchema, permission }]) => ({
    name,
    description,
    inputSchema,
    permission,
  }),
);
export const declarations = Object.entries(catalog).map(
  ([name, { description, parametersJsonSchema }]) => ({
    name,
    description,
    parametersJsonSchema,
  }),
);
export async function executeTool(
  name: string,
  args: unknown,
  ctx: Context,
  source: "agent" | "ai" = "ai",
) {
  const known = Object.hasOwn(catalog, name);
  const tag = known ? name : "unknown";
  try {
    if (!known) throw new Failure(400, "Unknown tool");
    if (
      ctx.actor.proposalOnly &&
      (source !== "agent" ||
        ctx.actor.role !== "viewer" ||
        !ctx.actor.permissions?.includes(name))
    )
      throw new Failure(403, "Tool not granted");
    const result = await catalog[name as keyof typeof catalog].invoke(
      args,
      ctx,
    );
    await audit(query, ctx.actor, source + "." + tag, {
      status: result.commit ? "proposed" : "success",
    });
    return result;
  } catch (err) {
    await audit(query, ctx.actor, source + "." + tag, { status: "rejected" });
    if (err instanceof z.ZodError) {
      const i = err.issues[0];
      const row =
        typeof i.path[0] === "number"
          ? "Data row " + (i.path[0] + 1) + " · "
          : "";
      const field = i.path.filter((v) => typeof v === "string").join(".");
      throw new Failure(
        400,
        row +
          (field || "Columns or values") +
          " — " +
          (i.code === "unrecognized_keys"
            ? "Unexpected columns. Check the template."
            : i.message),
      );
    }
    throw err;
  }
}
