import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

export function isDbConfigured(): boolean {
  return !!databaseUrl();
}

type DB = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __fmDb?: DB; __fmSql?: postgres.Sql };

function create(): DB {
  const url = databaseUrl();
  if (!url) {
    throw new Error(
      "Database is not configured. Set DATABASE_URL (or POSTGRES_URL) to a PostgreSQL connection string.",
    );
  }
  const sql = postgres(url, {
    // Serverless friendly: small pool, works with transaction poolers (PgBouncer / Neon / Supabase)
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 15,
    onnotice: () => {},
  });
  globalForDb.__fmSql = sql;
  return drizzle(sql, { schema });
}

/** Lazily-initialised database client (so builds succeed without a database). */
export const db: DB = new Proxy({} as DB, {
  get(_target, prop, receiver) {
    if (!globalForDb.__fmDb) globalForDb.__fmDb = create();
    return Reflect.get(globalForDb.__fmDb, prop, receiver);
  },
});

export { schema };
