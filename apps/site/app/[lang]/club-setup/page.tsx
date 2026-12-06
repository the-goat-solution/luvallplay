import type { Metadata } from "next";
import { ClubSetupKit } from "@/components/Guides";
import { render } from "@/components/Pages";
import { getContent } from "@/lib/content";
import { KIT_PATH } from "@/lib/guides";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import type { Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).kit;
  return pageMeta(lang, KIT_PATH, m.seoTitle, m.seoDescription, await getContent());
}

export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const content = await getContent();
  return render(lang, KIT_PATH, content, <ClubSetupKit lang={lang} content={content} />);
}
