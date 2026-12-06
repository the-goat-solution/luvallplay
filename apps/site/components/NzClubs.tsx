// The free NZ badminton club directory page (build sheet 3.7): the badminton clubs of the club list in New Zealand,
// then "Run your club free in New Zealand" in the words the pricing page and the waitlist already use. Rendered on
// the server, no script: the list is short and a filter would only get in the way. Schema markup: lib/nz-clubs.ts.
import { jsonLd } from "@/lib/meta";
import { t } from "@/lib/messages";
import { KIT_PATH } from "@/lib/guides";
import { NZ_PATH, nzBadmintonClubs, nzSchema } from "@/lib/nz-clubs";
import { GUIDES_PATH } from "@/lib/seo-guides";
import { ctaTarget, href, logoSrc } from "@/lib/site";
import { pick, type Content, type Lang } from "@/lib/types";

type P = { lang: Lang; content: Content };

export function NzClubs({ lang, content }: P) {
  const m = t(lang);
  const w = m.nzclubs;
  const clubs = nzBadmintonClubs(content.clubs);
  const start = ctaTarget("startClub", lang, content.settings);
  return (
    <div className="wrap page">
      <nav className="crumbs" aria-label={w.title}>
        <a href={href(lang, "/")}>{w.home}</a> / <a href={href(lang, "/find-a-club")}>{m.nav.findClub}</a>
      </nav>
      <div className="page-head">
        <span className="label accent">{w.eyebrow}</span>
        <h1 className="h-page">{w.title}</h1>
        <p className="lead">{w.lead}</p>
      </div>

      <section aria-labelledby="nz-clubs" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <h2 id="nz-clubs" className="h-small">{w.listTitle}</h2>
        {clubs.length ? (
          <>
            <p className="meta-line" role="status">{clubs.length === 1 ? w.count[0] : w.count[1].replace("{n}", String(clubs.length))}</p>
            <ul className="club-grid">
              {clubs.map((c) => (
                <li key={c._id} className="card club">
                  <div className="club-top"><span className="chip chip-soft">{pick(c.audience, lang)}</span><span>{pick(c.schedule, lang)}</span></div>
                  {c.logo?.url ? <span className="club-logo"><img src={logoSrc(c.logo.url)} alt={c.logo.alt ? pick(c.logo.alt, lang) : ""} width={56} height={48} loading="lazy" /></span> : null}
                  <h3 className="h-card">{c.name}</h3>
                  <p>{[c.suburb, c.city].filter(Boolean).join(", ")}</p>
                  <p>{pick(c.description, lang)}</p>
                  <a className="btn btn-primary btn-sm" href={c.url} rel="noopener">{w.view}<span className="vh"> ({c.name}, {w.opensClub})</span></a>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="empty">
            <p>{w.empty}</p>
          </div>
        )}
      </section>

      <section className="card psec" aria-labelledby="nz-missing">
        <h2 id="nz-missing">{w.missingTitle}</h2>
        <p>{w.missingBody}</p>
        <div className="cta-row">
          <a className="btn btn-secondary" href={href(lang, "/invite-a-club")}>{w.invite}</a>
          <a className="btn btn-secondary" href={href(lang, "/find-a-club")}>{w.findAll}</a>
        </div>
      </section>

      <section className="card psec" aria-labelledby="nz-free">
        <h2 id="nz-free">{w.ctaTitle}</h2>
        <p>{w.ctaLead}</p>
        <div className="cta-row">
          <a className="btn btn-primary btn-lg" href={start.href} rel={start.external ? "noopener" : undefined}>{m.nav.startClub}</a>
          <a className="btn btn-secondary btn-lg" href={href(lang, "/pricing")}>{w.ctaPricing}</a>
          <a className="btn btn-secondary btn-lg" href={href(lang, KIT_PATH)}>{w.ctaSetup}</a>
          <a className="btn btn-secondary btn-lg" href={href(lang, GUIDES_PATH)}>{w.ctaGuides}</a>
        </div>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(nzSchema(lang, content))} />
    </div>
  );
}

/** A link to the page, for the pages that lead to it. */
export function NzLink({ lang, className = "btn btn-secondary" }: { lang: Lang; className?: string }) {
  return <a className={className} href={href(lang, NZ_PATH)}>{t(lang).nav.nzClubs}</a>;
}
