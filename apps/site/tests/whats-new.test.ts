// The what's-new list (content/whats-new.ts) feeds the ticker, the strip and /whats-new.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WHATS_NEW, UPDATED } from "../content/whats-new.ts";
import { entryHref, featureEntry, groups, highlights, tickerItems, tickerLabel, type Entry } from "../lib/whats-new.ts";

const NOW = new Date("2026-12-06T00:00:00Z");
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString().slice(0, 10);
const e = (key: string, status: Entry["status"], date: string, highlight = false): Entry => ({
  key, status, date, highlight, title: { en: key, vi: key, zh: key }, line: { en: key, vi: key, zh: key },
});

test("tickerItems caps at 8 and puts new before soon", () => {
  const list = [...Array.from({ length: 6 }, (_, i) => e(`s${i}`, "soon", day(0))), ...Array.from({ length: 6 }, (_, i) => e(`n${i}`, "new", day(i)))];
  const out = tickerItems(list, NOW);
  assert.equal(out.length, 8);
  assert.deepEqual(out.slice(0, 6).map((x) => x.status), Array(6).fill("new"));
});

test("a new entry 30 days old stays in the ticker, 31 days old leaves it", () => {
  const out = tickerItems([e("a", "new", day(30)), e("b", "new", day(31))], NOW).map((x) => x.key);
  assert.deepEqual(out, ["a"]);
});

test("a soon entry with a future date stays in the ticker however far away", () => {
  assert.deepEqual(tickerItems([e("x", "soon", day(-90))], NOW).map((x) => x.key), ["x"]);
});

test("highlights returns at most 3, only highlight entries, new before soon", () => {
  const list = [e("s", "soon", day(0), true), e("n1", "new", day(1), true), e("n2", "new", day(2), true), e("n3", "new", day(3), true), e("plain", "new", day(0))];
  assert.deepEqual(highlights(list, NOW).map((x) => x.key), ["n1", "n2", "n3"]);
});

test("highlights is empty when nothing is flagged", () => {
  assert.deepEqual(highlights([e("a", "new", day(1))], NOW), []);
});

test("groups sorts each group newest first", () => {
  const g = groups([e("old", "new", day(9)), e("fresh", "new", day(1)), e("s1", "soon", day(5)), e("s2", "soon", day(2))]);
  assert.deepEqual(g.new.map((x) => x.key), ["fresh", "old"]);
  assert.deepEqual(g.soon.map((x) => x.key), ["s2", "s1"]);
});

test("the list: unique keys, three languages, ISO dates, no chat", () => {
  assert.match(UPDATED, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Set(WHATS_NEW.map((x) => x.key)).size, WHATS_NEW.length, "keys are unique");
  for (const x of WHATS_NEW) {
    assert.ok(["new", "soon"].includes(x.status), x.key);
    assert.match(x.date, /^\d{4}-\d{2}-\d{2}$/, x.key);
    for (const f of ["title", "line"] as const) {
      for (const lang of ["en", "vi", "zh"] as const) {
        const text = x[f][lang] ?? "";
        assert.ok(text.trim(), `${x.key}.${f}.${lang}`);
        assert.doesNotMatch(text, /\bchat|messag|trò chuyện|nhắn tin|tin nhắn|聊天|私信|消息|留言/i, `${x.key}.${f}.${lang} mentions chat or messaging`);
      }
    }
  }
});

test("tickerLabel falls back to English when zh is blank", () => {
  const x: Entry = { ...e("k", "new", day(0)), title: { en: "Title", vi: "Tựa", zh: "" }, line: { en: "Line", vi: "Dòng", zh: "行" } };
  assert.deepEqual(tickerLabel(x, "zh"), { strong: "Title", rest: "行" });
  assert.deepEqual(tickerLabel(x, "vi"), { strong: "Tựa", rest: "Dòng" });
});

test("entryHref: internal paths get the language prefix, external links are marked", () => {
  assert.deepEqual(entryHref({ ...e("a", "new", day(0)), href: "/vision" }, "vi"), { href: "/vi/vision", external: false });
  assert.deepEqual(entryHref({ ...e("b", "new", day(0)), href: "https://example.com/x" }, "en"), { href: "https://example.com/x", external: true });
  assert.equal(entryHref(e("c", "new", day(0)), "en"), undefined);
  assert.deepEqual(entryHref(e("c", "new", day(0)), "zh", true), { href: "/zh/whats-new#c", external: false });
});

