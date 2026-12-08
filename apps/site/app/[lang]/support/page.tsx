import type { Metadata } from "next";
import { render } from "@/components/Pages";
import { getContent } from "@/lib/content";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import { SAFETY_EMAIL, SUPPORT_EMAIL, href } from "@/lib/site";
import type { Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };
const PATH = "/support";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).support;
  return pageMeta(lang, PATH, m.seoTitle, m.seoDescription, await getContent());
}

export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const m = t(lang).support;
  const content = await getContent();
  return render(
    lang,
    PATH,
    content,
    <div className="wrap page">
      <div className="page-head">
        <h1 className="h-page">{m.title}</h1>
        <p className="lead">{m.lead}</p>
      </div>
      <div className="art-grid">
        <section className="card psec" aria-labelledby="sup-help">
          <h2 id="sup-help">{m.helpTitle}</h2>
          <p>{m.helpBody}</p>
          <p><a href={href(lang, "/help")}>{m.helpLink}</a></p>
        </section>
        <section className="card psec" aria-labelledby="sup-contact">
          <h2 id="sup-contact">{m.contactTitle}</h2>
          <p>{m.contactBody}</p>
          <p><a href={href(lang, "/contact")}>{m.contactLink}</a></p>
          <p>{m.emailLabel}: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
        </section>
        <section className="card psec" aria-labelledby="sup-safety">
          <h2 id="sup-safety">{m.safetyTitle}</h2>
          <p>{m.safetyBody}</p>
          <p>{m.safetyEmailLabel}: <a href={`mailto:${SAFETY_EMAIL}`}>{SAFETY_EMAIL}</a></p>
        </section>
        <section className="card psec" aria-labelledby="sup-delete">
          <h2 id="sup-delete">{m.deleteTitle}</h2>
          <p>{m.deleteBody}</p>
          <p><a href={href(lang, "/delete-account")}>{m.deleteLink}</a></p>
        </section>
        <section className="card psec" aria-labelledby="sup-legal">
          <h2 id="sup-legal">{m.privacyTitle}</h2>
          <p><a href={href(lang, "/privacy")}>{m.privacyLink}</a></p>
          <p><a href={href(lang, "/terms")}>{m.termsLink}</a></p>
        </section>
      </div>
    </div>,
  );
}
