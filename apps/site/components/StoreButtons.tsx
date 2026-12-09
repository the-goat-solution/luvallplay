import { ctaTarget } from "@/lib/site";
import { appStoreBadge, appStoreUrl, playStoreBadge, playStoreUrl } from "@/lib/store";
import { t } from "@/lib/messages";
import type { Lang, SiteSettings } from "@/lib/types";

// The App Store button: Apple's own badge (black or white by theme) once the
// link is set, a plain text button until then. Google Play: Google's own badge
// once its link is set (outlined on a dark ground), else the same text button.
export function StoreButtons({ lang, settings }: { lang: Lang; settings: SiteSettings }) {
  const m = t(lang);
  const apple = ctaTarget("appStore", lang, settings);
  const play = ctaTarget("playStore", lang, settings);
  const badge = appStoreBadge(lang);
  const live = Boolean(appStoreUrl(settings));
  const playBadge = playStoreBadge(lang);
  const playLive = Boolean(playStoreUrl(settings));
  return (
    <div className="stores">
      {live ? (
        <a className="store-badge" href={apple.href} rel="noopener" aria-label={m.mock.appStore}>
          <img className="badge-on-light" src={badge.black} width={badge.width} height={badge.height} alt={m.mock.appStore} />
          <img className="badge-on-dark" src={badge.white} width={badge.width} height={badge.height} alt="" aria-hidden="true" />
        </a>
      ) : (
        <a className="btn btn-dark btn-store" href={apple.href} rel={apple.external ? "noopener" : undefined}>
          {apple.soon ? <small>{m.badge.soon}</small> : null}
          {m.mock.appStore}
        </a>
      )}
      {playLive ? (
        <a className="store-badge store-badge-play" href={play.href} rel="noopener" aria-label={m.mock.playStore}>
          <img src={playBadge.src} width={playBadge.width} height={playBadge.height} alt={m.mock.playStore} />
        </a>
      ) : (
        <a className="btn btn-dark btn-store" href={play.href} rel={play.external ? "noopener" : undefined}>
          {play.soon ? <small>{m.badge.soon}</small> : null}
          {m.mock.playStore}
        </a>
      )}
    </div>
  );
}
