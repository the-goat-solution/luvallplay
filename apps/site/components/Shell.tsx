// The frame around every page: skip link, header with the ticker, footer.
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { ThemeSwitch } from "./ThemeSwitch";
import { t } from "@/lib/messages";
import { appStoreUrl } from "@/lib/store";
import { appUrl, ctaTarget, href, notYetLive } from "@/lib/site";
import { zhComplete } from "@/lib/zh";
import { WHATS_NEW } from "@/content/whats-new";
import { entryHref, tickerItems, tickerLabel } from "@/lib/whats-new";
import { htmlLang, LANG_NAMES, LANGS, pick, type Content, type Lang } from "@/lib/types";

type Props = { lang: Lang; path: string; content: Content; children: ReactNode; mainId?: string };

export function Logo({ dark = false, height = 30 }: { dark?: boolean; height?: number }) {
  // The files are the brand's own (public/brand). On dark grounds: lime petals, white wordmark.
  if (dark) return <img src="/brand/luvallplay-lockup-dark.svg" alt="Luvallplay" width={Math.round(height * 5.205)} height={height} style={{ height, width: "auto" }} />;
  return (
    <>
      <img className="hdr-logo logo-light" src="/brand/luvallplay-lockup.svg" alt="Luvallplay" width={156} height={30} />
      <img className="hdr-logo logo-dark" src="/brand/luvallplay-lockup-dark.svg" alt="Luvallplay" width={156} height={30} />
    </>
  );
}

/**
 * The language switcher: each language in its own name, the current one marked. Nothing here picks a language for the visitor.
 * A link to a Chinese page that is not complete in Chinese carries no hreflang (it is not offered as an alternate, lib/zh.ts).
 */
function Languages({ lang, path, label, offerZh }: { lang: Lang; path: string; label: string; offerZh: boolean }) {
  return (
    <span className="nav-langs" role="group" aria-label={label}>
      {LANGS.map((l) =>
        l === lang ? (
          <span key={l} className="nav-lang-cur" aria-current="true" lang={htmlLang(l)}>{LANG_NAMES[l]}</span>
        ) : (
          <a key={l} className="nav-lang" href={href(l, path)} hrefLang={l === "zh" && !offerZh ? undefined : htmlLang(l)} lang={htmlLang(l)}>{LANG_NAMES[l]}</a>
        ),
      )}
    </span>
  );
}

