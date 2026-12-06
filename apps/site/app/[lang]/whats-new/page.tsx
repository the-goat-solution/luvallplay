import type { Metadata } from "next";
import { render } from "@/components/Pages";
import { WHATS_NEW, UPDATED } from "@/content/whats-new";
import { getContent } from "@/lib/content";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import { entryHref, groups, tickerLabel, type Entry } from "@/lib/whats-new";
import { LOCALES, type Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };
const PATH = "/whats-new";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).whatsNew;
  return pageMeta(lang, PATH, m.seoTitle, m.seoDescription, await getContent());
}

function date(iso: string, lang: Lang) {
  return new Intl.DateTimeFormat(LOCALES[lang], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

function Group({ id, heading, entries, lang }: { id: string; heading: string; entries: Entry[]; lang: Lang }) {
  const m = t(lang);
  if (entries.length === 0) return null;
  return (
    <section className="wn-group" aria-labelledby={id}>
      <h2 id={id} className="h-card">{heading}</h2>
      <ul className="wn-list">
        {entries.map((it) => {
          const w = tickerLabel(it, lang);
          const link = entryHref(it, lang);
          return (
            <li key={it.key} className={`card wn-item${it.highlight ? " wn-hl" : ""}`}>
              <div className="wn-meta">
                <span className={it.status === "new" ? "chip lime" : "chip chip-soft"}>{it.status === "new" ? m.badge.new : m.badge.soon}</span>
                <time dateTime={it.date}>{date(it.date, lang)}</time>
              </div>
              <h3 className="h-card">{w.strong}</h3>
              <p>{w.rest}</p>
              {link ? <p><a href={link.href} rel={link.external ? "noopener" : undefined}>{m.whatsNew.all}</a></p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const m = t(lang).whatsNew;
  const content = await getContent();
  const g = groups(WHATS_NEW);
  return render(
    lang,
    PATH,
    content,
    <div className="wrap page">
      <div className="page-head">
        <h1 className="h-page">{m.title}</h1>
        <p className="lead">{m.lead}</p>
        <p className="wn-updated">{m.updated}: <time dateTime={UPDATED}>{date(UPDATED, lang)}</time></p>
      </div>
      {WHATS_NEW.length === 0 ? <p>{m.empty}</p> : null}
      <Group id="wn-new" heading={m.newHeading} entries={g.new} lang={lang} />
      <Group id="wn-soon" heading={m.soonHeading} entries={g.soon} lang={lang} />
    </div>,
  );
}
