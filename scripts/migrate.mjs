// Applies pending SQL migrations from ./drizzle. Runs automatically before `next build`.
// If no database URL is configured the step is skipped so the first deploy can still build.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Prefer a direct (non-pooled) connection for DDL when the provider offers one (Neon / Vercel Postgres).
const url =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL;

if (!url) {
  console.warn(
    "[migrate] DATABASE_URL / POSTGRES_URL not set – skipping migrations. " +
      "The app will show setup instructions until a database is connected.",
  );
  process.exit(0);
}

const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
try {
  await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  console.log("[migrate] database schema is up to date");
} catch (err) {
  console.error("[migrate] migration failed:", err);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