export function Shell({ lang, path, content, children, mainId = "main" }: Props) {
  const m = t(lang);
  const { ticker } = content.home;
  const offerZh = zhComplete(content, path);
  const startClub = ctaTarget("startClub", lang, content.settings);
  const login = appUrl();
  const links: [string, string, boolean?][] = [
    ["/for-clubs", m.nav.forClubs],
    ["/availability", m.availability.nav],
    ["/whats-new", m.nav.whatsNew],
    ["/pricing", m.nav.pricing],
    ["/vision", m.nav.vision, true],
    ["/find-a-club", m.nav.findClub],
    ["/help", m.nav.help],
  ];
  const nav = (id: string) => (
    <nav aria-label={id === "d" ? m.nav.main : m.nav.menu} className="nav">
      {links.map(([p, label, isNew]) => (
        <a key={p} href={href(lang, p)} aria-current={path === p ? "page" : undefined}>
          {label}
          {isNew ? <span className="chip lime">{m.badge.new}</span> : null}
        </a>
      ))}
      {/* On a wide screen the switcher sits in the ticker bar (the nav has no room for three language names). */}
      {id === "m" ? <Languages lang={lang} path={path} label={m.switchLang} offerZh={offerZh} /> : null}
    </nav>
  );
  // The ticker is the what's-new list (content/whats-new.ts); the CMS ticker items are ignored on purpose, so a stale
  // CMS entry can never override it. Only the label and the link label still come from content.
  const entries = tickerItems(WHATS_NEW, new Date());
  const items = (hidden: boolean) =>
    entries.map((it) => {
      const w = tickerLabel(it, lang);
      const link = entryHref(it, lang, true);
      const body = (
        <>
          <span className={it.status === "new" ? "chip lime" : "chip chip-soft"}>{it.status === "new" ? m.badge.new : m.badge.soon}</span>
          <b>{w.strong}</b>
          <span>· {w.rest}</span>
        </>
      );
      return (
        <li key={it.key + (hidden ? "h" : "")} aria-hidden={hidden || undefined}>
          {link ? <a href={link.href} rel={link.external ? "noopener" : undefined} tabIndex={hidden ? -1 : undefined}>{body}</a> : body}
        </li>
      );
    });
  return (
    <>
      <header className="hdr-wrap">
        <a className="skip" href={`#${mainId}`}>{m.skip}</a>
        <div className="hdr glass">
          <div className="hdr-row">
            <a href={href(lang, "/")} aria-label={m.home}><Logo /></a>
            <div className="nav-desktop">{nav("d")}</div>
            <div className="hdr-cta">
              <a className="btn btn-secondary btn-sm btn-login" href={login}>{m.nav.logIn}</a>
              <a className="btn btn-primary btn-getapp" href={startClub.href}>{m.nav.startClub}</a>
              <details className="menu">
                <summary><Icon name="menu" size={20} />{m.nav.menu}</summary>
                <div className="menu-panel">
                  {nav("m")}
                  <a className="btn btn-secondary" style={{ width: "100%", marginTop: 8 }} href={login}>{m.nav.logIn}</a>
                  <a className="btn btn-primary" style={{ width: "100%", marginTop: 8 }} href={startClub.href}>{m.nav.startClub}</a>
                </div>
              </details>
            </div>
          </div>
          <div className="ticker">
            <span className="ticker-label label lime"><span className="dot" aria-hidden="true" />{pick(ticker.label, lang)}</span>
            {entries.length > 0 ? (
              <div className="marquee">
                <ul className="track">{items(false)}{items(true)}</ul>
              </div>
            ) : <div className="marquee" />}
            <a className="ticker-link" href={href(lang, "/whats-new")}>{m.whatsNew.title}<Icon name="arrow" size={14} strokeWidth={2.2} /></a>
            <Languages lang={lang} path={path} label={m.switchLang} offerZh={offerZh} />
          </div>
        </div>
      </header>
      <main id={mainId} lang={htmlLang(lang)}>{children}</main>
      <footer className="ftr navy on-dark">
        <div className="wrap ftr-in">
          <p className="ftr-tag">Love all, <span>play.</span></p>
          <div className="ftr-row">
            <a href={href(lang, "/")} aria-label={m.home}><Logo dark height={32} /></a>
            <nav aria-label={m.nav.footer}>
              {([["/about", m.nav.about], ["/whats-new", m.nav.whatsNew], ["/what-you-can-do", m.nav.whatYouCanDo], ["/club-setup", m.nav.clubSetup], ["/guides", m.nav.guides], ["/security", m.nav.security], ["/availability", m.availability.nav], ["/help", m.nav.help], ["/contact", m.nav.contact], ["/support", m.nav.support], ["/privacy", m.nav.privacy], ["/terms", m.nav.terms], ["/safety/child-safety", m.nav.childSafety]] as const).map(([p, label]) => (
                <a key={p} href={href(lang, p)}>{label}</a>
              ))}
              <Languages lang={lang} path={path} label={m.switchLang} offerZh={offerZh} />
            </nav>
          </div>
          <div className="ftr-meta">
            <span>{m.footer.productOf} {content.settings.companyName}{m.footer.sep} {m.footer.rights}</span>
            {appStoreUrl(content.settings) ? <a href={appStoreUrl(content.settings) as string} rel="noopener">{m.footer.onAppStore}</a> : null}
            {notYetLive(content, "androidApp") ? <span>{m.footer.stores}</span> : null}
            <ThemeSwitch label={m.theme.label} names={[m.theme.auto, m.theme.light, m.theme.dark]} />
          </div>
        </div>
      </footer>
    </>
  );
}
