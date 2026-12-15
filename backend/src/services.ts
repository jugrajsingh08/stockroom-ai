import { z } from "zod";
import { query, transaction, type Query } from "./db.js";

export type Actor = {
  id: number;
  role: "admin" | "manager" | "viewer" | "analyst";
  permissions?: string[] | null;
  proposalOnly?: boolean;
  name: string;
};
export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
import { sku, stock, product, amount } from "./product.js";
export { sku, stock, product };
const idSchema = z.coerce.number().int().positive().max(2147483647);
export const kindSchema = z.enum(["inventory", "sales"]);
type Kind = z.infer<typeof kindSchema>;
export function authorize(
  actor: Actor,
  permission: "read" | "write" | "admin",
) {
  if (
    !["admin", "manager", "viewer", "analyst"].includes(actor.role) ||
    (permission === "admin" && actor.role !== "admin") ||
    (permission === "write" &&
      (actor.role === "viewer" || actor.role === "analyst"))
  )
    throw new Failure(403, "Insufficient permissions");
}
export async function audit(q: Query, a: Actor, action: string, data: unknown) {
  await q(
    "insert into audit_logs(user_id,agent_id,action,details) values($1,$2,$3,$4)",
    [
      a.role === "viewer" ? null : a.id,
      a.role === "viewer" ? a.id : null,
      action,
      JSON.stringify(data),
    ],
  );
}
export async function list(a: Actor, kind: Kind | "products" | "audit") {
  authorize(a, kind === "audit" ? "admin" : "read");
  switch (kind) {
    case "audit":
      return query("select * from audit_logs order by id desc limit 200");
    case "products":
      return query(
        "select id,sku,name,category,price::float8,source_url from products where not archived order by id",
      );
    case "inventory":
      return query(
        "select p.id,p.sku,p.name,p.category,p.price::float8,p.source_url,i.stock,i.updated_at from products p join inventory i on i.product_id=p.id where not archived order by stock,p.id",
      );
    case "sales":
      return query(
        "select s.id,p.sku,p.name,s.quantity,s.unit_price::float8,s.sold_on::text from sales s join products p on p.id=s.product_id order by s.sold_on desc,s.id desc",
      );
  }
}
export async function dashboard(a: Actor, range: unknown) {
  authorize(a, "read");
  const days = z.coerce
    .number()
    .int()
    .min(1)
    .max(365)
    .parse(range ?? 30);
  const series = await query(
    `select (current_date-d)::text as day,coalesce(sum(quantity*unit_price),0)::float8 as revenue,
 coalesce(sum(quantity),0)::int as units from generate_series(0,$1::int-1) d left join sales on sold_on=current_date-d group by d order by d desc`,
    [days],
  );
  const [summary] =
    await query(`select count(*)::int as products,coalesce(sum(stock),0)::int as stock,count(*) filter(where stock<10)::int as low,
 coalesce(sum(price*stock),0)::float8 as value from inventory join products on products.id=product_id where not archived`);
  return {
    ...summary,
    series,
    revenue: Math.round(series.reduce((s, r) => s + r.revenue, 0) * 100) / 100,
    units: series.reduce((s, r) => s + r.units, 0),
  };
}
export async function change(
  a: Actor,
  op: "create" | "update" | "delete" | "stock",
  key: unknown,
  input: unknown,
  expected?: Record<string, unknown>,
) {
  authorize(a, op === "delete" ? "admin" : "write");
  const id = op === "create" ? null : idSchema.parse(key);
  return transaction(async (q) => {
    if (expected && id !== null) {
      const [current] = await q(
        "select p.id,p.sku,p.name,p.category,p.price::float8,p.source_url,i.stock from products p join inventory i on i.product_id=p.id where p.id=$1 and not archived for update",
        [id],
      );
      if (
        !current ||
        Object.entries(expected).some(([k, v]) => current[k] !== v)
      )
        throw new Failure(
          409,
          "Record changed since preview. Request a fresh proposal.",
        );
    }
    let rows;
    if (op === "stock") {
      const data = z.strictObject({ stock }).parse(input);
      rows = await q(
        "update inventory set stock=$1,updated_at=now() where product_id=$2 and exists(select 1 from products where id=$2 and not archived) returning product_id, stock",
        [data.stock, id],
      );
    } else if (op === "delete") {
      rows = await q(
        "update products set archived=true where id=$1 and not archived returning id,sku",
        [id],
      );
    } else {
      const p = product.parse(input);
      const args = [p.sku, p.name, p.category, p.price, p.source_url];
      rows =
        op === "create"
          ? await q(
              "insert into products(sku,name,category,price,source_url) values($1,$2,$3,$4,$5) returning *",
              args,
            )
          : await q(
              "update products set sku=$1,name=$2,category=$3,price=$4,source_url=$5 where id=$6 and not archived returning *",
              [...args, id],
            );
      if (op === "create")
        await q("insert into inventory(product_id) values($1)", [rows[0].id]);
    }
    if (!rows.length) throw new Failure(404, "Product not found");
    await audit(q, a, op, rows[0]);
    return rows[0];
  });
}
const numeric = z
  .union([
    z.number(),
    z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/),
  ])
  .transform(Number);
const inventoryRow = z.strictObject({ sku, stock: numeric.pipe(stock) });
const saleRow = z.strictObject({
  sku,
  quantity: numeric.pipe(stock.positive()),
  unit_price: numeric.pipe(amount),
  sold_on: z.iso.date(),
});
export function validateRows(a: Actor, kind: Kind, rows: unknown[]) {
  authorize(a, "read");
  const data = z
    .array(kind === "inventory" ? inventoryRow : saleRow)
    .min(1)
    .max(5000)
    .parse(rows);
  if (
    kind === "inventory" &&
    new Set(data.map((r) => r.sku)).size !== data.length
  )
    throw new Failure(400, "Duplicate SKU in inventory");
  return data;
}
export async function importRows(a: Actor, kind: Kind, rows: unknown[]) {
  authorize(a, "write");
  const data = validateRows(a, kind, rows);
  return transaction(async (q) => {
    for (const r of data) {
      const result =
        "stock" in r
          ? await q(
              "update inventory set stock=$2,updated_at=now() from products p where p.id=product_id and p.sku=$1 and not archived returning product_id",
              [r.sku, r.stock],
            )
          : await q(
              "insert into sales(product_id,quantity,unit_price,sold_on) select id,$2,$3,$4 from products where sku=$1 and not archived returning id",
              [r.sku, r.quantity, r.unit_price, r.sold_on],
            );
      if (!result.length)
        throw new Failure(400, "Unknown or archived SKU " + r.sku);
    }
    await audit(q, a, "import." + kind, { count: data.length });
    return { count: data.length };
  });
}
