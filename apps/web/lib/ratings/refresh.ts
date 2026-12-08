// One club's ratings brought up to date (build sheet item 2.1): stage 1 (the
// club's verified games into the ledger, lib/ratings/ledger.ts), then stage 2
// (lib/ratings/job.ts) for each sport and discipline that stage 1 changed.
// Run in the club's context (RLS on the sources). Idempotent and safe to run
// twice at once: a second run finds the games already ledgered and rebuilds
// nothing.
import { syncClubLedger, type LedgerOptions, type LedgerSync } from "./ledger.ts";
import { rebuildRatings, type Rebuild, type TxDb } from "./job.ts";

export type ClubRefresh = { ledger: LedgerSync; rebuilt: Rebuild[] };

export async function refreshClubRatings(db: TxDb, clubId: number, options: LedgerOptions): Promise<ClubRefresh> {
  const ledger = await syncClubLedger(db, clubId, options);
  const rebuilt: Rebuild[] = [];
  for (const t of ledger.touched) rebuilt.push(await rebuildRatings(db, t.sport, t.discipline));
  return { ledger, rebuilt };
}
