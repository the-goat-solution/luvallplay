import type { Metadata } from "next";
import { MiniGame } from "@/components/mini-game/MiniGame";
import { clubBrand } from "@/lib/club";
import { clubPageMeta } from "@/context/club-site";

// Standalone page: not linked from the main site and kept out of search.
export async function generateMetadata(): Promise<Metadata> {
  return { ...clubPageMeta(await clubBrand()).miniGame, robots: { index: false, follow: false } };
}

export default function MiniGamePage() {
  return <MiniGame />;
}
