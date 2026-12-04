import type { BadgeTone } from "@/components/admin/kit";
import type { EventSummary } from "@/lib/rotation/store";

/** The badge colour of a night's status. (Not exported from a page file: Next allows only a page's own exports there.) */
export const STATUS_TONE: Record<EventSummary["status"], BadgeTone> = { draft: "default", live: "good", finished: "owner", cancelled: "warn" };
