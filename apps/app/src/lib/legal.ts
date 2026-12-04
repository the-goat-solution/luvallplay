// The legal and support pages on luvallplay.com, by language: what the About
// group in Settings and the sign-in footer link to. They open through
// openOutside() (lib/native/open.ts): the in-app browser in the store app.
// whatYouCanDo is the sign-in screen's "see what you can do" link (the site's feature page).
export type LegalUrls = { privacy: string; terms: string; support: string; deleteAccount: string; whatYouCanDo: string };

const SITE = "https://luvallplay.com";
const urls = (lang: "en" | "vi"): LegalUrls => ({
  privacy: `${SITE}/${lang}/privacy`,
  terms: `${SITE}/${lang}/terms`,
  support: `${SITE}/${lang}/support`,
  deleteAccount: `${SITE}/${lang}/delete-account`,
  whatYouCanDo: `${SITE}/${lang}/what-you-can-do`,
});

export const LEGAL_URLS = { en: urls("en"), vi: urls("vi") } as const;

export function legalUrls(lang: "en" | "vi"): LegalUrls {
  return LEGAL_URLS[lang];
}
