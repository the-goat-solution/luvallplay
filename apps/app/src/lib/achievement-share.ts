// What the achievement sheet decides before it draws or posts anything
// (screens/player/AchievementSheet.tsx): is "Post to the club feed" offered,
// the file's name, the date, how far a locked badge is. Plain functions, so
// they are tested without a page.
import type { AchievementKey } from "@luvallplay/core/ranks";

export type AchievementProgress = { have: number; need: number };

/** The feed is offered only when Social is on for the member's club, they have joined it, and photos can be uploaded. */
export function canPostToFeed(o: { socialOn: boolean; space: { id: number } | null; photoMode: string | null; playerId: number | null }): boolean {
  return o.socialOn && !!o.space && !!o.photoMode && o.playerId !== null;
}

/** A plain file name for the picture ("Trận Đầu" → "tran-dau-achievement.jpg"). */
export function pictureFileName(name: string): string {
  const slug = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `${slug || "achievement"}-achievement.jpg`;
}

/** The earned day ("2026-11-02") as the person's locale writes it. */
export function earnedDate(day: string, locale: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** How far on a locked badge is, or null when it is earned or is not one that is counted up. */
export function progressOf(key: AchievementKey, earned: string | undefined, progress: Partial<Record<string, AchievementProgress>> | undefined): AchievementProgress | null {
  if (earned) return null;
  const p = progress?.[key];
  return p && p.need > 0 ? { have: Math.max(0, Math.min(p.have, p.need)), need: p.need } : null;
}