test("the sitemap lists /whats-new in English and Vietnamese, and Chinese once it is complete", async () => {
  const { readFileSync } = await import("node:fs");
  const { assemble } = await import("../lib/content.ts");
  const { sitemapEntries } = await import("../lib/sitemap.ts");
  const { zhComplete } = await import("../lib/zh.ts");
  const docs = JSON.parse(readFileSync(new URL("../content/generated/seed.json", import.meta.url), "utf8"));
  const content = assemble(docs, null);
  const urls = sitemapEntries(content).map((s) => s.url);
  assert.ok(urls.some((u) => u.endsWith("/en/whats-new")));
  assert.ok(urls.some((u) => u.endsWith("/vi/whats-new")));
  assert.equal(urls.some((u) => u.endsWith("/zh/whats-new")), zhComplete(content, "/whats-new"));
  assert.ok(zhComplete(content, "/whats-new"), "the page's own words have Chinese");
});

test("featureEntry finds a recent new entry by feature key, and ignores old or soon ones", () => {
  const list: Entry[] = [{ ...e("a", "new", day(2)), feature: "vision" }, { ...e("b", "new", day(40)), feature: "old" }, { ...e("c", "soon", day(0)), feature: "later" }];
  assert.equal(featureEntry(list, "vision", NOW)?.key, "a");
  assert.equal(featureEntry(list, "old", NOW), undefined);
  assert.equal(featureEntry(list, "later", NOW), undefined);
});

test("every entry.feature is a key in content/availability.ts", async () => {
  const { availability } = await import("../content/availability.ts");
  const keys = new Set(availability.items.map((i) => i.key));
  for (const x of WHATS_NEW) if (x.feature) assert.ok(keys.has(x.feature), `${x.key}.feature "${x.feature}"`);
});

test("a new entry is kept through its 30th day whatever the time of day", () => {
  const lateNow = new Date("2026-12-06T23:30:00Z");
  assert.deepEqual(tickerItems([e("a", "new", "2026-11-06")], lateNow).map((x) => x.key), ["a"], "30 days ago, late in the day");
  assert.deepEqual(tickerItems([e("b", "new", "2026-11-05")], lateNow), [], "31 days ago");
});

test("a soon entry whose date has passed leaves the ticker and the strip, but stays on the page", () => {
  const list = [e("late", "soon", day(1), true), e("ok", "soon", day(-5), true), e("today", "soon", day(0), true)];
  assert.deepEqual(tickerItems(list, NOW).map((x) => x.key).sort(), ["ok", "today"]);
  assert.deepEqual(highlights(list, NOW).map((x) => x.key).sort(), ["ok", "today"]);
  assert.deepEqual(groups(list).soon.map((x) => x.key).sort(), ["late", "ok", "today"]);
});

test("list hygiene: keys are anchor-safe, soon dates are not before UPDATED, Chinese is Chinese and clean", () => {
  for (const x of WHATS_NEW) {
    assert.match(x.key, /^[a-z0-9-]+$/, `key "${x.key}"`);
    if (x.status === "soon") assert.ok(x.date >= UPDATED, `${x.key}: soon date ${x.date} is before UPDATED ${UPDATED}`);
    for (const f of ["title", "line"] as const) {
      const zh = x[f].zh ?? "";
      assert.match(zh, /[\u4e00-\u9fff]/, `${x.key}.${f}.zh has no Chinese characters`);
      assert.doesNotMatch(zh, /狼|wolf/i, `${x.key}.${f}.zh names the club`);
    }
  }
});

test("a new entry never announces a feature that availability still calls soon", async () => {
  const { availability } = await import("../content/availability.ts");
  const status = new Map(availability.items.map((i) => [i.key, i.status]));
  for (const x of WHATS_NEW) if (x.status === "new" && x.feature) assert.notEqual(status.get(x.feature), "soon", `${x.key} announces "${x.feature}", which is still soon`);
});
