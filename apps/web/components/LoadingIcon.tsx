"use client";

import { useClub } from "@/context/ClubContext";
import { clubLogoUrl } from "@/context/club-site";

export function LoadingIcon({
  size = "md",
  className,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  // The club's light logo in the spinning ring; the ring alone when it has none.
  const logo = clubLogoUrl(useClub().brand, true);
  return (
    <span
      className={`loading-icon loading-icon-${size}${className ? ` ${className}` : ""}`}
      role="status"
      aria-label="Loading"
    >
      {logo && <img src={logo} alt="" />}
    </span>
  );
}
