// Builds content/generated/seed.json: every seeded document in the shape
// Sanity stores. Run before dev, build, typecheck and test (see package.json).
// The file is generated and git-ignored (content/generated/), so nothing to commit.
//
// Chinese (Simplified) is optional: a help article or legal page gets its Chinese
// from a third file, `<slug>.zh.md`, next to `<slug>.en.md` and `<slug>.vi.md`
// (same front matter, same block structure). Without it the page has no `zh`.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { markdownToBlocks, parseFrontmatter } from "../lib/markdown.ts";
import { clubs, home, pages, settings, sports } from "../content/site-content.ts";
import { availability } from "../content/availability.ts";
import { LEGAL_SLUGS } from "../lib/site.ts";
import type { Doc, FaqItem, HelpArticle, LegalPage } from "../lib/types.ts";

const root = path.join(import.meta.dirname, "..", "content");
const read = (...p: string[]) => readFileSync(path.join(root, ...p), "utf8");
/** The Chinese file of a markdown document, parsed, or undefined while there is none. */
const zhOf = (dir: string, slug: string) => (existsSync(path.join(root, dir, `${slug}.zh.md`)) ? parseFrontmatter(read(dir, `${slug}.zh.md`)) : undefined);

const help: HelpArticle[] = [];
const helpDir = path.join(root, "help");
if (existsSync(helpDir)) {
  const slugs = [...new Set(readdirSync(helpDir).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.(en|vi|zh)\.md$/, "")))].sort();
  for (const slug of slugs) {
    if (!existsSync(path.join(helpDir, `${slug}.en.md`)) || !existsSync(path.join(helpDir, `${slug}.vi.md`))) {
      throw new Error(`Help article "${slug}" must exist in both languages`);
    }
    const en = parseFrontmatter(read("help", `${slug}.en.md`));
    const vi = parseFrontmatter(read("help", `${slug}.vi.md`));
    const zh = zhOf("help", slug);
    help.push({
      _id: `help.${slug}`,
      _type: "helpArticle",
      slug,
      title: { en: en.data.title, vi: vi.data.title, ...(zh ? { zh: zh.data.title } : {}) },
      summary: { en: en.data.summary, vi: vi.data.summary, ...(zh ? { zh: zh.data.summary } : {}) },
      audience: en.data.audience as HelpArticle["audience"],
      order: Number(en.data.order),
      updated: en.data.updated,
      ...(en.data.features ? { features: en.data.features.split(",").map((f) => f.trim()).filter(Boolean) } : {}),
      body: { en: markdownToBlocks(en.body), vi: markdownToBlocks(vi.body), ...(zh ? { zh: markdownToBlocks(zh.body) } : {}) },
    });
  }
  help.sort((a, b) => a.order - b.order);
}

const legal: LegalPage[] = [];
for (const slug of LEGAL_SLUGS) {
  if (!existsSync(path.join(root, "legal", `${slug}.en.md`))) continue;
  const en = parseFrontmatter(read("legal", `${slug}.en.md`));
  const vi = parseFrontmatter(read("legal", `${slug}.vi.md`));
  const zh = zhOf("legal", slug);
  legal.push({
    _id: `legal.${slug}`,
    _type: "legalPage",
    slug,
    title: { en: en.data.title, vi: vi.data.title, ...(zh ? { zh: zh.data.title } : {}) },
    summary: { en: en.data.summary, vi: vi.data.summary, ...(zh ? { zh: zh.data.summary } : {}) },
    updated: en.data.updated,
    body: { en: markdownToBlocks(en.body), vi: markdownToBlocks(vi.body), ...(zh ? { zh: markdownToBlocks(zh.body) } : {}) },
  });
}

let faq: FaqItem[] = [];
if (existsSync(path.join(root, "faq.json"))) {
  const raw = JSON.parse(read("faq.json")) as { id: string; topic: FaqItem["topic"]; q: FaqItem["q"]; a: FaqItem["a"] }[];
  faq = raw.map((f, i) => ({ _id: `faq.${f.id}`, _type: "faqItem", topic: f.topic, order: i + 1, q: f.q, a: f.a }));
}

const docs: Doc[] = [settings, availability, home, ...pages, ...sports, ...clubs, ...faq, ...help, ...legal];
mkdirSync(path.join(root, "generated"), { recursive: true });
writeFileSync(path.join(root, "generated", "seed.json"), JSON.stringify(docs, null, 1));
console.log(`seed: ${docs.length} documents (${help.length} help articles, ${legal.length} legal pages, ${faq.length} FAQ items)`);
