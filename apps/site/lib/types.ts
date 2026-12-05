// Shapes of the site's content. The same documents live in Sanity
// (apps/site-studio/schema.ts) and in the repo's seed (content/), which the
// site falls back to when Sanity isn't configured or a document is missing.

export const LANGS = ["en", "vi", "zh"] as const;
export type Lang = (typeof LANGS)[number];
export function isLang(v: string | undefined): v is Lang {
  return v === "en" || v === "vi" || v === "zh";
}

/** What each language calls itself (the language switcher shows these, never translated). */
export const LANG_NAMES: Record<Lang, string> = { en: "English", vi: "Tiếng Việt", zh: "简体中文" };

/** A language code from a query string or a form field, or English. */
export function langOr(v: FormDataEntryValue | string | null | undefined): Lang {
  return typeof v === "string" && isLang(v) ? v : "en";
}

/** The locale each language's dates are written in (Intl). */
export const LOCALES: Record<Lang, string> = { en: "en-NZ", vi: "vi-VN", zh: "zh-CN" };

/** The BCP-47 tag for <html lang>, hreflang and lang attributes. Chinese is Simplified script: zh-Hans. */
export function htmlLang(lang: Lang): string {
  return lang === "zh" ? "zh-Hans" : lang;
}

/**
 * A string in each language. English and Vietnamese are required. Chinese (Simplified) is
 * optional while the site is translated bit by bit (docs/i18n/zh-chinese.md, "Website (Z4a)"):
 * where it is missing the page shows English. Read it with `pick`, never with `l[lang]`.
 */
export type L = { en: string; vi: string; zh?: string };

type Localised<T> = { en: T; vi: T; zh?: T };

/**
 * The text for a language. Chinese falls back to English when it is missing or empty, one
 * string at a time (never to Vietnamese). This is the only place that rule lives.
 */
export function pick(l: L, lang: Lang): string;
export function pick(l: LBlocks, lang: Lang): PtBlock[];
export function pick(l: Localised<string | PtBlock[]>, lang: Lang): string | PtBlock[] {
  if (lang === "zh") return hasText(l.zh) ? (l.zh as string | PtBlock[]) : l.en;
  return l[lang];
}

/** True when a Chinese string or block list holds something. */
export function hasText(v: string | PtBlock[] | undefined): boolean {
  return Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.trim() !== "";
}

/** A Sanity image slot. Empty until a real, consented photo is uploaded. */
export type ImageSlot = { url?: string; alt?: L } | undefined;

export type Cta = { label: L };

// --- Portable Text (the small subset the site writes and renders) ----------
export type PtSpan = { _type: "span"; _key: string; text: string; marks: string[] };
export type PtLink = { _type: "link"; _key: string; href: string };
export type PtBlock = {
  _type: "block";
  _key: string;
  style: "normal" | "h2" | "h3";
  listItem?: "bullet" | "number";
  level?: number;
  children: PtSpan[];
  markDefs: PtLink[];
};
export type LBlocks = { en: PtBlock[]; vi: PtBlock[]; zh?: PtBlock[] };

// --- Documents ---------------------------------------------------------------
export type SiteSettings = {
  _id: "siteSettings";
  _type: "siteSettings";
  /** `coming-soon`: CTAs lead to the waitlist. `live`: to the wizard and stores. */
  launchMode: "coming-soon" | "live";
  /** Off until go-live: the site sends noindex and robots.txt disallows all. */
  searchIndexing: boolean;
  wizardUrl?: string;
  appStoreUrl?: string;
  playStoreUrl?: string;
  /** A scheduling link for "Book a walkthrough". Empty: the request form. */
  bookingUrl?: string;
  contactEmail?: string;
  /** The child-safety contact on the standards page. SAFETY_CONTACT_EMAIL, when set, wins. */
  safetyEmail?: string;
  companyName: string;
  companyAddress?: string;
};

export type Feature = { key: string; title: L; body: L; status: "live" | "soon" };

