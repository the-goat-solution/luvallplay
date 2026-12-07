import type { Metadata } from "next";
import { NzClubs } from "@/components/NzClubs";
import { render } from "@/components/Pages";
import { getContent } from "@/lib/content";
import { pageMeta } from "@/lib/meta";
import { t } from "@/lib/messages";
import { NZ_PATH, PLATFORM_REVALIDATE, fetchPlatformClubs } from "@/lib/nz-clubs";
import type { Lang } from "@/lib/types";

// The platform's clubs are read when the page is built and again at most this often; the list never blocks or breaks the page.
export const revalidate = PLATFORM_REVALIDATE;

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as Lang;
  const m = t(lang).nzclubs;
  return pageMeta(lang, NZ_PATH, m.seoTitle, m.seoDescription, await getContent());
}

export default async function Page({ params }: Props) {
  const lang = (await params).lang as Lang;
  const [content, platform] = await Promise.all([getContent(), fetchPlatformClubs()]);
  return render(lang, NZ_PATH, content, <NzClubs lang={lang} content={content} platform={platform} />);
}
