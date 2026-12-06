// The how-to guides for badminton clubs (build sheet 3.5): the index, and one
// article with its schema markup (Article, HowTo and BreadcrumbList) and its
// "Run this in Luvallplay" call to action. Words and structure are in
// lib/seo-guides.ts; the chip on each feature comes from the availability list.
import { NzLink } from "./NzClubs";
import { StatusChip } from "./Pages";
import { KIT_PATH, weakest } from "@/lib/guides";
import { jsonLd } from "@/lib/meta";
import { t } from "@/lib/messages";
import { GUIDES_PATH, GUIDES_UPDATED, GUIDE_CTA, GUIDE_SLUGS, guidePath, guideSchema, guideText, type GuideSlug } from "@/lib/seo-guides";
import { ctaTarget, href } from "@/lib/site";
import { LOCALES, type Content, type Lang } from "@/lib/types";

type P = { lang: Lang; content: Content };

function fmtDate(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALES[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/** The guides as cards (the index, and the cross-link from What you can do). */
export function GuideCards({ lang, except, as: H = "h3" }: { lang: Lang; except?: GuideSlug; as?: "h2" | "h3" }) {
  const m = t(lang).guides;
  return (
    <div className="help-grid">
      {GUIDE_SLUGS.filter((s) => s !== except).map((slug) => {
        const g = guideText(lang, slug);
        return (
          <a key={slug} className="card help-card" href={href(lang, guidePath(slug))}>
            <H className="h-small">{g.title}</H>
            <p>{g.card}</p>
            <span className="label accent">{m.read}</span>
          </a>
        );
      })}
    </div>
  );
}

export function GuidesIndex({ lang }: P) {
  const m = t(lang).guides;
  return (
    <div className="wrap page">
      <div className="page-head">
        <span className="label accent">{m.eyebrow}</span>
        <h1 className="h-page">{m.title}</h1>
        <p className="lead">{m.lead}</p>
      </div>
      <GuideCards lang={lang} as="h2" />
      <div className="cta-row"><NzLink lang={lang} /></div>
    </div>
  );
}

export function GuideArticle({ lang, content, slug }: P & { slug: GuideSlug }) {
  const m = t(lang);
  const g = guideText(lang, slug);
  const start = ctaTarget("startClub", lang, content.settings);
  return (
    <div className="wrap page">
      <nav className="crumbs" aria-label={m.guides.title}>
        <a href={href(lang, "/")}>{m.guides.home}</a> / <a href={href(lang, GUIDES_PATH)}>{m.nav.guides}</a>
      </nav>
      <article style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div className="page-head">
          <h1 className="h-page">{g.title}</h1>
          <p className="lead">{g.lead}</p>
          <p className="meta-line">{m.guides.updated}: <time dateTime={GUIDES_UPDATED}>{fmtDate(GUIDES_UPDATED, lang)}</time></p>
        </div>
        <div className="prose">
          {g.sections.map((s) => (
            <section key={s.id} aria-labelledby={`g-${s.id}`} style={{ display: "contents" }}>
              <h2 id={`g-${s.id}`}>{s.heading}</h2>
              {s.body.map((p, i) => <p key={i}>{p}</p>)}
              {s.bullets ? <ul>{s.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul> : null}
            </section>
          ))}
          <section aria-labelledby="g-steps" style={{ display: "contents" }}>
            <h2 id="g-steps">{g.stepsTitle}</h2>
            <p>{g.stepsLead}</p>
            <ol>
              {g.steps.map((s, i) => (
                <li key={i} id={`step-${i + 1}`}><b>{s.name}.</b> {s.text}</li>
              ))}
            </ol>
          </section>
          {g.after.map((s) => (
            <section key={s.id} aria-labelledby={`g-${s.id}`} style={{ display: "contents" }}>
              <h2 id={`g-${s.id}`}>{s.heading}</h2>
              {s.body.map((p, i) => <p key={i}>{p}</p>)}
              {s.bullets ? <ul>{s.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul> : null}
            </section>
          ))}
        </div>
      </article>

      <section className="card psec" aria-labelledby="g-cta">
        <h2 id="g-cta">{g.cta.title}</h2>
        <p>{g.cta.lead}</p>
        <ul className="ticks">
          {GUIDE_CTA[slug].map(([id, keys, to]) => {
            const item = g.cta.items[id];
            const state = weakest(content, keys);
            return (
              <li key={id}>
                <span>
                  <b>{item.name}</b> {state ? <StatusChip item={state} lang={lang} /> : null}
                  <br />
                  {item.body} <a href={href(lang, to)}>{m.guides.read}</a>
                </span>
              </li>
            );
          })}
        </ul>
        <p>{g.cta.honest}</p>
        <div className="cta-row">
          <a className="btn btn-primary btn-lg" href={start.href} rel={start.external ? "noopener" : undefined}>{m.nav.startClub}</a>
          <a className="btn btn-secondary btn-lg" href={href(lang, KIT_PATH)}>{m.guides.ctaStart}</a>
          <a className="btn btn-secondary btn-lg" href={href(lang, "/availability")}>{m.guides.ctaLive}</a>
        </div>
      </section>

      <section className="help-group" aria-labelledby="g-more">
        <h2 id="g-more">{m.guides.more}</h2>
        <GuideCards lang={lang} except={slug} />
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(guideSchema(lang, slug))} />
    </div>
  );
}
