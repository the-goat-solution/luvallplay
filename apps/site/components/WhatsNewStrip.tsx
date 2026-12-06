// A short strip under the hero: up to three highlighted entries from the what's-new list (content/whats-new.ts).
// Renders nothing when no entry is highlighted, so there is never an empty heading.
import { Icon } from "./icons";
import { WHATS_NEW } from "@/content/whats-new";
import { t } from "@/lib/messages";
import { href } from "@/lib/site";
import { entryHref, highlights, tickerLabel, type Entry } from "@/lib/whats-new";
import type { Lang } from "@/lib/types";

export function WhatsNewStrip({ lang, entries = WHATS_NEW }: { lang: Lang; entries?: Entry[] }) {
  const m = t(lang);
  const picked = highlights(entries, new Date());
  if (picked.length === 0) return null;
  return (
    <section className="wrap wn-strip" aria-labelledby="wn-title">
      <div className="wn-head">
        <h2 id="wn-title" className="h-card">{m.whatsNew.title}</h2>
        <a className="wn-all" href={href(lang, "/whats-new")}>{m.whatsNew.all}<Icon name="arrow" size={16} strokeWidth={2.2} /></a>
      </div>
      <ul className="wn-cards">
        {picked.map((it) => {
          const w = tickerLabel(it, lang);
          const link = entryHref(it, lang, true);
          return (
            <li key={it.key} className="card lift wn-card">
              <span className={it.status === "new" ? "chip lime" : "chip chip-soft"}>{it.status === "new" ? m.badge.new : m.badge.soon}</span>
              <h3 className="h-card wn-title">{link ? <a href={link.href} rel={link.external ? "noopener" : undefined}>{w.strong}</a> : w.strong}</h3>
              <p className="card-p">{w.rest}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
