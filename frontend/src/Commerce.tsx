import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownRight,
  ArrowUpRight,
  Box,
  Boxes,
  CircleDollarSign,
  PackageOpen,
  ShoppingBag,
  TriangleAlert,
  ChevronRight,
  SearchX,
} from "lucide-react";
import images from "../../docs/product-images.json";

export type Product = {
  id: number;
  name: string;
  sku: string;
  category: string;
  price: number;
  source_url: string;
  stock: number;
};
export type Sale = {
  id: number;
  name: string;
  sku: string;
  sold_on: string;
  quantity: number;
  unit_price: number;
};
export type Summary = {
  series: { day: string; revenue: number; units: number }[];
  revenue: number;
  units: number;
  stock: number;
  low: number;
  products: number;
  value: number;
};
export const money = (v: number) =>
  v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
const number = (v: number) => v.toLocaleString("en-US");
export const shortDate = (s: string) =>
  new Date(s + "T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
export function Photo({ sku }: { sku: string }) {
  const [failed, set] = useState(false);
  return (
    <span className="photo" aria-hidden="true">
      {Object.hasOwn(images, sku) && !failed ? (
        <img
          src={"/catalog/" + sku + ".webp"}
          onError={() => set(true)}
          alt=""
          width="400"
          height="400"
        />
      ) : (
        <Box size={22} />
      )}
    </span>
  );
}
export function Status({ stock }: { stock: number }) {
  return (
    <span
      className={"status " + (stock === 0 ? "out" : stock < 10 ? "low" : "ok")}
    >
      <i />
      {stock === 0 ? "Out of stock" : stock < 10 ? "Low stock" : "In stock"}
    </span>
  );
}
export function Empty({ reset }: { reset?: () => void }) {
  return (
    <div className="empty">
      <SearchX />
      <strong>{reset ? "No matching records" : "No records yet"}</strong>
      <p>
        {reset
          ? "Try another name or SKU, or clear your filters."
          : "Records will appear here once added."}
      </p>
      {reset && <button onClick={reset}>Clear filters</button>}
    </div>
  );
}
export function Skeleton() {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">Loading workspace</span>
      <div />
      <div />
      <div />
      <div />
      <div />
    </div>
  );
}
export function Overview({
  summary: s,
  sales,
  go,
}: {
  summary: Summary;
  sales: Sale[];
  go: (page: number, sku?: string) => void;
}) {
  const [metric, choose] = useState<"revenue" | "units">("revenue");
  const days = s.series.length;
  const first = s.series[0].day;
  const last = s.series[days - 1].day;
  const totals = new Map<
    string,
    { sku: string; name: string; units: number; revenue: number }
  >();
  const previous = { revenue: 0, units: 0 };
  const start = new Date(Date.parse(first) - days * 86400000)
    .toISOString()
    .slice(0, 10);
  for (const sale of sales) {
    if (sale.sold_on < start || sale.sold_on > last) continue;
    const amount = sale.quantity * sale.unit_price;
    if (sale.sold_on < first) {
      previous.revenue += amount;
      previous.units += sale.quantity;
      continue;
    }
    const row = totals.get(sale.sku) ?? {
      name: sale.name,
      sku: sale.sku,
      units: 0,
      revenue: 0,
    };
    row.units += sale.quantity;
    row.revenue += amount;
    totals.set(sale.sku, row);
  }
  const top = [...totals.values()]
    .sort((a, b) => b[metric] - a[metric])
    .slice(0, 5);
  const diffs = [
    previous.revenue ? 100 * (s.revenue / previous.revenue - 1) : null,
    previous.units ? 100 * (s.units / previous.units - 1) : null,
  ];
  const metrics = [
    {
      label: "Revenue",
      value: money(s.revenue),
      icon: CircleDollarSign,
      note: "vs previous period",
    },
    {
      label: "Units sold",
      value: number(s.units),
      icon: ShoppingBag,
      note: "vs previous period",
    },
    {
      label: "Units in stock",
      value: number(s.stock),
      icon: Boxes,
      note: s.products + " active products",
    },
    {
      label: "Low stock",
      value: number(s.low),
      icon: TriangleAlert,
      note: "Products below 10 units",
    },
  ];
  return (
    <>
      <div className="kpis">
        {metrics.map(({ label, value, icon: Icon, note }, i) => {
          const diff = diffs[i];
          return (
            <section key={label} className="panel metric">
              <div>
                <span>{label}</span>
                <Icon size={17} />
              </div>
              <strong>{value}</strong>
              <small>
                {diff != null && (
                  <b
                    className={diff < 0 ? "negative" : "positive"}
                    title={"Compared with the preceding " + days + " days"}
                  >
                    {diff < 0 ? (
                      <ArrowDownRight size={13} />
                    ) : (
                      <ArrowUpRight size={13} />
                    )}
                    {Math.abs(diff).toFixed(1)}%
                  </b>
                )}
                {i < 2 && diff == null ? "Last " + days + " days" : note}
              </small>
            </section>
          );
        })}
      </div>
      <div className="insights">
        <section className="panel trend">
          <div className="section-head">
            <div>
              <h2>
                {metric === "revenue" ? "Revenue trend" : "Units sold trend"}
              </h2>
              <small>
                {shortDate(first)} – {shortDate(last)}, {last.slice(0, 4)}
              </small>
            </div>
            <div className="segments">
              {(["revenue", "units"] as const).map((m) => (
                <button
                  key={m}
                  aria-pressed={metric === m}
                  onClick={() => choose(m)}
                >
                  {m === "units" ? "Units" : "Revenue"}
                </button>
              ))}
            </div>
          </div>
          <div
            className="chart"
            role="group"
            aria-label={"Daily " + metric + " for " + days + " days"}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={s.series}
                margin={{ left: 0, right: 14, top: 10, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="greenArea" x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="#15916b" stopOpacity=".17" />
                    <stop offset="100%" stopColor="#15916b" stopOpacity=".01" />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 4"
                  stroke="#e5e7e6"
                />
                <XAxis
                  dataKey="day"
                  tickFormatter={shortDate}
                  axisLine={false}
                  tickLine={false}
                  tickMargin={12}
                  minTickGap={35}
                  height={38}
                />
                <YAxis
                  tickFormatter={(v) =>
                    metric === "units"
                      ? number(v)
                      : v >= 1000
                        ? "$" + v / 1000 + "k"
                        : money(v)
                  }
                  tickLine={false}
                  axisLine={false}
                  width={50}
                  tickMargin={9}
                />
                <Tooltip
                  cursor={{ stroke: "#89958d", strokeDasharray: "3 3" }}
                  labelFormatter={(x) => shortDate(String(x))}
                  formatter={(v) => [
                    metric === "units" ? number(Number(v)) : money(Number(v)),
                    metric === "units" ? "Units sold" : "Revenue",
                  ]}
                  contentStyle={{
                    borderRadius: 10,
                    border: "1px solid #e2e5e3",
                    fontSize: 12,
                    boxShadow: "0 4px 15px #10181012",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey={metric}
                  stroke="#087553"
                  fill="url(#greenArea)"
                  strokeWidth={2.3}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <details className="chart-data">
            <summary>Daily figures</summary>
            <div>
              {s.series.map((r) => (
                <p key={r.day}>
                  {shortDate(r.day)} · {money(r.revenue)} · {r.units} units
                </p>
              ))}
            </div>
          </details>
        </section>
        <section className="panel best">
          <div className="section-head">
            <h2>Top sellers</h2>
            <small>By {metric}</small>
          </div>
          {top.length === 0 && <Empty />}
          {top.map((r) => (
            <button
              className="seller"
              key={r.sku}
              title={"View sales for " + r.name}
              onClick={() => go(3, r.sku)}
            >
              <Photo sku={r.sku} />
              <span>
                <strong>{r.name}</strong>
                <small>{number(r.units)} sold</small>
              </span>
              <b>{money(r.revenue)}</b>
              <ChevronRight size={14} />
            </button>
          ))}
        </section>
      </div>
    </>
  );
}
export function ProductGrid({
  products,
  actions,
}: {
  products: Product[];
  actions: (p: Product) => React.ReactNode;
}) {
  return (
    <div className="product-grid">
      {products.map((p) => (
        <article key={p.id}>
          <a
            href={p.source_url}
            target="_blank"
            rel="noreferrer"
            title={"Open source for " + p.name}
          >
            <Photo sku={p.sku} />
            <span>
              {p.name} <ArrowUpRight size={14} />
            </span>
          </a>
          <div className="sku-line">
            <span>{p.sku}</span>
            <strong>{money(p.price)}</strong>
          </div>
          <div className="section-head">
            <Status stock={p.stock} />
            {actions(p)}
          </div>
        </article>
      ))}
    </div>
  );
}
export function StockCount({ value }: { value: number }) {
  return (
    <div className="stockcount">
      <span>{value} units</span>
      {value === 0 ? (
        <PackageOpen size={14} />
      ) : (
        <meter
          min={0}
          max={Math.max(100, value)}
          low={10}
          optimum={100}
          value={value}
          aria-label="Stock level"
        />
      )}
    </div>
  );
}
