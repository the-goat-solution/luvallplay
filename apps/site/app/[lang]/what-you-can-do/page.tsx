import type { Metadata } from "next";
import { WhatYouCanDo } from "@/components/Guides";
import { render } from "@/components/Pages";
import { getContent } from "@/lib/content";
import { WYCD_PATH } from "@/lib/guides";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import type { Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).wycd;
  return pageMeta(lang, WYCD_PATH, m.seoTitle, m.seoDescription, await getContent());
}

export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const content = await getContent();
  return render(lang, WYCD_PATH, content, <WhatYouCanDo lang={lang} content={content} />);
}
