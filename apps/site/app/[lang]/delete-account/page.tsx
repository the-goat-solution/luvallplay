import type { Metadata } from "next";
import { LegalEnglishNotice, render } from "@/components/Pages";
import { DeleteAccountForm } from "@/components/DeleteAccountForm";
import { getContent } from "@/lib/content";
import { deleteMode } from "@/lib/delete-account";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import { SUPPORT_EMAIL, href } from "@/lib/site";
import type { Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };
const PATH = "/delete-account";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).del;
  return pageMeta(lang, PATH, m.seoTitle, m.seoDescription, await getContent());
}

// The page Google Play asks for: how to delete the account in the app, what is
// deleted, and a form that does it on the web. The form is the only client code here.
export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const m = t(lang).del;
  const content = await getContent();
  const mode = deleteMode({ NODE_ENV: process.env.NODE_ENV, NEXT_PUBLIC_APP_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_APP_TURNSTILE_SITE_KEY });
  return render(
    lang,
    PATH,
    content,
    <div className="wrap page">
      <div className="page-head">
        <h1 className="h-page">{m.title}</h1>
        <p className="lead">{m.lead}</p>
      </div>
      <LegalEnglishNotice lang={lang} />
      <div className="form-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          <section className="card psec" aria-labelledby="del-app">
            <h2 id="del-app">{m.inAppTitle}</h2>
            <ol className="steps">{m.inAppSteps.map((s) => <li key={s}>{s}</li>)}</ol>
          </section>
          <section aria-labelledby="del-web" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <h2 className="h-small" id="del-web">{mode.mode === "form" ? m.webTitle : m.fallbackTitle}</h2>
            {mode.mode === "form" ? (
              <DeleteAccountForm lang={lang} siteKey={mode.siteKey} />
            ) : (
              <div className="card psec">
                <p>{m.fallbackBody(SUPPORT_EMAIL)}</p>
                <p><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
              </div>
            )}
          </section>
        </div>
        <aside className="aside" aria-labelledby="del-what">
          <div className="card psec">
            <h2 id="del-what">{m.whatTitle}</h2>
            <ul className="steps">{m.what.map((s) => <li key={s}>{s}</li>)}</ul>
            <p><a href={href(lang, "/support")}>{m.supportNote}</a></p>
          </div>
        </aside>
      </div>
    </div>,
  );
}
