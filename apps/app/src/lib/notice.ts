// The app's own banner for a notification that arrives while the app is open
// (the phone shows nothing then): what it says, which icon and colour it
// has, and the one place it waits to be shown. The server decides the wording
// (apps/web/lib/notify-player.ts, pushContent); this file only reads it.
//
// A notice names what happened (`type`: a comment, kudos, a new follower…) and
// what the person switches in Settings (`kind`). Both come from
// packages/core/src/notices.ts, the one list; a type the app doesn't know yet
// (a newer server) still shows, with its kind's picture, or the bell's.
import { NOTICE_TYPES, isNoticeType, type NoticeTone, type NoticeType } from "@luvallplay/core/notices";
import { pathFromPush } from "./native/push.ts";

export type Notice = {
  id: number;
  title: string;
  body: string;
  /** The club's name (a second, smaller line). */
  subtitle: string | null;
  type: NoticeType | null;
  kind: string | null;
  /** The person behind it, by display name. */
  actor: string | null;
  /** Notices of one group replace each other. */
  group: string | null;
  /** The screen a tap opens: only a path inside the app. */
  path: string | null;
};

export type Incoming = { title?: string; body?: string; data?: Record<string, unknown> };

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

let counter = 0;

/** What the banner shows for a pushed notification; null when there is nothing to say. */
export function noticeFrom(incoming: Incoming): Notice | null {
  const data = incoming.data ?? {};
  const title = text(incoming.title, 160);
  const body = text(incoming.body, 400);
  if (!title && !body) return null;
  const type = isNoticeType(data.type) ? data.type : null;
  return {
    id: ++counter,
    title: title ?? body ?? "",
    body: title ? (body ?? "") : "",
    subtitle: text(data.subtitle, 80),
    type,
    kind: text(data.kind, 20),
    actor: text(data.actor, 60),
    group: text(data.group, 64),
    path: pathFromPush(data),
  };
}

const KIND_ICON: Record<string, { icon: string; tone: NoticeTone }> = Object.fromEntries(Object.values(NOTICE_TYPES).map((t) => [t.kind, t]));

/** Icon name (components/Icon.tsx) and tone for a notice. */
export function styleOf(notice: Pick<Notice, "type" | "kind">): { icon: string; tone: NoticeTone } {
  if (notice.type) return NOTICE_TYPES[notice.type];
  return (notice.kind && KIND_ICON[notice.kind]) || { icon: "bell", tone: "primary" };
}

/** The letter in the round mark: the person's initial, when it was a person. */
export function initialOf(name: string | null): string {
  const first = [...(name ?? "").trim()][0];
  return first ? first.toUpperCase() : "";
}

// ── The one waiting place ──────────────────────────────────────────────────
// One banner at a time: a newer notice replaces the one on screen.
let current: Notice | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const noticeStore = {
  get: (): Notice | null => current,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  show(notice: Notice | null): void {
    if (!notice) return;
    current = notice;
    emit();
  },
  /** Closes the banner (only if it is still that notice: a newer one stays). */
  dismiss(id?: number): void {
    if (!current || (id !== undefined && current.id !== id)) return;
    current = null;
    emit();
  },
};

/** For a pushed notification that arrived while the app is open. */
export function showIncoming(incoming: Incoming): void {
  noticeStore.show(noticeFrom(incoming));
}
