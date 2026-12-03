// Which menu pages one person sees (W7 7.2). Pure, so a test can pin it. The
// pages themselves are still guarded by packages/auth adminPathAllowed; this
// only decides what the menu shows, and never opens a page to anyone new.
import type { Access } from "@luvallplay/auth";

export type MenuPage = { href: string; module: string };

export const CLUB_MODERATION_PATH = "/admin/moderation";

/**
 * - The "Platform" group (module "platform") is for platform admins only.
 * - One Moderation entry per role: a platform admin with no club role of their
 *   own sees "Moderation (all clubs)"; everyone else with Moderation sees the club's queue.
 */
export function menuShows(access: Access | null | undefined, item: MenuPage): boolean {
  if (!access) return false;
  if (item.module === "platform") return access.platformAdmin;
  if (item.href === CLUB_MODERATION_PATH && access.platformAdmin && access.role === null) return false;
  return true;
}
