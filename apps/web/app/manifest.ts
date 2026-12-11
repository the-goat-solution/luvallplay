import type { MetadataRoute } from "next";
import { clubConfig } from "@/lib/club";
import { clubMeta } from "@/lib/club-meta";

// Makes the profile installable ("Add to Home Screen"). Opens at the
// Me page; scope "/" keeps the club site and gallery inside the app too.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const c = await clubConfig();
  const m = clubMeta(c);
  return {
    name: c.name,
    short_name: c.slug === "three-wolves" ? "3 Wolves" : c.shortName || c.name,
    description: m.manifestDescription,
    id: "/profile",
    start_url: "/profile?source=homescreen",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#fcfbf2",
    theme_color: "#0e2c3f",
    lang: "en",
    categories: ["sports", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      // Old installs keep their old shortcut URLs; lib/redirects.ts sends those here.
      { name: "Me", url: "/profile", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "My stats", url: "/profile/player", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Leaderboard", url: "/profile/leaderboard", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
