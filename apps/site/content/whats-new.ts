// What's new on luvallplay.com. The ONE list behind the ticker, the strip under the hero and /whats-new
// (lib/whats-new.ts). A scheduled task refreshes it (docs/whats-new-task.md): edit entries here, nothing else.
// Rules: `new` = shipped and merged on main; `soon` = a planned item with a target date, in marketing-safe words.
// Every text has en, vi and zh. No chat or messaging, ever (owner decision, 5 Dec 2026).
import type { Entry } from "../lib/whats-new";

export const UPDATED = "2026-12-06";

export const WHATS_NEW: Entry[] = [];
