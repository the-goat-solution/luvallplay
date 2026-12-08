import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GuideArticle } from "@/components/GuideArticles";
import { render } from "@/components/Pages";
import { getContent } from "@/lib/content";
import { pageMeta } from "@/lib/meta";
import { GUIDE_SLUGS, guidePath, guideText, isGuideSlug } from "@/lib/seo-guides";
import { LANGS, type Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string; slug: string }> };

export const dynamicParams = false;
export function generateStaticParams() {
  return LANGS.flatMap((lang) => GUIDE_SLUGS.map((slug) => ({ lang, slug })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = (await params) as { lang: Lang; slug: string };
  if (!isGuideSlug(slug)) return {};
  const g = guideText(lang, slug);
  return pageMeta(lang, guidePath(slug), `${g.seoTitle} · Luvallplay`, g.seoDescription, await getContent());
}

export default async function Page({ params }: Props) {
  const { lang, slug } = (await params) as { lang: Lang; slug: string };
  if (!isGuideSlug(slug)) notFound();
  const content = await getContent();
  return render(lang, guidePath(slug), content, <GuideArticle lang={lang} content={content} slug={slug} />);
}
