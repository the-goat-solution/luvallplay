import type { Metadata, Viewport } from "next";
import Link from "next/link";
import p from "@/components/profile/profile.module.css";
import s from "../start.module.css";
import { startLang } from "../lang";
import { TERMS_VERSION } from "@/lib/onboarding/start";
import { TERMS } from "./text";

// The club terms an applicant agrees to on /start (TERMS_VERSION). The text is
// a plain-language draft: it is shown with a "pending legal review" note until
// NEXT_PUBLIC_CLUB_TERMS_URL points at the reviewed text, which then replaces it.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Luvallplay club terms", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#0a2a20" };

export default async function TermsPage() {
  const lang = await startLang();
  const x = TERMS[lang];
  return (
    <main className={`${p.authPage} ${s.page}`} lang={lang}>
      <div className={`${p.authCard} ${s.card}`}>
        <h1 className={s.h1}>{x.title}</h1>
        <p className={s.lead}>{x.draft} ({TERMS_VERSION})</p>
        {x.sections.map(([h, body]) => (
          <section key={h}>
            <h2>{h}</h2>
            <p>{body}</p>
          </section>
        ))}
        <p>
          <Link className={s.textLink} href="/start">
            {x.back}
          </Link>
        </p>
      </div>
    </main>
  );
}
