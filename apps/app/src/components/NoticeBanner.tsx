// The app's own notification banner, for a notification that arrives while the
// app is open (the phone shows nothing then): a card that drops in under the
// top edge, with the picture of what happened, who did it, the club, a title
// and the first words of the message. A tap opens the screen it is about.
//
// One at a time (lib/notice.ts); a newer one replaces the one on screen. It
// closes itself after a few seconds, but never while a finger, a pointer or the
// keyboard is on it, and a swipe up (or the × button) closes it at once.
// Announced politely, once, to a screen reader.
import { useEffect, useRef, useSyncExternalStore, type PointerEvent } from "react";
import { Icon, type IconName } from "./Icon.tsx";
import { initialOf, noticeStore, styleOf, type Notice } from "../lib/notice.ts";
import type { useT } from "../hooks.tsx";

type T = ReturnType<typeof useT>;

/** How long a banner stays before it goes by itself. */
export const NOTICE_MS = 6000;
/** How far a swipe up must go to close it. */
const SWIPE = 28;

export function NoticeMark({ notice }: { notice: Pick<Notice, "type" | "kind" | "actor"> }) {
  const style = styleOf(notice);
  const initial = initialOf(notice.actor);
  return (
    <span className="notice-mark" data-tone={style.tone} aria-hidden="true">
      {initial ? (
        <>
          <span className="notice-initial">{initial}</span>
          <span className="notice-glyph"><Icon name={style.icon as IconName} size={13} /></span>
        </>
      ) : (
        <Icon name={style.icon as IconName} size={22} />
      )}
    </span>
  );
}

export function NoticeBanner({ go, t }: { go: (path: string) => void; t: T }) {
  const notice = useSyncExternalStore(noticeStore.subscribe, noticeStore.get, () => null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const start = useRef<number | null>(null);
  const id = notice?.id;

  // The countdown starts again for every new notice, and pauses while it is held.
  const arm = () => {
    clearTimeout(timer.current);
    if (id !== undefined) timer.current = setTimeout(() => noticeStore.dismiss(id), NOTICE_MS);
  };
  useEffect(() => {
    held.current = false;
    arm();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  // Gone with the screen it was shown over (signing out unmounts the shell).
  useEffect(() => () => noticeStore.dismiss(), []);

  if (!notice) return <div className="notice-area" aria-live="polite" />;

  const hold = () => {
    held.current = true;
    clearTimeout(timer.current);
  };
  const release = () => {
    held.current = false;
    arm();
  };
  const down = (e: PointerEvent) => {
    start.current = e.clientY;
    hold();
  };
  const move = (e: PointerEvent) => {
    if (start.current !== null && start.current - e.clientY > SWIPE) {
      start.current = null;
      noticeStore.dismiss(notice.id);
    }
  };
  const up = () => {
    start.current = null;
    release();
  };
  const open = () => {
    noticeStore.dismiss(notice.id);
    if (notice.path) go(notice.path);
  };

  const body = (
    <>
      <NoticeMark notice={notice} />
      <span className="notice-text">
        <span className="notice-meta">
          {notice.subtitle && <span className="notice-club">{notice.subtitle}</span>}
          <span className="notice-when">{t("notice_now")}</span>
        </span>
        <strong className="notice-title">{notice.title}</strong>
        {notice.body && <span className="notice-body">{notice.body}</span>}
      </span>
    </>
  );

  return (
    <div className="notice-area" aria-live="polite">
      <div
        className="notice-banner"
        key={notice.id}
        data-tone={styleOf(notice).tone}
        data-type={notice.type ?? undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerEnter={hold}
        onPointerLeave={() => start.current === null && release()}
        onFocus={hold}
        onBlur={release}
        onKeyDown={(e) => e.key === "Escape" && noticeStore.dismiss(notice.id)}
      >
        {notice.path ? (
          <button type="button" className="notice-open" onClick={open} aria-label={`${notice.title}. ${notice.body}`.trim()}>
            {body}
          </button>
        ) : (
          <div className="notice-open">{body}</div>
        )}
        <button type="button" className="notice-close" onClick={() => noticeStore.dismiss(notice.id)} aria-label={t("notice_dismiss")}>
          <Icon name="close" size={18} />
        </button>
      </div>
    </div>
  );
}
