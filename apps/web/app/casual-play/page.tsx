import type { Metadata } from "next";
import { CasualPlay } from "@/components/casual-play/CasualPlay";
import { clubBrand } from "@/lib/club";
import { clubPageMeta } from "@/context/club-site";

// Standalone page for the venue screen and players' phones: not linked from
// the main site and kept out of search, like /mini-game.
export async function generateMetadata(): Promise<Metadata> {
  return { ...clubPageMeta(await clubBrand()).casualPlay, robots: { index: false, follow: false } };
}

export default function CasualPlayPage() {
  return <CasualPlay />;
}
