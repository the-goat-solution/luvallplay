// The two switches of the Chinese (Simplified) website. Everything else about
// Chinese is derived from what is in the content. docs/i18n/zh-chinese.md,
// "Website (Z4a)".

/**
 * FLIP WHEN EVERYTHING IS TRANSLATED. While false, a missing Chinese string is
 * allowed (the page shows English for it; see `pick` in types.ts) and
 * `pnpm --filter site zh:coverage` reports what is left. Once true,
 * tests/completeness.test.ts fails for any missing Chinese string, exactly as
 * it does for English and Vietnamese.
 */
export const ZH_SITE_REQUIRED = false;

/**
 * FLIP WHEN A LAWYER OR NATIVE REVIEWER HAS APPROVED THE CHINESE LEGAL TEXT
 * (terms, privacy, child-safety standards, and the delete-account page).
 * While false the English text is the controlling text: those pages show
 * English with a short banner in Chinese, whatever Chinese exists for them,
 * and they never count as complete (so they stay noindex and out of the
 * sitemap). Where it is read: lib/messages.ts (`LEGAL_REVIEW_SECTIONS`),
 * components/Pages.tsx (`LegalPageView`), app/[lang]/delete-account/page.tsx
 * and lib/zh.ts (`zhComplete`).
 */
export const ZH_LEGAL_APPROVED = false;
