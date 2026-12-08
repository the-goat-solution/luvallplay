import Link from "next/link";
import type { CSSProperties } from "react";
import { clubBrand } from "@/lib/club";
import { loginTheme } from "@/lib/admin-theme";
import styles from "./profile.module.css";

/**
 * The club's look for the sign-in pages (W7 7.6): its colours as the page's
 * tokens, its logo (on a light chip, so any logo reads on the dark page) and
 * its name. Nothing here is a club's own: it all comes from the club's
 * settings (lib/admin-theme.ts loginTheme, lib/club.ts clubBrand).
 */
export async function authLook() {
  const [theme, brand] = await Promise.all([loginTheme(), clubBrand()]);
  return { theme, brand, style: theme.vars as CSSProperties };
}

export function AuthBrand({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return (
    <Link href="/" className={styles.authBrand}>
      {logoUrl && (
        <div className={styles.authLogoChip}>
          <img src={logoUrl} alt="" height={52} />
        </div>
      )}
      <span>{name}</span>
    </Link>
  );
}
