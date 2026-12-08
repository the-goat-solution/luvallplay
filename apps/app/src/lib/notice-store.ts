// The one place a notice waits to be shown (lib/notice.ts makes them, components/NoticeBanner.tsx
// shows them). Kept apart and tiny: the shell watches it on the first screen, and the banner's own
// code loads only when a notice arrives.
import type { NoticeType } from "@luvallplay/core/notices";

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

