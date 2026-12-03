import { ctaTarget } from "@/lib/site";
import { appStoreUrl } from "@/lib/store";
import { appStoreBadge } from "@/lib/store-badge";
import { t } from "@/lib/messages";
import type { Lang, SiteSettings } from "@/lib/types";

// The App Store button: Apple's own badge when its artwork is in public/badges
// (lib/store.ts), a plain text button until then. Google Play stays "coming soon".
export function StoreButtons({ lang, settings }: { lang: Lang; settings: SiteSettings }) {
  const m = t(lang);
  const apple = ctaTarget("appStore", lang, settings);
  const play = ctaTarget("playStore", lang, settings);
  const badge = appStoreBadge(lang);
  const live = Boolean(appStoreUrl(settings));
  return (
    <div className="stores">
      {live && badge ? (
        <a className="store-badge" href={apple.href} rel="noopener" aria-label={m.mock.appStore}>
          <img src={badge.src} width={badge.width} height={badge.height} alt={m.mock.appStore} />
        </a>
      ) : (
        <a className="btn btn-dark btn-store" href={apple.href} rel={apple.external ? "noopener" : undefined}>
          {apple.soon ? <small>{m.badge.soon}</small> : null}
          {m.mock.appStore}
        </a>
      )}
      <a className="btn btn-dark btn-store" href={play.href} rel={play.external ? "noopener" : undefined}>
        {play.soon ? <small>{m.badge.soon}</small> : null}
        {m.mock.playStore}
      </a>
    </div>
  );
}
