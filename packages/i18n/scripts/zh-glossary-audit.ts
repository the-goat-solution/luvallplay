// Chinese (Simplified, "zh") glossary audit: for each glossary concept, every Chinese wording actually used across the
// players' app, the admin and the website, and where. A second table lints the style rules of docs/i18n/zh-glossary.md
// (你 not 您, full-width punctuation next to Chinese, no hand-written dates or currency signs).
//
//   pnpm --filter @luvallplay/i18n zh:glossary            the report
//   pnpm --filter @luvallplay/i18n zh:glossary --strict   exits 1 if any off-glossary wording or style problem is found
//   pnpm --filter @luvallplay/i18n zh:glossary --where    also lists the file and the line of each off-glossary hit
//   pnpm --filter @luvallplay/i18n zh:glossary --length   also lists short labels whose Chinese is wider than the English
//                                                         (a static stand-in for the 375 px check: one Chinese character
//                                                         is about two Latin letters wide)
//
// Only Chinese text is read: in .ts and .json files, the string literals that contain a Chinese character (so the
// English and Vietnamese next to them in `l(en, vi, zh)` are never counted); in .zh.md files, every line. Comments are
// skipped. Decisions and reasons: docs/i18n/zh-glossary.md and docs/i18n/zh-review-2026-12.md.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const I18N = "packages/i18n/src";
const SITE = "apps/site";

/** Every file that holds Chinese the product shows. */
export function zhFiles(): string[] {
  const i18n = readdirSync(path.join(ROOT, I18N))
    .filter((f) => /^(app-zh|zh-ns-[a-z]+|admin-zh(-\d)?)\.ts$/.test(f))
    .map((f) => `${I18N}/${f}`);
  const help = readdirSync(path.join(ROOT, SITE, "content/help")).filter((f) => f.endsWith(".zh.md")).map((f) => `${SITE}/content/help/${f}`);
  const legal = readdirSync(path.join(ROOT, SITE, "content/legal")).filter((f) => f.endsWith(".zh.md")).map((f) => `${SITE}/content/legal/${f}`);
  const site = ["lib/messages.zh.ts", "lib/seo-guides.zh.ts", "content/site-content.ts", "content/availability.ts", "content/faq.json"].map((f) => `${SITE}/${f}`);
  return [...i18n, ...site, ...help, ...legal].sort();
}

const CJK = /[㐀-鿿]/;

