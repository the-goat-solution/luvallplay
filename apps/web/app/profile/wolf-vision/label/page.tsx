import { applyClubTerms, visionName } from "@/lib/club-terms";
import type { Metadata } from "next";
import { LabelTool } from "@/components/match-analyzer/LabelTool";
import { clubConfig } from "@/lib/club";
import { brandOf } from "@/lib/club-brand";
import { clubPageMeta } from "@/context/club-site";

// Wolf Vision labelling set: mark every hit (time and hitter) on a match video.
// The labels train and measure the AI-enhanced tracker. Kept out of search.
export async function generateMetadata(): Promise<Metadata> {
  const config = await clubConfig();
  applyClubTerms(config.terms);
  return { ...clubPageMeta(brandOf(config), visionName()).label, robots: { index: false, follow: false } };
}

export default function LabelPage() {
  return <LabelTool />;
}
