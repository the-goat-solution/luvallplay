// Chinese (Simplified, "zh") coverage per namespace: a progress report for phases Z2-Z4 (docs/i18n/zh-chinese.md).
//
//   pnpm --filter @luvallplay/i18n zh:coverage          prints the table
//   pnpm --filter @luvallplay/i18n zh:coverage --json   the same as JSON
//
// A namespace is any src/*.ts file that exports `{ en, vi }` (the app's own words are `app` from ./app.ts, whose zh is
// ./app-zh.ts). Its zh dictionary is looked up by the exported name: `app` -> app-zh.ts's `zh`, anything else ->
// `zhNs[name]` from ./zh-namespaces.ts (the players' app's per-screen namespaces). A namespace with no zh dictionary yet
// counts as 0 keys. The admin (`admin`), website (`site`) and the rest are listed too, so the whole job is visible.
// The same numbers are used by apps/app/tests/zh-chinese.test.ts, which flips to "every key required" with ZH_COMPLETE.
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
// Not namespaces: the plumbing, and the optional languages' own files.
const SKIP = new Set(["index.ts", "format.ts", "app-en.ts", "app-vi.ts", "app-mi.ts", "app-zh.ts", "mi-namespaces.ts", "zh-namespaces.ts", "admin-zh.ts", "admin-zh-1.ts", "admin-zh-2.ts", "admin-zh-3.ts", "admin-zh-4.ts"]);

type Dict = Record<string, string>;
export type Row = { namespace: string; file: string; zh: number; en: number; missing: string[]; extra: string[]; empty: string[] };

const isDict = (v: unknown): v is Dict => !!v && typeof v === "object" && Object.values(v).every((x) => typeof x === "string");

export async function zhCoverage(): Promise<Row[]> {
  const { zh, zhNs } = (await import(pathToFileURL(path.join(SRC, "app-zh.ts")).href)) as { zh: Dict; zhNs: Record<string, Dict> };
  const { adminZh } = (await import(pathToFileURL(path.join(SRC, "admin-zh.ts")).href)) as { adminZh: Dict };
  const rows: Row[] = [];
  for (const file of readdirSync(SRC).filter((f) => f.endsWith(".ts") && !SKIP.has(f)).sort()) {
    const mod = (await import(pathToFileURL(path.join(SRC, file)).href)) as Record<string, unknown>;
    for (const [name, value] of Object.entries(mod)) {
      const pair = value as { en?: unknown; vi?: unknown } | null;
      if (!pair || !isDict(pair.en) || !isDict(pair.vi)) continue;
      const own: Dict = name === "app" ? zh : name === "admin" ? adminZh : (zhNs[name] ?? {});
      const en = pair.en;
      rows.push({
        namespace: name,
        file,
        zh: Object.keys(own).filter((k) => Object.hasOwn(en, k)).length,
        en: Object.keys(en).length,
        missing: Object.keys(en).filter((k) => !Object.hasOwn(own, k)),
        extra: Object.keys(own).filter((k) => !Object.hasOwn(en, k)),
        empty: Object.entries(own).filter(([, v]) => !v.trim()).map(([k]) => k),
      });
    }
  }
  return rows;
}

export function table(rows: readonly Row[]): string {
  const pct = (r: Row) => (r.en ? ((100 * r.zh) / r.en).toFixed(1) : "100.0");
  const width = Math.max(9, ...rows.map((r) => r.namespace.length));
  const lines = [`${"namespace".padEnd(width)}  ${"zh".padStart(5)}  ${"en".padStart(5)}  ${"%".padStart(6)}  missing`];
  for (const r of rows) lines.push(`${r.namespace.padEnd(width)}  ${String(r.zh).padStart(5)}  ${String(r.en).padStart(5)}  ${pct(r).padStart(6)}  ${r.missing.length}`);
  const zhAll = rows.reduce((n, r) => n + r.zh, 0);
  const enAll = rows.reduce((n, r) => n + r.en, 0);
  lines.push(`${"TOTAL".padEnd(width)}  ${String(zhAll).padStart(5)}  ${String(enAll).padStart(5)}  ${((100 * zhAll) / enAll).toFixed(1).padStart(6)}  ${enAll - zhAll}`);
  return lines.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = await zhCoverage();
  if (process.argv.includes("--json")) console.log(JSON.stringify(rows.map(({ missing, ...r }) => ({ ...r, missing: missing.length })), null, 2));
  else {
    console.log(table(rows));
    const bad = rows.filter((r) => r.extra.length || r.empty.length);
    for (const r of bad) console.log(`PROBLEM ${r.namespace}: ${r.extra.length} zh keys not in English (${r.extra.slice(0, 3).join(", ")}), ${r.empty.length} empty`);
    process.exitCode = bad.length ? 1 : 0;
  }
}
