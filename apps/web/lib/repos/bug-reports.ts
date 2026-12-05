import { sql } from "../database";
import type { Db } from "../bug-reports";

/** The database, as lib/bug-reports.ts takes it (so its tests can pass their own). */
export const bugReportsDb: Db = { query: (text, params) => sql.query(text, params as unknown[] | undefined) };
