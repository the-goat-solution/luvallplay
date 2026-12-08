// Chinese (Simplified) on the website is partial on purpose. This file is the
// one place that says when a /zh page is COMPLETE, and what the coverage
// report counts. docs/i18n/zh-chinese.md, "Website (Z4a)".
//
// A page is complete when everything it renders has a Chinese version:
//   - every L / LBlocks of the documents it shows (the `parts` below),
//   - every interface string of the message sections it reads (`sections`),
//   - the same for the Shell that frames every page (the ticker and the nav).
// Legal pages are never complete until ZH_LEGAL_APPROVED (lib/zh-flags.ts).
//
// What reads zhComplete: lib/meta.ts (noindex and hreflang) and lib/sitemap.ts.
import { FORM_ASIDE, FORM_PAGES, LEGAL_SLUGS, legalPath } from "./site.ts";
import { GUIDE_SLUGS, GUIDES, guidePath } from "./seo-guides.ts";
import { messages, zhMessages } from "./messages.ts";
import { NZ_PATH } from "./nz-clubs.ts";
import type { Availability, Content, HelpArticle, PtBlock } from "./types.ts";
import { hasText } from "./types.ts";
import { ZH_LEGAL_APPROVED } from "./zh-flags.ts";

// --- Walking a document for its L / LBlocks ------------------------------------

/** A string or block list in each language: `{ en, vi }` and maybe `zh`. */
export type Localised = { en: string | unknown[]; vi: string | unknown[]; zh?: string | unknown[] };

function isLocalised(o: Record<string, unknown>): o is Localised {
  return "en" in o && "vi" in o && (typeof o.en === "string" || Array.isArray(o.en));
}

/** Calls `visit` for every L and LBlocks inside `node`, with its path. */
export function forEachLocalised(node: unknown, path: string, visit: (l: Localised, path: string) => void): void {
  if (Array.isArray(node)) return node.forEach((n, i) => forEachLocalised(n, `${path}[${i}]`, visit));
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  if (isLocalised(o)) return visit(o, path);
  for (const [k, v] of Object.entries(o)) forEachLocalised(v, `${path}.${k}`, visit);
}

/** The Chinese a string or block list has: something non-empty. */
export const hasZh = (l: Localised): boolean => hasText(l.zh as string | PtBlock[] | undefined);

export type Tally = { total: number; zh: number; missing: string[] };
const tally = (): Tally => ({ total: 0, zh: 0, missing: [] });

/** How much of a document (or any part of it) has Chinese. */
export function documentTally(node: unknown, path: string, into: Tally = tally()): Tally {
  forEachLocalised(node, path, (l, p) => {
    into.total++;
    if (hasZh(l)) into.zh++;
    else into.missing.push(p);
  });
  return into;
}

// --- Walking the interface strings ------------------------------------------------

/** Every leaf of the English messages (a string, or a function) under `path`, with whether Chinese has it. */
export function messageTally(section: string, into: Tally = tally()): Tally {
  const en = at(messages.en, section);
  const zh = at(zhMessages, section);
  const walk = (a: unknown, b: unknown, p: string) => {
    if (Array.isArray(a)) return a.forEach((x, i) => walk(x, Array.isArray(b) ? b[i] : undefined, `${p}[${i}]`));
    if (a && typeof a === "object") return Object.entries(a).forEach(([k, v]) => walk(v, b && typeof b === "object" ? (b as Record<string, unknown>)[k] : undefined, `${p}.${k}`));
    into.total++;
    const have = typeof a === "function" ? typeof b === "function" : typeof b === "string" && b.trim() !== "";
    if (have) into.zh++;
    else into.missing.push(p);
  };
  walk(en, zh, `messages.${section}`);
  return into;
}

function at(root: unknown, dotted: string): unknown {
  return dotted.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), root);
}

/** The guides (lib/seo-guides.ts) count by their leaf strings: the Chinese text must have every field the English has. */
export function guidesTally(slugs: readonly string[] = GUIDE_SLUGS, into: Tally = tally()): Tally {
  const walk = (a: unknown, b: unknown, p: string) => {
    if (Array.isArray(a)) return a.forEach((x, i) => walk(x, Array.isArray(b) ? b[i] : undefined, `${p}[${i}]`));
    if (a && typeof a === "object") return Object.entries(a).forEach(([k, v]) => walk(v, b && typeof b === "object" ? (b as Record<string, unknown>)[k] : undefined, `${p}.${k}`));
    into.total++;
    if (typeof b === "string" && b.trim() !== "") into.zh++;
    else into.missing.push(p);
  };
  for (const slug of slugs) walk((GUIDES.en as Record<string, unknown>)[slug], (GUIDES.zh as Record<string, unknown> | undefined)?.[slug], `GUIDES.${slug}`);
  return into;
}

// --- What each page renders -------------------------------------------------------

/** What the Shell reads on every page. The ticker is in the header; the rest is the nav, footer and language switcher. */
const SHELL_SECTIONS = ["langName", "skip", "home", "nav", "badge", "switchLang", "theme", "footer", "availability.nav", "whatsNew"];

export type PageSpec = {
  /** Documents (or parts of them) the page renders. */
  parts: { id: string; node: unknown }[];
  /** Interface message sections (dotted paths into lib/messages.ts) the page reads. */
  sections: string[];
  /** The guides the page shows, which have their own file (lib/seo-guides.ts). */
  guides?: readonly string[];
  /** Why this page can never be complete yet. */
  blocked?: string;
};

const titles = (hs: HelpArticle[]) => hs.map((h) => ({ title: h.title, summary: h.summary }));

