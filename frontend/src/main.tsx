import { Agents, Developer } from "./Integrations";
import { CommandCenter } from "./CommandCenter";
import { useState, useEffect, useRef, Fragment, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronRight,
  ChevronLeft,
  List,
  LayoutGrid,
  PanelLeft,
  ArrowDownUp,
  Store,
  Bot,
  CodeXml,
  Sparkles,
  Boxes,
  ChartNoAxesCombined,
  Package,
  ShoppingBag,
  Layers,
  LogOut,
  ArrowUpRight,
  Download,
  Upload,
  Plus,
  Search,
  Activity,
  CheckCircle2,
  X,
  Trash2,
  Pencil,
  RefreshCw,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import "./enterprise.css";
import {
  Empty,
  Overview,
  Photo,
  ProductGrid,
  Skeleton,
  Status,
  StockCount,
  money,
  shortDate,
  type Product,
  type Sale,
  type Summary,
} from "./Commerce";
type Actor = { role: string; name: string };
const pages = [
  "Overview",
  "Inventory",
  "Products",
  "Sales",
  "Command Center",
  "Developer Portal",
  "Agents",
];
const icons = [
  ChartNoAxesCombined,
  Boxes,
  Package,
  ShoppingBag,
  Sparkles,
  CodeXml,
  Bot,
];
const logout = () => {
  sessionStorage.removeItem("token");
  location.reload();
};
async function request(path: string, method = "GET", body?: unknown) {
  const binary = body instanceof File;
  const res = await fetch("/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + sessionStorage.token,
      "Content-Type": binary ? "application/octet-stream" : "application/json",
    },
    body: binary ? body : JSON.stringify(body),
  });
  if (res.status === 401 && path !== "login") logout();
  if (!res.ok) {
    const result = await res.json().catch(() => null);
    throw Error(
      result?.error?.message ||
        result?.error ||
        "Unable to reach Stockroom. Try again.",
    );
  }
  return path.includes("/export") ? res.blob() : res.json();
}
function App() {
  const [brand, setBrand] = useState("Stockroom");
  const [actor, user] = useState<Actor>(),
    [error, fail] = useState(""),
    [online, connect] = useState(false);
  const [page, navigate] = useState(0),
    [days, range] = useState(30),
    [products, items] = useState<Product[]>([]),
    [sales, records] = useState<Sale[]>([]),
    [summary, stats] = useState<Summary>();
  const [term, search] = useState(""),
    [edit, open] = useState<Partial<Product> | null>(null),
    [notice, notify] = useState(""),
    [low, filter] = useState(false),
    [busy, working] = useState(false);
  const admin = actor?.role === "admin",
    canEdit = admin || actor?.role === "manager",
    kind = page === 3 ? "sales" : "inventory";
  const [grid, setGrid] = useState(true),
    [sort, order] = useState("stock"),
    [offset, turn] = useState(0),
    [collapsed, collapse] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [updated, stamp] = useState<Date>();
  useEffect(() => {
    if (edit) dialog.current?.showModal();
  }, [edit]);
  useEffect(() => {
    turn(0);
  }, [term, page, low, sort]);
  useEffect(() => {
    document.title = actor
      ? pages[page] + " · Stockroom"
      : "Sign in · Stockroom";
  }, [actor, page]);
  const go = (n: number, sku = "") => {
    window.scrollTo(0, 0);
    order("stock");
    turn(0);
    navigate(n);
    search(sku);
    filter(false);
    notify("");
    fail("");
  };
  async function run(fn: () => Promise<void>) {
    working(true);
    fail("");
    notify("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  async function refresh() {
    const [p, s, d] = await Promise.all([
      request("inventory"),
      request("sales"),
      request("dashboard?days=" + days),
    ]).catch((err) => {
      connect(false);
      throw err;
    });
    items(p);
    records(s);
    stats(d);
    stamp(new Date());
    connect(true);
  }
  useEffect(() => {
    request("health")
      .then((r) => {
        connect(r.status === "ok");
        setBrand(r.brand || "Nike");
      })
      .catch(() => connect(false));
    if (sessionStorage.token) void run(async () => user(await request("me")));
  }, []);
  useEffect(() => {
    if (actor) void run(refresh);
  }, [actor, days]);
  const logo = (
    <strong className="wordmark">
      <span className="mark">
        <Layers size={22} />
      </span>
      Stockroom
    </strong>
  );
  const message = error ? (
    <p role="alert" className="bg-red-50 text-red-800 p-3 rounded-xl my-3">
      {error}
    </p>
  ) : notice ? (
    <p role="status" className="bg-green-100 p-3 rounded-xl my-3">
      {notice}
    </p>
  ) : null;
  if (!actor)
    return (
      <main className="sign-in">
        <form
          className="panel w-full max-w-sm grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget));
            void run(async () => {
              const r = await request("login", "POST", data);
              sessionStorage.token = r.token;
              user(r.actor);
            });
          }}
        >
          {logo}
          <div>
            <h1>Sign in</h1>
            <p>Access your commerce workspace.</p>
          </div>
          <label>
            Email
            <input
              type="email"
              name="email"
              required
              autoComplete="username"
              placeholder="name@company.com"
            />
          </label>
          <label>
            Password
            <input
              autoComplete="current-password"
              type="password"
              name="password"
              required
            />
          </label>
          {message}
          <button disabled={busy} className="primary">
            Sign in <ArrowUpRight />
          </button>
          <small className="flex gap-2 items-center">
            <Activity size={16} />
            {online ? "API connected" : "API unavailable or connecting"}
          </small>
        </form>
      </main>
    );
  const match = (p: Sale | Product) =>
    (p.name + " " + p.sku).toLowerCase().includes(term.toLowerCase());
  const visible = products
    .filter((p) => match(p) && (!low || p.stock < 10))
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "price"
          ? b.price - a.price
          : sort === "high"
            ? b.stock - a.stock
            : a.stock - b.stock,
    );
  const filteredSales = sales.filter(match);
  const total = page === 3 ? filteredSales.length : visible.length;
  const size = page === 3 ? 20 : 12;
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((total - 1) / size) * size),
  );
  const rows = visible.slice(start, start + (page ? size : 5));
  const role =
    actor.role === "manager"
      ? "Inventory Manager"
      : actor.role === "admin"
        ? "Administrator"
        : "Analyst";
  const actions = (p: Product) => (
    <div className="row-actions">
      {canEdit ? (
        <button
          title={page === 2 ? "Edit product" : "Set stock count"}
          onClick={() => open(p)}
        >
          <Pencil />
          {page === 2 ? "Edit" : "Adjust"}
        </button>
      ) : (
        <small>Read only</small>
      )}
      {page === 2 && admin && (
        <button
          title="Archive product"
          aria-label={"Delete " + p.name}
          onClick={() => {
            if (confirm("Archive " + p.name + "?"))
              void run(async () => {
                await request("products/" + p.id, "DELETE");
                await refresh();
                notify("Product archived");
              });
          }}
        >
          <Trash2 />
        </button>
      )}
    </div>
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    await run(async () => {
      if (page === 2)
        await request(
          edit?.id ? "products/" + edit.id : "products",
          edit?.id ? "PUT" : "POST",
          { ...data, price: Number(data.price) },
        );
      else
        await request("inventory/" + edit?.id, "PATCH", {
          stock: Number(data.stock),
        });
      open(null);
      if (page === 2 && !edit?.id) {
        setGrid(false);
        search(String(data.sku));
        turn(0);
      }
      await refresh();
      notify("Changes saved");
    });
  }
  function download(format: string) {
    void run(async () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        await request(kind + "/export?format=" + format),
      );
      a.download = kind + "." + format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
  return (
    <div className={"workspace " + (collapsed ? "collapsed" : "")}>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <aside>
        <div className="brand-head">
          {logo}
          <button
            className="mobile-exit"
            aria-label="Sign out"
            onClick={logout}
          >
            <LogOut />
          </button>
        </div>
        <div className="store">
          <Store size={17} />
          <span>
            {brand}
            <small>Demo workspace</small>
          </span>
        </div>
        <nav aria-label="Workspace">
          {pages.map((label, i) => {
            if (i === 6 && !admin) return null;
            const Icon = icons[i];
            return (
              <Fragment key={label}>
                {(i === 0 || i === 4) && (
                  <small className="nav-label">
                    {i === 0 ? "Commerce" : "Tools"}
                  </small>
                )}
                <button
                  title={label}
                  aria-label={label}
                  aria-current={page === i ? "page" : undefined}
                  className={page === i ? "active" : ""}
                  onClick={() => go(i)}
                >
                  <Icon />
                  <span>{label}</span>
                </button>
              </Fragment>
            );
          })}
        </nav>
        <div className="profile">
          <span className="avatar">{role[0]}</span>
          <span>
            {role}
            <small>{brand} workspace</small>
          </span>
          <button aria-label="Sign out" title="Sign out" onClick={logout}>
            <LogOut />
          </button>
        </div>
      </aside>
      <main id="content" className={"page page-" + page}>
        <div className="topline">
          <button
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title="Toggle sidebar"
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft />
          </button>
          <span>{brand}</span>
          <ChevronRight size={13} />
          <b>{pages[page]}</b>
          <div
            className={online ? "sync" : "sync disconnected"}
            title={
              updated
                ? "Last refreshed " + updated.toLocaleTimeString()
                : "Checking API"
            }
          >
            <i />
            {busy ? "Updating" : online ? "Connected" : "Offline"}
          </div>
          {page !== 4 && (
            <button className="ask" onClick={() => go(4)}>
              <Sparkles />
              Ask AI
            </button>
          )}
        </div>
        <div className="page-body">
          <header>
            <div>
              <h1>{pages[page]}</h1>
              <p>
                {
                  [
                    "Sales performance and stock health",
                    "Track availability and adjust stock counts",
                    "Manage your product catalog",
                    "Review transactions and export sales data",
                    "Explore your data and review proposed changes",
                    "Connect applications and test read-only requests",
                    "Manage access and review agent activity",
                  ][page]
                }
              </p>
            </div>
            {page < 4 && (
              <div className="flex flex-wrap gap-2">
                <button
                  title="Refresh data"
                  aria-label="Refresh"
                  disabled={busy}
                  onClick={() => run(refresh)}
                >
                  <RefreshCw />
                </button>
                {page === 0 ? (
                  <select
                    disabled={busy}
                    aria-label="Reporting period"
                    value={days}
                    onChange={(e) => range(+e.target.value)}
                  >
                    {[7, 30, 90].map((n) => (
                      <option key={n} value={n}>
                        Last {n} days
                      </option>
                    ))}
                  </select>
                ) : page === 2 ? (
                  canEdit && (
                    <button className="primary" onClick={() => open({})}>
                      <Plus />
                      Add product
                    </button>
                  )
                ) : (
                  <>
                    {["csv", "xlsx"].map((f) => (
                      <button key={f} onClick={() => download(f)}>
                        <Download />
                        {f.toUpperCase()}
                      </button>
                    ))}
                    {canEdit && (
                      <div>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() => picker.current?.click()}
                        >
                          <Upload />
                          Import
                        </button>
                        <input
                          ref={picker}
                          hidden
                          disabled={busy}
                          type="file"
                          accept=".csv,.xlsx"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (
                              file &&
                              confirm(
                                kind === "sales"
                                  ? "Append historical sales? Repeated imports will duplicate sales."
                                  : "Replace stock for the listed SKUs?",
                              )
                            )
                              void run(async () => {
                                const r = await request(
                                  kind + "/import",
                                  "POST",
                                  file,
                                );
                                await refresh();
                                notify(r.count + " rows imported");
                              });
                          }}
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </header>
          <div hidden={page !== 4}>
            <CommandCenter
              send={(path, body) => request("ai/" + path, "POST", body)}
              refresh={refresh}
            />
          </div>
          {page === 5 && <Developer api={request} />}
          {page === 6 && admin && <Agents api={request} refresh={refresh} />}
          {!edit && message}
          {page < 4 && (
            <>
              {!summary && busy ? (
                <Skeleton />
              ) : (
                <>
                  {page === 0 && summary && (
                    <Overview summary={summary} sales={sales} go={go} />
                  )}
                  <section className="panel listing">
                    <div className="list-bar">
                      <h2>
                        {
                          [
                            "Stock watch",
                            "Stock levels",
                            "Product catalog",
                            "Sales history",
                          ][page]
                        }{" "}
                        {page > 0 && (
                          <small className="count">
                            {total.toLocaleString()}
                          </small>
                        )}
                      </h2>
                      {page === 0 ? (
                        <button onClick={() => go(1)}>
                          All inventory <ArrowUpRight />
                        </button>
                      ) : (
                        <div className="list-filters">
                          <label className="find">
                            <Search size={15} />
                            <input
                              aria-label="Search name or SKU"
                              type="search"
                              placeholder="Search name or SKU"
                              value={term}
                              onChange={(e) => search(e.target.value)}
                            />
                          </label>
                          {page === 1 && (
                            <button
                              aria-pressed={low}
                              onClick={() => filter(!low)}
                            >
                              {low ? "Show all" : "Low stock only"}
                            </button>
                          )}
                          {page !== 3 && (
                            <label className="sort">
                              <ArrowDownUp size={14} />
                              <select
                                aria-label="Sort products"
                                value={sort}
                                onChange={(e) => order(e.target.value)}
                              >
                                <option value="stock">Lowest stock</option>
                                <option value="high">Highest stock</option>
                                <option value="name">Name A–Z</option>
                                <option value="price">Highest price</option>
                              </select>
                            </label>
                          )}
                          {page === 2 && (
                            <div className="segments">
                              <button
                                aria-label="Grid view"
                                title="Grid view"
                                aria-pressed={grid}
                                onClick={() => setGrid(true)}
                              >
                                <LayoutGrid />
                              </button>
                              <button
                                aria-label="List view"
                                title="List view"
                                aria-pressed={!grid}
                                onClick={() => setGrid(false)}
                              >
                                <List />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {!total ? (
                      <Empty
                        reset={
                          term || low
                            ? () => {
                                filter(false);
                                search("");
                              }
                            : undefined
                        }
                      />
                    ) : page === 2 && grid ? (
                      <ProductGrid products={rows} actions={actions} />
                    ) : (
                      <div className="records">
                        <table
                          className={page === 3 ? "sales" : "catalog"}
                          aria-label={pages[page] + " records"}
                        >
                          <thead>
                            <tr>
                              {(page === 3
                                ? [
                                    "Product",
                                    "SKU",
                                    "Date",
                                    "Units",
                                    "Unit price",
                                    "Total",
                                  ]
                                : [
                                    "Product",
                                    "SKU",
                                    "Price",
                                    page === 2 ? "Category" : "Stock",
                                    "Status",
                                    "Actions",
                                  ]
                              ).map((h) => (
                                <th key={h} scope="col">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {page === 3
                              ? filteredSales
                                  .slice(start, start + size)
                                  .map((s) => (
                                    <tr key={s.id}>
                                      <td>
                                        <span className="item">
                                          <Photo sku={s.sku} />
                                          {s.name}
                                        </span>
                                      </td>
                                      <td>{s.sku}</td>
                                      <td>
                                        {shortDate(s.sold_on)},{" "}
                                        {s.sold_on.slice(0, 4)}
                                      </td>
                                      <td>{s.quantity}</td>
                                      <td>{money(s.unit_price)}</td>
                                      <td>
                                        {money(s.quantity * s.unit_price)}
                                      </td>
                                    </tr>
                                  ))
                              : rows.map((p) => (
                                  <tr key={p.id}>
                                    <td>
                                      <a
                                        className="item"
                                        href={p.source_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        title="View product source"
                                      >
                                        <Photo sku={p.sku} />
                                        {p.name}
                                        <ArrowUpRight size={13} />
                                      </a>
                                    </td>
                                    <td>{p.sku}</td>
                                    <td>{money(p.price)}</td>
                                    <td>
                                      {page === 2 ? (
                                        p.category
                                      ) : (
                                        <StockCount value={p.stock} />
                                      )}
                                    </td>
                                    <td>
                                      <Status stock={p.stock} />
                                    </td>
                                    <td>{actions(p)}</td>
                                  </tr>
                                ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {page > 0 && total > 0 && (
                      <div className="pager">
                        <span>
                          {start + 1}–{Math.min(total, start + size)} of {total}{" "}
                          records
                        </span>
                        <button
                          aria-label="Previous page"
                          title="Previous page"
                          disabled={!start}
                          onClick={() => turn(start - size)}
                        >
                          <ChevronLeft />
                        </button>
                        <button
                          aria-label="Next page"
                          title="Next page"
                          disabled={start + size >= total}
                          onClick={() => turn(start + size)}
                        >
                          <ChevronRight />
                        </button>
                      </div>
                    )}
                  </section>
                </>
              )}
            </>
          )}
          <footer className="my-5 flex gap-2 items-center text-slate-500 text-xs">
            <CheckCircle2 size={15} />
            Demo data · Synthetic starting inventory and sales · USD
          </footer>
        </div>
      </main>
      {edit && (
        <dialog
          ref={dialog}
          aria-label="Edit record"
          onCancel={() => {
            open(null);
            fail("");
          }}
        >
          <form
            className="panel grid gap-4 w-full max-w-md max-h-[90vh] overflow-auto"
            onSubmit={save}
          >
            <div className="flex justify-between items-center">
              <h2>
                {page === 2
                  ? edit.id
                    ? "Edit product"
                    : "Add product"
                  : edit.name}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => {
                  open(null);
                  fail("");
                }}
              >
                <X />
              </button>
            </div>
            {page === 2 ? (
              (["name", "sku", "category", "price", "source_url"] as const).map(
                (k) => (
                  <label className="capitalize" key={k}>
                    {k.replace("_", " ")}
                    <input
                      required
                      name={k}
                      type={
                        k === "price"
                          ? "number"
                          : k === "source_url"
                            ? "url"
                            : "text"
                      }
                      min="0"
                      step=".01"
                      defaultValue={edit[k]}
                    />
                  </label>
                ),
              )
            ) : (
              <label>
                New stock count
                <input
                  required
                  type="number"
                  min="0"
                  name="stock"
                  defaultValue={edit.stock}
                />
              </label>
            )}
            {message}
            <button disabled={busy} className="primary">
              Save changes
            </button>
          </form>
        </dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
