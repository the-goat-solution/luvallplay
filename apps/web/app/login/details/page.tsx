import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { getCurrentPlayer, safeNextPath } from "@/lib/player-auth";
import { DetailsForm } from "@/components/profile/DetailsForm";
import { AuthBrand, authLook } from "@/components/profile/AuthBrand";
import { loginTheme } from "@/lib/admin-theme";
import { clubBrand } from "@/lib/club";
import styles from "@/components/profile/profile.module.css";

// The club's name and colour, not a club typed into the page (W7 7.6).
export async function generateMetadata(): Promise<Metadata> {
  return { title: `Welcome — ${(await clubBrand()).shortName}`, robots: { index: false } };
}
export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await loginTheme()).themeColor, viewportFit: "cover" };
}
export const dynamic = "force-dynamic";

// First sign-in for a brand-new account: just a name (phone optional).
export default async function DetailsPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next: rawNext } = await searchParams;
  const next = safeNextPath(rawNext);
  const player = await getCurrentPlayer();
  if (!player) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (player.firstName.trim()) redirect(next);
  const { theme, brand, style } = await authLook();
  return (
    <main className={styles.authPage} style={style}>
      <AuthBrand name={brand.shortName} logoUrl={theme.logoUrl} />
      <div className={styles.authCard}>
        <DetailsForm next={next} email={player.email} phone={player.phone ?? ""} lang={player.lang} />
      </div>
    </main>
  );
}
