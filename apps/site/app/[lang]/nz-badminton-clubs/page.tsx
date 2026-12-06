import type { Metadata } from "next";
import { NzClubs } from "@/components/NzClubs";
import { render } from "@/components/Pages";
import { getContent } from "@/lib/content";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import { NZ_PATH } from "@/lib/nz-clubs";
import type { Lang } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).nzclubs;
  return pageMeta(lang, NZ_PATH, m.seoTitle, m.seoDescription, await getContent());
}

export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const content = await getContent();
  return render(lang, NZ_PATH, content, <NzClubs lang={lang} content={content} />);
}
