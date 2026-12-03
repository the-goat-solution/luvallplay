// player_blocks (migration 0029) may not exist yet where a deploy runs ahead of
// its migration: reading blocks carries on without it, deleting an account skips
// it with a log line, and nothing but "the table doesn't exist" is let through.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hiddenFrom, listClubBlocks } from "../lib/moderation/club-content.ts";
import { isMissingTable, runIfTableExists } from "../lib/moderation/optional-table.ts";

const missing = () => Object.assign(new Error('relation "player_blocks" does not exist'), { code: "42P01" });
type Row = Record<string, unknown>;

/** A database without player_blocks: any statement that names it fails the way Postgres does. */
function withoutTable(social: Row[] = []) {
  const seen: string[] = [];
  return {
    seen,
    async query(text: string) {
      seen.push(text);
      if (text.includes("player_blocks")) throw missing();
      return { rows: social, rowCount: social.length };
    },
  };
}

test("only SQLSTATE 42P01 counts as a missing table", () => {
  assert.equal(isMissingTable(missing()), true);
  assert.equal(isMissingTable(Object.assign(new Error("x"), { code: "42703" })), false);
  assert.equal(isMissingTable(new Error("relation does not exist")), false, "words alone don't count");
  assert.equal(isMissingTable(null), false);
});

test("hiddenFrom without player_blocks: Social's blocks still hide, both ways, and no club block", async () => {
  const db = withoutTable([{ id: 7, why: "social_mine" }, { id: 8, why: "social_theirs" }]);
  const hidden = await hiddenFrom(db, { clubId: 1, viewerId: 3 });
  assert.deepEqual([...hidden.all].sort(), [7, 8]);
  assert.deepEqual([...hidden.here], []);
  assert.deepEqual([...hidden.socialMine], [7]);
  assert.equal(db.seen.length, 2, "the full read, then Social's alone");
  assert.ok(!db.seen[1].includes("player_blocks"));
});

test("hiddenFrom and listClubBlocks still fail on any other error", async () => {
  const broken = {
    query: async (): Promise<{ rows: Row[] }> => {
      throw Object.assign(new Error("connection lost"), { code: "08006" });
    },
  };
  await assert.rejects(hiddenFrom(broken, { clubId: 1, viewerId: 3 }), /connection lost/);
  await assert.rejects(listClubBlocks(broken, { clubId: 1, playerId: 3 }), /connection lost/);
});

test("the club's block list is empty without player_blocks", async () => {
  assert.deepEqual(await listClubBlocks(withoutTable(), { clubId: 1, playerId: 3 }), []);
});

test("deleting from a missing table: a savepoint keeps the transaction alive, 0 rows, a log line", async () => {
  const sent: string[] = [];
  const tx = {
    async query(text: string) {
      sent.push(text.split(" ").slice(0, 3).join(" "));
      if (text.startsWith("DELETE")) throw missing();
      return { rows: [], rowCount: 0 };
    },
  };
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (m: string) => warned.push(m);
  try {
    assert.equal(await runIfTableExists(tx, "player_blocks", "DELETE FROM player_blocks WHERE blocker_id = $1", [1]), 0);
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(sent, ["SAVEPOINT optional_table", "DELETE FROM player_blocks", "ROLLBACK TO SAVEPOINT"]);
  assert.equal(warned.length, 1);
  assert.match(warned[0], /player_blocks.*migration isn't applied/);
});

test("deleting from a table that is there answers the rows removed; any other error is thrown", async () => {
  const ok = { query: async (t: string) => ({ rows: [], rowCount: t.startsWith("DELETE") ? 2 : null }) };
  assert.equal(await runIfTableExists(ok, "player_blocks", "DELETE FROM player_blocks", []), 2);
  const sent: string[] = [];
  const bad = {
    query: async (t: string): Promise<{ rows: Row[] }> => {
      sent.push(t.split(" ")[0]);
      if (t.startsWith("DELETE")) throw Object.assign(new Error("permission denied"), { code: "42501" });
      return { rows: [] };
    },
  };
  await assert.rejects(runIfTableExists(bad, "player_blocks", "DELETE FROM player_blocks", []), /permission denied/);
  assert.deepEqual(sent, ["SAVEPOINT", "DELETE", "ROLLBACK"]);
});