/** The Chinese strings of one file, with their line numbers. */
export function zhStrings(file: string): { line: number; text: string }[] {
  const src = readFileSync(path.join(ROOT, file), "utf8");
  const out: { line: number; text: string }[] = [];
  src.split("\n").forEach((raw, i) => {
    const t = raw.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
    if (file.endsWith(".md")) {
      if (CJK.test(raw)) out.push({ line: i + 1, text: raw });
      return;
    }
    for (const m of raw.matchAll(/"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
      const s = m[1] ?? m[2] ?? "";
      if (CJK.test(s)) out.push({ line: i + 1, text: s });
    }
  });
  return out;
}

type Concept = {
  concept: string;
  /** The glossary's wording(s): counted, never flagged. */
  canonical: RegExp[];
  /** Other wordings for the same concept: flagged. */
  off: RegExp[];
  /** Wordings that are fine in some contexts only: counted and shown, not flagged. */
  info?: RegExp[];
  note?: string;
};

/** One line per concept. Keep in step with docs/i18n/zh-glossary.md. */
export const CONCEPTS: Concept[] = [
  { concept: "Arena (challenge area)", canonical: [/竞技场/g], off: [/擂台/g, /(?<!（)\bArena\b(?!）)/g], note: "Latin 'Arena' in Chinese text is off-glossary, except as 竞技场（Arena）" },
  { concept: "Waitlist / waiting list", canonical: [/候补名单/g, /候补(?!名单)/g, /递补/g], off: [/等位/g, /等候名单/g, /排队名单/g] },
  { concept: "Ladder", canonical: [/天梯/g], off: [/阶梯榜/g, /阶梯赛/g, /爬梯/g] },
  { concept: "Social play / session (relaxed club night)", canonical: [/休闲/g], off: [/联谊(?!赛|活动)/g, /社交俱乐部/g, /社交活动/g, /社交打球/g, /娱乐场/g], note: "社交 alone stays for the Community features (社交帖子, 社交功能)" },
  { concept: "Social tournament (one-off event)", canonical: [/联谊赛/g, /联谊活动/g], off: [/社交赛/g] },
  { concept: "Rating (skill number)", canonical: [/等级分/g], off: [/评分/g] },
  { concept: "Tier / rank level", canonical: [/段位/g], off: [/等级(?!分)/g] },
  { concept: "Jersey", canonical: [/球衣/g], off: [/队服/g] },
  { concept: "Kudos", canonical: [/点赞/g, /个赞/g], off: [/夸奖/g, /赞美/g, /好评/g] },
  { concept: "King of the Court", canonical: [/King of the Court/g, /王者场/g], off: [/擂主/g, /守擂/g] },
  { concept: "Mexicano / Americano (kept as is)", canonical: [/Mexicano/g, /Americano/g], off: [/墨西哥/g, /美式(?!足球)/g, /美国式/g] },
  { concept: "Club", canonical: [/俱乐部/g], off: [/群组/g], info: [/社团/g, /小组/g], note: "社团 is fine for an incorporated society (注册社团)" },
  { concept: "Shuttle / badminton", canonical: [/羽毛球/g], off: [/羽球/g, /毽球/g], note: "羽球 is Taiwan/Hong Kong usage" },
  { concept: "Singles / doubles / mixed", canonical: [/单打/g, /双打/g, /混双/g], off: [/单人赛/g, /双人赛/g], info: [/混合双打/g] },
  { concept: "Racket", canonical: [/球拍/g], off: [/拍子/g] },
  { concept: "Court", canonical: [/球场/g], off: [], info: [/场地/g], note: "场地 is fine for hire, fees and venues (场地费, 订场地)" },
  { concept: "Serve", canonical: [/发球/g], off: [/开球(?!，|$)/g], note: "开球 only in the 'Love all, play' score opener" },
  { concept: "Wolf (never translated)", canonical: [], off: [/狼/g] },
  { concept: "Register: 你 not 您", canonical: [/你/g], off: [/您/g] },
];

/** Style lints (docs/i18n/zh-glossary.md, "Style"). */
export const LINTS: { name: string; re: RegExp }[] = [
  { name: "half-width punctuation after Chinese", re: /[㐀-鿿][,;:!?](?=\s|[㐀-鿿]|$)/g },
  { name: "half-width punctuation before Chinese", re: /(?:^|\s)[,;!?]\s*[㐀-鿿]/g },
  { name: "half-width bracket around Chinese", re: /\([㐀-鿿][^)]*\)|[㐀-鿿]\)/g },
  { name: "space between two Chinese characters", re: /[㐀-鿿] +[㐀-鿿]/g },
  { name: "space before full-width punctuation", re: / [，。！？：；、）]/g },
  { name: "date not written like Intl zh-CN (2027年3月31日)", re: /\d{4} +年(?: *\d{1,2} *月(?: *\d{1,2} *日)?)?|\d{4}年 +\d|\d{1,2} +月(?: *\d{1,2} *日)?|\d{1,2}月 +\d{1,2} *日|\d{1,2}月\d{1,2} +日|\d{1,2}\/\d{1,2}\/\d{2,4}/g },
  { name: "bare $ amount (write NZ$ for Chinese readers)", re: /(?<!NZ)\$\s?\d/g },
];

type Hit = { file: string; line: number; match: string };

/** Hits that are right as they are: a key name next to the action it does ("空格 播放", the video labelling help). */
const ALLOW = new Set(["格 播"]);

