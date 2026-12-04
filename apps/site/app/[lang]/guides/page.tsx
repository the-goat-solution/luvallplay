import type { Metadata } from "next";
import { GuidesIndex } from "@/components/GuideArticles";
import { render } from "@/components/Pages";
import { getContent } from "@/lib/content";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import { GUIDES_PATH } from "@/lib/seo-guides";
import type { Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).guides;
  return pageMeta(lang, GUIDES_PATH, m.seoTitle, m.seoDescription, await getContent());
}

export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const content = await getContent();
  return render(lang, GUIDES_PATH, content, <GuidesIndex lang={lang} content={content} />);
}
