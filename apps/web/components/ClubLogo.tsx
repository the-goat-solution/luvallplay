"use client";

import type { CSSProperties } from "react";
import { useClub } from "@/context/ClubContext";
import { clubLogoUrl } from "@/context/club-site";

/**
 * The club's logo, or its name as a wordmark when it has none
 * (context/club-site.ts). `wordmark={false}` shows nothing instead, where the
 * name is already written beside it.
 */
export function ClubLogo({ className, alt, onDark = false, wordmark = true, style }: { className?: string; alt?: string; onDark?: boolean; wordmark?: boolean; style?: CSSProperties }) {
  const { brand } = useClub();
  const src = clubLogoUrl(brand, onDark);
  if (src) return <img src={src} className={className} alt={alt ?? brand.shortName} style={style} />;
  if (!wordmark) return null;
  return (
    <span className={`club-wordmark${className ? ` ${className}` : ""}`} style={style}>
      {brand.shortName || brand.name}
    </span>
  );
}
