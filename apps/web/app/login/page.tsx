import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentPlayer, safeNextPath } from "@/lib/player-auth";
import { getRecaptchaSiteKey, isSmsAvailable } from "@/lib/sms";
import { LoginForm } from "@/components/profile/LoginForm";
import { LangSync, LangToggle } from "@/components/profile/LangToggle";
import { AuthBrand, authLook } from "@/components/profile/AuthBrand";
import { loginTheme } from "@/lib/admin-theme";
import { clubBrand } from "@/lib/club";
import styles from "@/components/profile/profile.module.css";
import { smartAppBannerMeta, storeLinks } from "@/lib/store-links";

// The club's name and colour, not a club typed into the page (W7 7.6).
export async function generateMetadata(): Promise<Metadata> {
  const brand = await clubBrand();
  return {
    title: `Sign in — ${brand.name}`,
    robots: { index: false },
    // Smart App Banner: only once NEXT_PUBLIC_APPLE_APP_ID is set (lib/store-links.ts).
    other: smartAppBannerMeta(),
  };
}

export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await loginTheme()).themeColor, viewportFit: "cover" };
}

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; email?: string; expired?: string; signed_out?: string; stepup?: string }>;
}) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const dbReady = Boolean(process.env.POSTGRES_URL);
  // Step-up (admin): already signed in, but admin needs a sign-in within the
  // last 12 hours. Show the form with their email filled in instead of
  // bouncing straight back.
  // stepup=action: a sensitive admin action needs a code entered in the last
  // five minutes (lib/admin-step-up.ts); same form, its own wording.
  const stores = storeLinks();
  const stepUpAction = params.stepup === "action";
  const stepUp = params.stepup === "1" || stepUpAction;
  const current = dbReady ? await getCurrentPlayer() : null;
  if (current && !stepUp) redirect(next);

  // Rendered with the right options already in place, so "Text me a code"
  // never flashes up and then disappears when the free texts are used up.
  const [smsAvailable, siteKey] = dbReady
    ? await Promise.all([isSmsAvailable(), getRecaptchaSiteKey().catch(() => null)])
    : [false, null];

  const { theme, brand, style } = await authLook();

  return (
    <main className={styles.authPage} style={style}>
      <LangSync />
      <AuthBrand name={brand.shortName} logoUrl={theme.logoUrl} />
      <div className={styles.authCard}>
        <LoginForm
          smsAvailable={smsAvailable}
          recaptchaSiteKey={siteKey}
          next={next}
          defaultEmail={params.email ?? (stepUp ? current?.email : "") ?? ""}
          notice={stepUpAction ? "stepup_action" : stepUp ? "stepup" : params.expired ? "expired" : params.signed_out ? "signed_out" : null}
        />
      </div>
      <div className={styles.authFoot}>
        <LangToggle dark />
        {stores.any && (
          <span>
            {stores.appStore && <a href={stores.appStore}>App Store</a>}
            {stores.appStore && stores.playStore && " · "}
            {stores.playStore && <a href={stores.playStore}>Google Play</a>}
          </span>
        )}
        <Link href="/">← {brand.name}</Link>
      </div>
    </main>
  );
}