export function audit() {
  const files = zhFiles();
  const strings = files.map((file) => ({ file, rows: zhStrings(file) }));
  const scan = (re: RegExp, skipMd = false): Hit[] => {
    const hits: Hit[] = [];
    for (const { file, rows } of strings) {
      if (skipMd && file.endsWith(".md")) continue;
      for (const { line, text } of rows) for (const m of text.replaceAll(/\{\w+\}/g, "X").matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`))) if (!ALLOW.has(m[0])) hits.push({ file, line, match: m[0] });
    }
    return hits;
  };
  const concepts = CONCEPTS.map((c) => ({
    ...c,
    canonicalHits: c.canonical.map((re) => ({ re, hits: scan(re) })),
    offHits: c.off.map((re) => ({ re, hits: scan(re) })),
    infoHits: (c.info ?? []).map((re) => ({ re, hits: scan(re) })),
  }));
  // Markdown links and front matter in .md are code-like; the hand-written date lint is about strings the app shows.
  const lints = LINTS.map((l) => ({ ...l, hits: scan(l.re) }));
  return { files, concepts, lints };
}

const byFile = (hits: Hit[]) => {
  const m = new Map<string, number>();
  for (const h of hits) m.set(path.basename(h.file), (m.get(path.basename(h.file)) ?? 0) + 1);
  return [...m].map(([f, n]) => `${f}:${n}`).join(" ");
};
const label = (re: RegExp) => re.source.replaceAll("\\b", "").replace(/\(\?[!=].*?\)/g, "");

/** Display width in Latin-letter units: a Chinese character or full-width mark counts 2, anything else 1. */
export const width = (s: string) => [...s.replaceAll(/\{\w+\}/g, "0000")].reduce((n, c) => n + (/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/.test(c) ? 2 : 1), 0);

/** Short labels (buttons, tabs, chips: English of at most 24 letters) whose Chinese is over 20% wider than the English and at least 8 Chinese characters wide. */
export async function wideLabels(): Promise<{ ns: string; key: string; en: string; zh: string; ratio: number }[]> {
  const { zhCoverage } = (await import("./zh-coverage.ts")) as { zhCoverage: () => Promise<{ namespace: string; file: string }[]> };
  const { zh, zhNs } = (await import(path.join(ROOT, I18N, "app-zh.ts"))) as { zh: Record<string, string>; zhNs: Record<string, Record<string, string>> };
  const { adminZh } = (await import(path.join(ROOT, I18N, "admin-zh.ts"))) as { adminZh: Record<string, string> };
  const out: { ns: string; key: string; en: string; zh: string; ratio: number }[] = [];
  for (const row of await zhCoverage()) {
    const mod = (await import(path.join(ROOT, I18N, row.file))) as Record<string, { en: Record<string, string> }>;
    const en = mod[row.namespace]?.en ?? {};
    const own = row.namespace === "app" ? zh : row.namespace === "admin" ? adminZh : (zhNs[row.namespace] ?? {});
    for (const [key, z] of Object.entries(own)) {
      const e = en[key];
      if (!e || e.length > 24) continue;
      const ratio = width(z) / Math.max(1, width(e));
      if (ratio > 1.2 && width(z) >= 16) out.push({ ns: row.namespace, key, en: e, zh: z, ratio });
    }
  }
  return out.sort((a, b) => b.ratio - a.ratio);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const where = process.argv.includes("--where");
  const { files, concepts, lints } = audit();
  let problems = 0;
  console.log(`Chinese glossary audit: ${files.length} files\n`);
  for (const c of concepts) {
    const off = c.offHits.reduce((n, o) => n + o.hits.length, 0);
    problems += off;
    console.log(`${off ? "FLAG" : "ok  "}  ${c.concept}${c.note ? `  (${c.note})` : ""}`);
    for (const { re, hits } of c.canonicalHits) console.log(`        canonical ${label(re).padEnd(18)} ${String(hits.length).padStart(4)}`);
    for (const { re, hits } of c.offHits) if (hits.length) {
      console.log(`        OFF       ${label(re).padEnd(18)} ${String(hits.length).padStart(4)}  ${byFile(hits)}`);
      if (where) for (const h of hits) console.log(`            ${h.file}:${h.line}  ${h.match}`);
    }
    for (const { re, hits } of c.infoHits) if (hits.length) console.log(`        context   ${label(re).padEnd(18)} ${String(hits.length).padStart(4)}  ${byFile(hits)}`);
  }
  console.log("\nStyle");
  for (const l of lints) {
    problems += l.hits.length;
    console.log(`${l.hits.length ? "FLAG" : "ok  "}  ${l.name.padEnd(44)} ${String(l.hits.length).padStart(4)}  ${byFile(l.hits)}`);
    if (where) for (const h of l.hits) console.log(`            ${h.file}:${h.line}  ${JSON.stringify(h.match)}`);
  }
  if (process.argv.includes("--length")) {
    const wide = await wideLabels();
    console.log(`\nShort labels wider in Chinese than in English (${wide.length}; check these at 375 px)`);
    for (const w of wide) console.log(`  ${w.ratio.toFixed(2)}  ${`${w.ns}.${w.key}`.padEnd(44)} ${JSON.stringify(w.en)}  ${JSON.stringify(w.zh)}`);
  }
  console.log(`\n${problems} off-glossary or style hit(s).`);
  if (process.argv.includes("--strict") && problems) process.exit(1);
}
