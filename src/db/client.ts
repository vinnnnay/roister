import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzleServerless } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

neonConfig.fetchConnectionCache = true;

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL environment variable is not set. Add your Neon PostgreSQL connection string to .env.local."
    );
  }
  return url;
}

let cachedPool: Pool | null = null;

function createPool(): Pool {
  const pool = new Pool({
    connectionString: getDatabaseUrl(),
    max: 5,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 15_000,
  });
  pool.on("error", () => {
    if (cachedPool === pool) {
      cachedPool = null;
    }
  });
  return pool;
}

function getPool(): Pool {
  if (!cachedPool) {
    cachedPool = createPool();
  }
  return cachedPool;
}

/**
 * Stateless HTTP-backed Drizzle client (immune to idle WebSocket drops).
 * Prefer this for all single queries and reads.
 */
export function getDb() {
  const sql = neon(getDatabaseUrl());
  return drizzleHttp(sql, { schema });
}

/**
 * Pool-backed Drizzle instance for interactive transactions and FOR UPDATE SKIP LOCKED.
 */
export function getPoolDb() {
  return drizzleServerless(getPool(), { schema });
}

/**
 * Runs an interactive transaction on the WebSocket Pool, resetting the pool
 * and retrying once if a stale WebSocket ErrorEvent occurs.
 */
export async function withPoolTx<T>(
  fn: (tx: Parameters<Parameters<ReturnType<typeof getPoolDb>["transaction"]>[0]>[0]) => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await getPoolDb().transaction(fn);
    } catch (err) {
      const isWsError =
        err instanceof Error &&
        (err.message.includes("Failed query") ||
          String((err as { cause?: unknown }).cause ?? "").includes("ErrorEvent") ||
          (err as { cause?: { constructor?: { name?: string } } }).cause?.constructor?.name === "ErrorEvent");

      if (attempt === 0 && isWsError) {
        const old = cachedPool;
        cachedPool = null;
        old?.end().catch(() => {});
        continue;
      }
      throw err;
    }
  }
  throw new Error("Transaction retry exhausted");
}

export type DbClient = ReturnType<typeof getDb>;
export type PoolDbClient = ReturnType<typeof getPoolDb>;
