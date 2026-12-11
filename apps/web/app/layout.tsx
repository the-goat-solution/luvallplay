import type { Metadata } from "next";
import Script from "next/script";
import { Providers } from "./providers";
import { clubConfig } from "@/lib/club";
import { enabledModules } from "@/lib/club-modules";
import { sql } from "@/lib/database";
import { forBrowser, publicClub } from "@/lib/club-public";
import { applyClubTerms } from "@/lib/club-terms";
import { clubMeta } from "@/lib/club-meta";
import { applyClubBrand } from "@/lib/club-brand";
import { playerAppUrl } from "@/lib/app-cutover";
import { currentCutoverStage } from "@/lib/cutover-state";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const m = clubMeta(await clubConfig());
  return {
    title: m.title,
    description: m.description,
    // Home-screen app on iPhone/iPad (the manifest covers Android).
    appleWebApp: { capable: true, title: m.appTitle, statusBarStyle: "black-translucent" },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The club's public settings, for client components (useClub()). Never
  // throws: the built-in values answer when the database can't.
  // The members' move to the app (the sunset plan): the stage in force, for the header's link and the members' banner.
  const club = publicClub(await clubConfig(), await enabledModules(sql), { stage: await currentCutoverStage(), url: playerAppUrl() });
  applyClubTerms(club.terms);
  applyClubBrand(club.brand);
  return (
    <html lang="en">
      <body>
        <Providers club={forBrowser(club)}>{children}</Providers>
        <Script src="https://js.stripe.com/v3/" strategy="lazyOnload" />
      </body>
    </html>
  );
}