function availabilityOf(content: Content, keys: readonly string[] | undefined): Availability["items"] {
  return content.availability.items.filter((i) => keys?.includes(i.key));
}

/**
 * What one page renders, by its path without the language ("" is home), or
 * undefined for a path that is not a page of the site. KEEP THIS IN STEP WITH
 * THE PAGES: a part missing here would let a page count as complete while
 * still showing some English. When in doubt, list more (a page then needs more
 * Chinese before it is indexed, which is the safe side).
 */
export function pageSpec(content: Content, path: string): PageSpec | undefined {
  const shell: PageSpec["parts"] = [{ id: "home.ticker", node: content.home.ticker }];
  const spec = (parts: PageSpec["parts"], sections: string[] = [], extra: Partial<PageSpec> = {}): PageSpec => ({ parts: [...shell, ...parts], sections: [...SHELL_SECTIONS, ...sections], ...extra });
  const page = (key: string): PageSpec["parts"] => (content.pages[key] ? [{ id: `page.${key}`, node: content.pages[key] }] : []);
  const clubBand: PageSpec["parts"] = [{ id: "home.clubs", node: content.home.clubs }];

  if (path === "") {
    return spec([{ id: "home", node: content.home }, { id: "sports", node: content.sports }, { id: "clubs", node: content.clubs }, { id: "availability", node: content.availability }], ["trust", "score", "finder", "mock", "admin"]);
  }
  const key = path.slice(1);
  const legal = LEGAL_SLUGS.find((s) => legalPath(s) === path);
  if (legal) {
    return spec([{ id: `legal.${legal}`, node: content.legal[legal] }], ["legal"], ZH_LEGAL_APPROVED ? {} : { blocked: "legal text: English controls until ZH_LEGAL_APPROVED" });
  }
  switch (path) {
    case "/availability":
      return spec([...page(key), { id: "availability", node: content.availability }], ["availability"]);
    case "/vision":
      return spec([...page(key), ...clubBand, { id: "home.vision", node: content.home.vision }, { id: "availability.vision", node: availabilityOf(content, ["vision"]) }], ["badge", "mock"]);
    case "/for-clubs":
      return spec([...page(key), ...clubBand, { id: "faq", node: content.faq.filter((f) => f.topic !== "players") }], ["admin", "help"]);
    case "/pricing":
      return spec([...page(key), ...clubBand, { id: "home.pricing", node: content.home.pricing }, { id: "faq", node: content.faq }], ["help"]);
    case "/find-a-club":
      return spec([...page(key), { id: "sports", node: content.sports }, { id: "clubs", node: content.clubs }], ["finder"]);
    case "/about":
    case "/security":
      return spec([...page(key), ...clubBand]);
    case "/help":
      return spec([...page(key), { id: "help", node: titles(content.help) }, { id: "faq", node: content.faq }], ["help"]);
    case "/support":
      return spec([], ["support"]);
    case "/whats-new":
      return spec([], ["whatsNew"]);
    case "/delete-account":
      return spec([], ["del"], ZH_LEGAL_APPROVED ? {} : { blocked: "legal text: English controls until ZH_LEGAL_APPROVED" });
    case "/what-you-can-do":
      return spec([], ["wycd", "guides"], { guides: GUIDE_SLUGS });
    case "/club-setup":
      return spec([], ["kit", "guides"], { guides: GUIDE_SLUGS });
    case "/guides":
      return spec([], ["guides"], { guides: GUIDE_SLUGS });
    case NZ_PATH:
      return spec([{ id: "sports", node: content.sports }, { id: "clubs", node: content.clubs }], ["nzclubs"]);
  }
  const guide = GUIDE_SLUGS.find((s) => guidePath(s) === path);
  if (guide) return spec([], ["guides"], { guides: [guide] });
  const form = FORM_PAGES[key];
  if (form) {
    const asides = FORM_ASIDE[form].map((slug) => content.help.find((h) => h.slug === slug)).filter((h): h is HelpArticle => !!h);
    return spec([...page(key), { id: "sports", node: content.sports }, { id: "help.aside", node: titles(asides) }], ["form", "help", ...(form === "app" ? ["mock"] : [])]);
  }
  const article = /^\/help\/([^/]+)$/.exec(path)?.[1];
  if (article) {
    const a = content.help.find((h) => h.slug === article);
    if (!a) return undefined;
    const more = content.help.filter((h) => h.audience === a.audience && h.slug !== a.slug).slice(0, 3);
    return spec([{ id: `help.${a.slug}`, node: a }, { id: "help.more", node: titles(more) }, { id: "availability.features", node: availabilityOf(content, a.features) }], ["help", "availability"]);
  }
  return undefined;
}

/** The tally of everything one page renders. */
export function pageTally(content: Content, path: string): Tally | undefined {
  const spec = pageSpec(content, path);
  if (!spec) return undefined;
  const t = tally();
  for (const p of spec.parts) documentTally(p.node, p.id, t);
  for (const s of spec.sections) messageTally(s, t);
  if (spec.guides) guidesTally(spec.guides, t);
  if (spec.blocked) t.missing.push(spec.blocked);
  return t;
}

/**
 * A page is complete in Chinese when everything it renders has Chinese. This is
 * the one test that decides whether a /zh page may be indexed, offered as an
 * hreflang alternate and listed in the sitemap (lib/meta.ts, lib/sitemap.ts).
 * A path that is not a page of the site is never complete.
 */
export function zhComplete(content: Content, path: string): boolean {
  const t = pageTally(content, path.replace(/\/+$/, ""));
  return !!t && t.missing.length === 0;
}
