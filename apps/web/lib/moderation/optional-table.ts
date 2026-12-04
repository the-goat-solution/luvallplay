// A table that a deploy can run ahead of: player_blocks (migration 0029).
//
// The code ships before the migration is applied to a database (production
// applies it by hand, on its own schedule). Until then reading who someone
// blocked must carry on without it, and deleting an account must not stop
// because there is nothing to delete from. Only "this table doesn't exist"
// (SQLSTATE 42P01) is let through; every other error is thrown as before.

type Q = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

/** Postgres's "undefined_table": the relation isn't there (yet). */
export const isMissingTable = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === "42P01";

/**
 * A statement on a table that may not exist yet, run on a connection that is
 * inside a transaction. A savepoint around it keeps a missing table from
 * aborting the transaction; any other error rolls the savepoint back and is
 * thrown (the caller's transaction then fails as it always did). Answers the
 * rows changed, or 0 with a log line when the table isn't there.
 */
export async function runIfTableExists(tx: Q, table: string, text: string, params: unknown[]): Promise<number> {
  await tx.query("SAVEPOINT optional_table");
  try {
    const res = await tx.query(text, params);
    await tx.query("RELEASE SAVEPOINT optional_table");
    return res.rowCount ?? 0;
  } catch (err) {
    // If the connection is past saving, the first error is the one to report.
    const rolledBack = await tx.query("ROLLBACK TO SAVEPOINT optional_table").then(() => true, () => false);
    if (!rolledBack) throw err;
    if (!isMissingTable(err)) throw err;
    console.warn(`[account] ${table} doesn't exist in this database yet (its migration isn't applied): nothing to delete from it.`);
    return 0;
  }
}

const warnedMissing = new Set<string>();

/**
 * A read from a table that a database may not have, outside a transaction:
 * answers no rows when the table isn't there (logged once per table and
 * process), and throws every other error as before. Used for optional parts
 * of a page, such as the Arena's live-score lookup (pv_arena_match_stats,
 * which preview databases lacked until migration 0054), so one missing table
 * doesn't take the whole page down.
 */
export async function readIfTableExists<R>(table: string, read: () => Promise<{ rows: R[] }>): Promise<{ rows: R[] }> {
  try {
    return await read();
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    if (!warnedMissing.has(table)) {
      warnedMissing.add(table);
      console.warn(`[db] ${table} doesn't exist in this database (its migration isn't applied): read as empty.`);
    }
    return { rows: [] };
  }
}
