import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Features, FinderSection, ForClubs, Hero, How, Pricing, Trust, Vision } from "@/components/Home";
import { render } from "@/components/Pages";
import { WhatsNewStrip } from "@/components/WhatsNewStrip";
import { getContent } from "@/lib/content";
import { alternateLangs, jsonLd, pageMeta } from "@/lib/meta";
import { originFor } from "@/lib/site";
import { appStoreUrl, playStoreUrl } from "@/lib/store";
import { htmlLang, isLang, pick } from "@/lib/types";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  // Not a language (a browser asking /favicon.ico lands here): 404, never a crash.
  if (!isLang(lang)) notFound();
  const content = await getContent();
  return pageMeta(lang, "", pick(content.home.seoTitle, lang), pick(content.home.seoDescription, lang), content);
}

export default async function HomePage({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const content = await getContent();
  const origin = originFor(lang);
  const inLanguage = alternateLangs(content, "").map(htmlLang);
  const downloadUrls = [appStoreUrl(content.settings), playStoreUrl(content.settings)].filter((u): u is string => Boolean(u));
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Luvallplay",
      url: origin,
      logo: `${origin}/brand/luvallplay-mark.svg`,
      slogan: "Love all, play.",
      description: pick(content.home.seoDescription, lang),
      email: content.settings.contactEmail,
      sameAs: ["https://www.youtube.com/@LuvAllPlay", "https://www.instagram.com/luvallplay"],
      parentOrganization: { "@type": "Organization", name: content.settings.companyName },
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Luvallplay",
      alternateName: ["Luv All Play", "Love all, play."],
      url: origin,
      inLanguage,
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Luvallplay",
      applicationCategory: "SportsApplication",
      operatingSystem: [appStoreUrl(content.settings) && "iOS", playStoreUrl(content.settings) && "Android", "Web"].filter(Boolean).join(", "),
      ...(downloadUrls.length ? { downloadUrl: downloadUrls.length === 1 ? downloadUrls[0] : downloadUrls } : {}),
      description: pick(content.home.seoDescription, lang),
      inLanguage,
      offers: { "@type": "Offer", price: "0", priceCurrency: "NZD", description: pick(content.home.pricing.players.body, lang) },
    },
  ];
  const p = { lang, content };
  return render(lang, "", content, (
    <>
      <Hero {...p} />
      <WhatsNewStrip lang={lang} />
      <Features {...p} />
      <ForClubs {...p} />
      <How {...p} />
      <Vision {...p} />
      <Pricing {...p} />
      <Trust lang={lang} />
      <FinderSection {...p} />
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(ld)} />
    </>
  ));
}
