import { test } from "node:test";
import assert from "node:assert/strict";
import { clubPage } from "@luvallplay/i18n/club-page";
const { en, vi } = clubPage;

test("find-clubs strings exist in English and Vietnamese", () => {
  for (const k of ["clubs_find_none_title", "clubs_find_none_body", "clubs_mine_field", "clubs_search_all", "find_suggested", "find_map_error", "clubs_find_more", "clubs_find_members"] as const) {
    assert.ok((en as Record<string, string>)[k], `en ${k}`);
    assert.ok((vi as Record<string, string>)[k], `vi ${k}`);
  }
  assert.match((en as Record<string, string>).clubs_find_members, /\{n\}/);
  assert.match((vi as Record<string, string>).clubs_find_members, /\{n\}/);
  for (const words of [en, vi]) assert.match((words as Record<string, string>).clubs_search_all, /\{q\}/);
});
