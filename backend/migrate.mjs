// Explicit opt-in. Never seeds, resets the catalog or rotates existing credentials.
import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
try {
  const { transaction, root } = await import("./dist/db.js");
  if (
    process.env.DB_MODE !== "supabase" ||
    !process.env.DATABASE_URL ||
    process.argv[2] !== "--apply"
  )
    throw Error();
  const password = process.env.ANALYST_PASSWORD;
  if (!password || password.length < 12 || Buffer.byteLength(password) > 72)
    throw Error();
  const hash = await bcrypt.hash(password, 12);
  const sql = readFileSync(root + "/backend/sql/002-agents.sql", "utf8")
    .replace("BEGIN;", "")
    .replace(/COMMIT;\s*$/, "");
  await transaction(async (q, tls) => {
    if (!tls) throw Error();
    await q("set local lock_timeout='5s'");
    await q("set local search_path to public");
    await q("select pg_advisory_xact_lock(789043123)");
    await q(sql);
    await q(
      "insert into users(email,password_hash,role) values('analyst@demo.test',$1,'analyst') on conflict(email) do nothing",
      [hash],
    );
    const [row] = await q(
      "select role from users where email='analyst@demo.test'",
    );
    if (row?.role !== "analyst") throw Error();
  });
  console.log(
    "Agent schema and analyst account verified. Existing credentials preserved.",
  );
} catch {
  console.error(
    "Migration stopped. Check --apply, TLS, database privileges and ANALYST_PASSWORD.",
  );
  process.exitCode = 1;
}