/** One line of the availability list (content/availability.ts). It wins over a tile's own status. */
export type AvailabilityStatus = "live" | "limited" | "soon";
export type AvailabilityItem = { _key: string; key: string; group: "players" | "clubs" | "platform"; status: AvailabilityStatus; name: L; note: L };
export type Availability = { _id: "availability"; _type: "availability"; updated: string; items: AvailabilityItem[] };
export type TitledText = { _key: string; title: L; body: L };

export type HomePage = {
  _id: "homePage";
  _type: "homePage";
  seoTitle: L;
  seoDescription: L;
  ticker: { label: L; items: { _key: string; strong: L; rest: L }[]; linkLabel: L };
  hero: {
    badge: L;
    title: L;
    titleAccent: L;
    lead: L;
    primaryCta: L;
    secondaryCta: L;
    /** The quieter line under the buttons, for players. */
    playerLine: L;
    playerCta: L;
    photos: { _key: string; image?: ImageSlot; fallbackAlt: L }[];
    scoreLabel: L;
    scoreCaption: L;
    nextLabel: L;
    nextTitle: L;
    nextMeta: L;
    paidChip: L;
  };
  sports: { intro: L };
  features: { title: L; lead: L; items: Feature[]; sessionRows: { _key: string; name: L; meta: L; action: L }[]; feeModes: L[]; schemesCaption: L };
  vision: { eyebrow: L; title: L; lead: L; primaryCta: L; secondaryCta: L; note: L; figureCaption: L; benefits: TitledText[] };
  how: { eyebrow: L; title: L; lead: L; steps: TitledText[]; storeNote: L };
  rankings: { eyebrow: L; title: L; lead: L; note: L; cta: L };
  finder: { title: L; lead: L };
  story: { title: L; body: L; caption: L };
  clubs: { eyebrow: L; title: L; lead: L; primaryCta: L; secondaryCta: L; steps: TitledText[] };
  pricing: {
    players: { eyebrow: L; price: L; body: L; cta: L };
    clubs: { eyebrow: L; badge: L; price: L; body: L; note: L; cta: L };
  };
};

export type PageSection = { _key: string; heading: L; body: L; bullets?: L[]; /** A FeatureArt drawing name (components/ClubArt.tsx). */ art?: string };
export type Page = {
  _id: string;
  _type: "page";
  key: string;
  title: L;
  lead: L;
  seoTitle: L;
  seoDescription: L;
  sections: PageSection[];
};

export type Sport = { _id: string; _type: "sport"; key: string; name: L; status: "live" | "soon"; order: number };

export type Club = {
  _id: string;
  _type: "club";
  slug: string;
  name: string;
  sportKey: string;
  city: string;
  suburb?: string;
  country: string;
  schedule: L;
  audience: L;
  description: L;
  /** The club's own page, where a casual session is booked. */
  url: string;
  logo?: ImageSlot;
};

export type FaqItem = { _id: string; _type: "faqItem"; topic: "clubs" | "players" | "general"; order: number; q: L; a: L };

export type HelpArticle = {
  _id: string;
  _type: "helpArticle";
  slug: string;
  title: L;
  summary: L;
  audience: "organisers" | "players" | "everyone";
  order: number;
  updated: string;
  /** Availability keys this article is about: their current status shows at the top. */
  features?: string[];
  body: LBlocks;
};

export type LegalPage = {
  _id: string;
  _type: "legalPage";
  slug: "privacy" | "terms" | "child-safety";
  title: L;
  summary: L;
  updated: string;
  body: LBlocks;
};

/** Empty until a founding club gives a quote, with consent. */
export type Testimonial = {
  _id: string;
  _type: "testimonial";
  quote: L;
  name: string;
  role: L;
  club: string;
  consent: boolean;
};

export type Doc = SiteSettings | Availability | HomePage | Page | Sport | Club | FaqItem | HelpArticle | LegalPage | Testimonial;

export type Content = {
  settings: SiteSettings;
  availability: Availability;
  home: HomePage;
  pages: Record<string, Page>;
  sports: Sport[];
  clubs: Club[];
  faq: FaqItem[];
  help: HelpArticle[];
  legal: Record<string, LegalPage>;
  testimonials: Testimonial[];
};
