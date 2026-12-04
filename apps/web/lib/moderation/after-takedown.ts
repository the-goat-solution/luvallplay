// What follows a moderator's take-down (lib/moderation/queue.ts `onTakenDown`), after the answer is sent: the person
// whose it was is told (takedown-notice.ts), and a club's cover's file leaves the public store (C3's rule: a cover that
// is no longer the cover has no file). Not from a preview's or a test's database, as tellLater (lib/social/app-social.ts).
// Never fails the action: a file that can't be deleted is no longer named anywhere (the theme and the row dropped it).
import { after } from "next/server";
import { sql } from "../database";
import { publicStorage } from "../storage";
import type { TakenDown } from "./queue.ts";
import { tellAboutTakedown } from "./takedown-notice.ts";

export function afterTakedown(what: TakenDown, actorId: number): void {
  if (!process.env.POSTGRES_URL) return;
  const work = async () => {
    await tellAboutTakedown(sql, what, actorId);
    if (what.coverUrl) await publicStorage().delete([what.coverUrl]).catch(() => console.error("[moderation] a taken-down cover's file could not be deleted"));
  };
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}
