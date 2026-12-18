import { clubContactEmail, clubEmailLogoPath, clubName, clubPlace, currentClubBrand } from "./club-brand";
import { emailStoreLinksHtml } from "./store-links";
import { otherClubSiteUrl } from "./club-site-url.ts";
// Shared branded HTML shell for every transactional email the app sends
// (via lib/email.ts and lib/notify.ts). Table-based layout with inline
// styles only — the safe subset that survives Gmail/Outlook/Apple Mail
// stripping <style> blocks and modern CSS. Colors/fonts mirror the site's
// own palette in app/globals.css (--navy/--cream/--bronze) so a member
// recognizes the club immediately.

// The colours and type come from the club's applied brand when an email is
// built (lib/club-brand.ts, the club's theme): Three Wolves' navy, cream and
// bronze for Three Wolves, another club's own scheme for another club.
function palette() {
  const e = currentClubBrand().email;
  return {
    NAVY: e.primary,
    NAVY_DARK: e.primaryStrong,
    CREAM: e.surface,
    CREAM_DARK: e.surfaceSunken,
    BRONZE: e.accent,
    LINK: e.link,
    ON_BRONZE: e.onAccent,
    TEXT_DARK: e.ink,
    TEXT_MID: e.inkMuted,
    FOOTER_INK: e.footerInk,
    FONT_SANS: e.font,
  };
}

// The club's name and public inbox (the same address shown in the site
// footer and used as the admin alert fallback, so members always land in
// the one mailbox that's actually read) are read when an email is built, so
// they are the club's whose brand is applied (lib/club-brand.ts).

// Resend sends whatever's in EMAIL_FROM verbatim as the
// From header — a bare address (no display name) shows up in a member's
// inbox as just the raw email, not the club name. Wrap it unless it's
// already in "Name <email>" form.
export function withDisplayName(rawFrom: string): string {
  const trimmed = rawFrom.trim();
  if (trimmed.includes("<") && trimmed.includes(">")) return trimmed;
  return `${clubName()} <${trimmed}>`;
}

// Member-facing dates are stored/passed around as "YYYY-MM-DD" keys — this
// renders them the way NZ readers expect, DD/MM/YYYY.
export function formatEmailDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  if (!y || !m || !d) return dateKey;
  return `${d}/${m}/${y}`;
}

// Appended to every member-facing email so people know replies here aren't
// monitored and where to actually reach a human.
// A club that hasn't given its inbox yet gets no note (never another club's address).
export function contactFooterNote(): string {
  const { LINK } = palette();
  const inbox = clubContactEmail();
  if (!inbox) return "";
  return paragraph(
    `Questions? This inbox isn't monitored — email us directly at <a href="mailto:${inbox}" style="color:${LINK}">${inbox}</a> and we'll get back to you.`,
  );
}

export function contactFooterNoteText(): string {
  const inbox = clubContactEmail();
  if (!inbox) return "";
  return `Questions? This inbox isn't monitored — email us directly at ${inbox} and we'll get back to you.`;
}

// Absolute base URL for links/images embedded in emails — a hosted image
// URL (rather than a base64 data: URI) is what actually renders across
// Outlook/Gmail/Apple Mail, so this must resolve to a real deployed origin.
export function getSiteUrl(): string {
  // Work running as a club other than the deployment's own (MULTI_CLUB): that club's own address, never this one's.
  const other = otherClubSiteUrl();
  if (other) return other;
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "");
  if (explicit) return explicit;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/** A path on this site, or a club's own https address (its theme's logo), as an email links to it. */
export function emailAssetUrl(pathOrUrl: string): string {
  return /^https:\/\//.test(pathOrUrl) ? pathOrUrl : `${getSiteUrl()}${pathOrUrl}`;
}

export function emailLogoUrl(): string {
  return emailAssetUrl(clubEmailLogoPath());
}

export function ctaButton(label: string, href: string): string {
  const { BRONZE, FONT_SANS, ON_BRONZE } = palette();
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0">
      <tr>
        <td style="border-radius:8px;background:${BRONZE}">
          <a href="${escapeAttr(href)}" style="display:inline-block;padding:13px 28px;font-family:${FONT_SANS};font-size:15px;font-weight:700;color:${ON_BRONZE};text-decoration:none;border-radius:8px">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>
  `;
}

export function renderEmailLayout(input: {
  title: string;
  preheader?: string;
  bodyHtml: string;
}): string {
  const { NAVY_DARK, NAVY, CREAM_DARK, CREAM, TEXT_DARK, FONT_SANS, FOOTER_INK } = palette();
  const { title, preheader, bodyHtml } = input;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${CREAM_DARK};font-family:${FONT_SANS}">
    ${
      preheader
        ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>`
        : ""
    }
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM_DARK};padding:32px 16px">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${CREAM};border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(24,68,103,.08)">
            <tr>
              <td style="background:${NAVY};padding:28px 32px;text-align:center">
                ${clubEmailLogoPath() ? `<img
                  src="${emailLogoUrl()}"
                  alt="${clubName()}"
                  width="72"
                  style="display:inline-block;width:72px;height:auto;border:0"
                />` : `<span style="font-family:${FONT_SANS};font-size:20px;font-weight:700;color:${CREAM}">${escapeHtml(clubName())}</span>`}
              </td>
            </tr>
            <tr>
              <td style="padding:32px;font-family:${FONT_SANS};color:${TEXT_DARK};font-size:15px;line-height:1.7">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="background:${NAVY_DARK};padding:20px 32px;text-align:center;font-family:${FONT_SANS};font-size:12px;color:${FOOTER_INK}">
                ${clubPlace() ? `${clubName()} · ${clubPlace()}` : clubName()}${emailStoreLinksHtml(FOOTER_INK)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function paragraph(html: string): string {
  const { TEXT_MID } = palette();
  return `<p style="margin:0 0 16px;color:${TEXT_MID}">${html}</p>`;
}

export function heading(text: string): string {
  const { NAVY, FONT_SANS } = palette();
  return `<h2 style="margin:0 0 16px;font-family:${FONT_SANS};font-size:19px;font-weight:700;color:${NAVY}">${escapeHtml(text)}</h2>`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(s: string): string {
  return escapeHtml(s);
}
