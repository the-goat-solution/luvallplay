// A link preview (build sheet C8c): the site's name, the page's title and its host, under a post's words or in the
// composer. Everything in it is plain text from the server (React escapes it); nothing from the page is ever drawn as
// markup, and no picture of the page is shown (a third party's picture would tell that site who is looking): a globe
// on the sunken surface stands in for one.
//
// The whole card is one link that opens outside the app: a new tab with no opener and no referrer on the web, the
// in-app browser in the store app (lib/native/open.ts catches target="_blank"). Only an https address is ever a link
// (safeLink); anything else is no card at all. The external mark and its words say it leaves the app.
import "../../styles/social-links.css";
import { Icon } from "../../components/Icon.tsx";
import type { Post } from "./logic.ts";
import { useSocialT } from "./words.ts";

export type LinkPreview = NonNullable<Post["link"]>;

/** The address to open, only when it is https; null for anything else. */
export function safeLink(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The card. `draft`: in the composer, with room for its remove button (drawn by the composer over it). */
export function LinkCard({ link, draft = false }: { link: LinkPreview; draft?: boolean }) {
  const { t } = useSocialT();
  const href = safeLink(link.url);
  if (!href) return null;
  const site = link.siteName && link.siteName !== link.title ? link.siteName : null;
  // Its name for a screen reader, in reading order with pauses (the spans alone would run together): title first.
  const name = [link.title, site, link.host, t("link_opens")].filter(Boolean).join(", ");
  return (
    <a
      className={`social-link${draft ? " social-link-draft" : ""}`}
      aria-label={name}
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      referrerPolicy="no-referrer"
      data-testid="link-card"
    >
      <span className="social-link-mark" aria-hidden="true">
        <Icon name="globe" size={22} />
      </span>
      <span className="social-link-text">
        {site && <span className="social-link-site" dir="auto">{site}</span>}
        <span className="social-link-title" dir="auto">{link.title}</span>
        <span className="social-link-host">
          <span dir="ltr">{link.host}</span>
          <Icon name="external" size={14} label={t("link_opens")} />
        </span>
      </span>
    </a>
  );
}

/** While the composer's preview is on its way: the same shape, saying so (no layout jump when it arrives). */
export function LinkCardWaiting({ host }: { host: string }) {
  const { t } = useSocialT();
  return (
    <div className="social-link social-link-draft social-link-wait" role="status" aria-live="polite" aria-busy="true">
      <span className="social-link-mark skeleton" aria-hidden="true" />
      <span className="social-link-text">
        <span className="social-link-title">{t("link_loading")}</span>
        <span className="social-link-host">
          <span dir="ltr">{host}</span>
        </span>
      </span>
    </div>
  );
}
