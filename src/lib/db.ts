import "server-only";
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;
const store = globalThis as unknown as { moozikiSql?: Sql };

/** One pool per server process, opened on first use so builds need no database. */
export function db(): Sql {
  if (!store.moozikiSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. See README.md.");
    // prepare: false keeps this working behind a transaction pooler.
    store.moozikiSql = postgres(url, { prepare: false, max: 5, idle_timeout: 20 });
  }
  return store.moozikiSql;
}
