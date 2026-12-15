import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { TLSSocket } from "node:tls";
import { config } from "dotenv";
import { resolve } from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { readBrand, ingest } from "./brand.js";

export const root = resolve(import.meta.dirname, "../..");
config({ path: resolve(root, ".env"), quiet: true });
const remote = process.env.DATABASE_URL?.trim();
const brand = process.env.BRAND_CONFIG
  ? readBrand(resolve(root, process.env.BRAND_CONFIG))
  : undefined;
if (brand && remote)
  throw Error("Brand setup only supports isolated local databases");
export const brandName = brand?.name ?? "Nike";
const mode = process.env.DB_MODE || (remote ? "supabase" : "embedded");
if (
  !["embedded", "supabase"].includes(mode) ||
  (mode === "supabase") !== Boolean(remote)
)
  throw Error(
    "Check DB_MODE and DATABASE_URL. Supabase requires a connection URI.",
  );
if (process.env.NODE_ENV === "production" && !remote)
  throw Error("Production requires DATABASE_URL");
function securePool(connectionString: string) {
  let uri: URL;
  try {
    uri = new URL(connectionString);
  } catch {
    throw Error("Malformed PostgreSQL URI");
  }
  if (
    !["postgres:", "postgresql:"].includes(uri.protocol) ||
    !uri.hostname ||
    !uri.password ||
    uri.search ||
    uri.hash
  )
    throw Error(
      "Use a PostgreSQL URI with encoded password and no query parameters",
    );
  const path = process.env.DATABASE_CA_FILE;
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 10000,
    ssl: {
      rejectUnauthorized: true,
      ...(path ? { ca: readFileSync(resolve(root, path), "utf8") } : {}),
    },
  });
  pool.on("error", () => console.error("Idle database connection failed"));
  return pool;
}
const pool = remote ? securePool(remote) : null;
export async function closeDatabase() {
  if (pool) await pool.end();
  else await local?.close();
}
if (brand && !remote && process.env.NODE_ENV !== "test")
  mkdirSync(resolve(root, ".brand-db"), { recursive: true });
const local = pool
  ? null
  : new PGlite(
      process.env.NODE_ENV === "test"
        ? "memory://"
        : brand
          ? resolve(root, ".brand-db", brand.slug)
          : resolve(root, ".local-db"),
    );
export type Query = (sql: string, params?: unknown[]) => Promise<any[]>;
export const query: Query = async (sql, params = []) =>
  pool
    ? (await pool.query(sql, params)).rows
    : (await local!.query(sql, params)).rows;
export async function transaction<T>(
  fn: (q: Query, verifiedProtocol?: string) => Promise<T>,
): Promise<T> {
  if (local)
    return local.transaction((tx) =>
      fn(async (sql, p = []) => (await tx.query(sql, p)).rows),
    );
  const client = await pool!.connect();
  try {
    const socket = (client as unknown as { connection: { stream: unknown } })
      .connection.stream;
    if (
      !(socket instanceof TLSSocket) ||
      !socket.authorized ||
      !socket.encrypted
    )
      throw Error("Database TLS verification failed");
    await client.query("BEGIN");
    const result = await fn(
      async (sql, p = []) => (await client.query(sql, p)).rows,
      socket.getProtocol() ?? undefined,
    );
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
export const digest = (key: string) =>
  createHash("sha256").update(key).digest("hex");
export const secret =
  process.env.JWT_SECRET || (local ? randomBytes(48).toString("hex") : "");
if (secret.length < 32)
  throw Error("Set JWT_SECRET to at least 32 random characters");
export async function initialize() {
  if (
    local &&
    !(await query("select to_regclass('public.products') as existing"))[0]
      .existing
  ) {
    const sql = (file: string) =>
      readFileSync(resolve(root, "backend/sql", file + ".sql"), "utf8")
        .replace("BEGIN;", "")
        .replace(/COMMIT;\s*$/, "");
    await local.transaction(async (tx) => {
      await tx.exec(sql("schema"));
      if (brand)
        await ingest(brand, async (s, p) => (await tx.query(s, p)).rows);
      else await tx.exec(sql("seed"));
    });
  }
  if (brand) {
    const [source] = await query("select name,origin from brand_source");
    if (source?.name !== brand.name || source?.origin !== brand.origin)
      throw Error("Brand slug already in use");
  }
  if (
    local &&
    !(
      await query(
        "select 1 from information_schema.columns where table_schema='public' and table_name='agents' and column_name='permissions'",
      )
    ).length
  )
    await local.exec(
      readFileSync(resolve(root, "backend/sql/002-agents.sql"), "utf8"),
    );
  const [state] = await query(`select count(*)::int as tables from pg_class
    where relnamespace='public'::regnamespace and relrowsecurity and relname in
    ('products','inventory','sales','users','agents','audit_logs')`);
  if (state.tables !== 6) throw Error("Missing Stockroom schema or RLS");
  if (remote && process.env.PROVISION_DEMO !== "true") return;
  await transaction(async (q) => {
    for (const role of ["admin", "manager", "analyst"]) {
      const password = process.env[role.toUpperCase() + "_PASSWORD"];
      if (password) {
        if (password.length < 12 || Buffer.byteLength(password) > 72)
          throw Error("Demo passwords must be 12–72 bytes");
        const [current] = await q(
          "select password_hash from users where email=$1",
          [role + "@demo.test"],
        );
        if (current && (await bcrypt.compare(password, current.password_hash)))
          continue;
        await q(
          "insert into users(email,password_hash,role) values($1,$2,$3) on conflict(email) do update set password_hash=excluded.password_hash",
          [role + "@demo.test", await bcrypt.hash(password, 12), role],
        );
      }
    }
    const key = process.env.VIEWER_API_KEY;
    if (key) {
      if (key.length < 32)
        throw Error("Use a random viewer key of at least 32 characters");
      await q(
        "insert into agents(name,key_hash) values('Viewer',$1) on conflict(name) do update set key_hash=excluded.key_hash",
        [digest(key)],
      );
    }
  });
}
