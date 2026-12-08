// How much of the website is in Chinese (Simplified): per document type, per interface-message section and per page,
// and which pages are complete (lib/zh.ts `zhComplete`: only those are indexed, offered as hreflang and in the sitemap).
//
//   pnpm --filter site zh:coverage            a readable table
//   pnpm --filter site zh:coverage --json     the same as JSON
//   pnpm --filter site zh:coverage --missing  also list every missing string
//
// Reads content/generated/seed.json (run `pnpm gen` first; `zh:coverage` does). Chinese added in Sanity is not seen here:
// this is the repository's own copy. docs/i18n/zh-chinese.md, "Website (Z4a)".
import { readFileSync } from "node:fs";
import { messages } from "../lib/messages.ts";
import { assemble } from "../lib/content.ts";
import { FIXED_PATHS, STATIC_PATHS } from "../lib/site.ts";
import type { Doc } from "../lib/types.ts";
import { documentTally, guidesTally, messageTally, pageTally, zhComplete, type Tally } from "../lib/zh.ts";
import { ZH_LEGAL_APPROVED, ZH_SITE_REQUIRED } from "../lib/zh-flags.ts";

const json = process.argv.includes("--json");
const showMissing = process.argv.includes("--missing");

const docs = JSON.parse(readFileSync(new URL("../content/generated/seed.json", import.meta.url), "utf8")) as Doc[];
const content = assemble(docs, null);

const pct = (t: { zh: number; total: number }) => (t.total ? `${((100 * t.zh) / t.total).toFixed(1)}%` : "-");
const row = (name: string, t: Tally) => ({ name, zh: t.zh, total: t.total, missing: t.total - t.zh, percent: pct(t) });

// Per document type.
const types = [...new Set(docs.map((d) => d._type))];
const byType = types.map((type) => {
  const t: Tally = { total: 0, zh: 0, missing: [] };
  for (const d of docs.filter((x) => x._type === type)) documentTally(d, d._id, t);
  return { ...row(type, t), paths: t.missing };
});
byType.push({ ...row("guides (lib/seo-guides.ts)", guidesTally()), paths: guidesTally().missing });

// Per interface-message section.
const sections = Object.keys(messages.en) as string[];
const bySection = sections.map((s) => {
  const t = messageTally(s);
  return { ...row(s, t), paths: t.missing };
});

// Per page.
const paths = [...STATIC_PATHS, ...FIXED_PATHS, ...content.help.map((h) => `/help/${h.slug}`)] as string[];
const byPage = paths.map((p) => {
  const t = pageTally(content, p)!;
  return { path: p || "/", complete: zhComplete(content, p), zh: t.zh, total: t.total, missing: t.missing.length, percent: pct(t) };
});

const sum = (rows: { zh: number; total: number }[]) => ({ zh: rows.reduce((n, r) => n + r.zh, 0), total: rows.reduce((n, r) => n + r.total, 0) });
const report = {
  flags: { ZH_SITE_REQUIRED, ZH_LEGAL_APPROVED },
  documents: byType,
  messages: bySection,
  pages: byPage,
  totals: { documents: sum(byType), messages: sum(bySection), pagesComplete: byPage.filter((p) => p.complete).length, pages: byPage.length },
};

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const table = (title: string, rows: { name: string; zh: number; total: number; missing: number; percent: string }[]) => {
    const w = Math.max(...rows.map((r) => r.name.length), 8);
    console.log(`\n${title}\n${"-".repeat(title.length)}`);
    console.log(`${"".padEnd(w)}  ${"zh".padStart(5)} / ${"total".padEnd(5)}  ${"missing".padStart(7)}  ${"%".padStart(6)}`);
    for (const r of rows) console.log(`${r.name.padEnd(w)}  ${String(r.zh).padStart(5)} / ${String(r.total).padEnd(5)}  ${String(r.missing).padStart(7)}  ${r.percent.padStart(6)}`);
    const s = sum(rows);
    console.log(`${"total".padEnd(w)}  ${String(s.zh).padStart(5)} / ${String(s.total).padEnd(5)}  ${String(s.total - s.zh).padStart(7)}  ${pct(s).padStart(6)}`);
  };
  console.log("Chinese (Simplified) on the website: zh strings / total strings");
  console.log(`ZH_SITE_REQUIRED = ${ZH_SITE_REQUIRED}  (true: a missing Chinese string fails the tests)`);
  console.log(`ZH_LEGAL_APPROVED = ${ZH_LEGAL_APPROVED}  (false: terms, privacy, child safety and delete-account show English under a banner)`);
  table("Documents, by type (each L / LBlocks counts once)", byType);
  table("Interface messages (lib/messages.ts), by section (functions count once)", bySection);
  console.log(`\nPages (the Shell's ticker and words count for every page): ${report.totals.pagesComplete} of ${report.totals.pages} complete in Chinese`);
  const w = Math.max(...byPage.map((p) => p.path.length));
  for (const p of byPage) console.log(`${p.complete ? "COMPLETE  " : "incomplete"}  ${p.path.padEnd(w)}  ${String(p.zh).padStart(4)} / ${String(p.total).padEnd(4)}  ${String(p.missing).padStart(4)} missing`);
  console.log("\nA page that is not COMPLETE is noindex,follow, has no zh-Hans hreflang and is not in the sitemap (lib/zh.ts).");
  if (showMissing) {
    console.log("\nMissing:");
    for (const r of [...byType, ...bySection]) for (const p of r.paths) console.log(`  ${p}`);
  }
}
