// The inbox: conversations with the club's admins (the website's inbox
// sheet). On a phone the list and a conversation are one screen each, with
// a way back; when the screen is wide enough they sit side by side.
//   /inbox          the list
//   /inbox/new      writing a new message
//   /inbox/<id>     one conversation (reading it marks it read)
// With several clubs the list holds every club's conversations (each with
// its club's tag), a conversation is one club's (?club=<slug>), and a new
// message starts by choosing the club.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useRouter, useSearch } from "@tanstack/react-router";
import { pathFromPush } from "../lib/native/push.ts";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { apiForClub } from "../app.ts";
import { ClubScopeProvider, useClubConfigs, useClubs, useCurrentClub, useLang, useT, type Club, type ClubConfig, useWho } from "../hooks.tsx";
import { ClubTag, ScopeTag } from "../components/ClubTag.tsx";
import { latestThreads } from "../lib/home.ts";
import { deviceCountry, localeOf } from "../lib/format.ts";
import { useReply, useStartThread, useThread, useThreads, type Thread, type ThreadItem } from "./inbox/data.ts";
import { LoadError } from "../components/LoadError.tsx";
import { Bones } from "../components/Skeleton.tsx";
import { useSkeleton } from "../lib/skeleton-timing.ts";
import { Icon } from "../components/Icon.tsx";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { backIfCameFrom } from "../lib/back.ts";

const V2 = navV2Enabled();

/** The app's own conversation of notices (apps/web/lib/messages-db.ts NOTIFICATIONS_SUBJECT): kept apart from the conversations with the admins. */
const NOTICE_SUBJECTS = ["Notifications", "Thông báo"];
const isNotice = (th: { subject: string }) => NOTICE_SUBJECTS.includes(th.subject);
/** The conversations with the admins: with the new navigation, not the notices. */
const talk = <T extends { subject: string }>(threads: T[]): T[] => (V2 ? threads.filter((th) => !isNotice(th)) : threads);

type T = ReturnType<typeof useT>;

/** The time today, else the day: in the person's own time zone (it's when they read it), the club's way of writing. */
function when(iso: string, locale: string): string {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString(locale, today ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short" });
}

function useLocale(): string {
  const { config } = useCurrentClub();
  return localeOf(useLang(), config?.club.country ?? deviceCountry());
}

function sendError(t: T, err: unknown): string {
  return (err as { status?: number }).status === 429 ? t("msg_too_many") : t("msg_failed");
}

type Open = { id: number | null; club: string | null };

function ThreadLink({ th, club, config, open, t, locale }: { th: ThreadItem; club: Club | null; config: ClubConfig | null; open: Open; t: T; locale: string }) {
  const here = th.id === open.id && (!club || club.slug === open.club);
  return (
    <li className={th.unread ? "thread unread" : "thread"}>
      <Link to="/inbox/$id" params={{ id: String(th.id) }} search={club ? { club: club.slug } : {}} className="thread-link" aria-current={here ? "true" : undefined}>
        {club && <ClubTag club={club} config={config} quiet />}
        <span className="thread-top">
          <strong>
            {th.unread && <span className="unread-dot" aria-hidden="true" />}
            {th.subject}
          </strong>
          <span className="muted small">{when(th.lastMessageAt, locale)}</span>
        </span>
        <span className="muted small thread-preview">
          {th.lastSender === "player" ? `${t("msg_you")}: ` : ""}
          {th.preview}
        </span>
        {th.unread && <span className="visually-hidden">{t("msg_new_badge")}</span>}
      </Link>
    </li>
  );
}

/** Several clubs: every club's conversations, newest first. */
function AllThreads({ clubs, open }: { clubs: Club[]; open: Open }) {
  const t = useT(null);
  const locale = localeOf(useLang(), deviceCountry());
  const who = useWho();
  const configs = useClubConfigs(clubs);
  const lists = useQueries({
    queries: clubs.map((c) => ({
      queryKey: ["messages", c.slug, who],
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).messages.list({ club: c.slug }, { signal }),
      enabled: !!who,
      staleTime: 15_000,
    })),
  });
  if (lists.every((l) => !l.data)) {
    return lists.some((l) => l.isError) && lists.every((l) => l.data || l.isError) ? (
      <LoadError onRetry={() => lists.forEach((l) => void l.refetch())} />
    ) : (
      <Bones spec="r3" />
    );
  }
  const merged = latestThreads(clubs.map((c, i) => ({ club: i, threads: talk(lists[i].data?.threads ?? []) })));
  return (
    <>
      {lists.some((l) => l.isError) && <LoadError compact onRetry={() => lists.forEach((l) => l.isError && void l.refetch())} />}
      {merged.length === 0 ? (
        <p className="muted">{t("msg_empty")}</p>
      ) : (
        <ul className="threads">
          {merged.map(({ club: i, item }) => (
            <ThreadLink key={`${clubs[i].slug}:${item.id}`} th={item} club={clubs[i]} config={configs[i]} open={open} t={t} locale={locale} />
          ))}
        </ul>
      )}
    </>
  );
}

function ThreadList({ openId }: { openId: number | null }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const locale = useLocale();
  const threads = useThreads();
  const phase = useSkeleton(!threads.data && !threads.isError);
  if (!threads.data || phase === 1) {
    return threads.isError && !threads.data ? (
      <div className="stack">
        <LoadError onRetry={() => void threads.refetch()} />
      </div>
    ) : (
      <Bones spec="r3" />
    );
  }
  const own = talk(threads.data.threads);
  if (own.length === 0) return <p className="muted">{t("msg_empty")}</p>;
  return (
    <ul className="threads">
      {own.map((th) => (
        <ThreadLink key={th.id} th={th} club={null} config={null} open={{ id: openId, club: null }} t={t} locale={locale} />
      ))}
    </ul>
  );
}

function Messages({ thread }: { thread: Thread }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const locale = useLocale();
  const end = useRef<HTMLLIElement>(null);
  const count = thread.messages.length;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  return (
    <ol className="messages">
      {thread.messages.map((m, i) => (
        <li key={m.id} className={`message message-${m.sender}`} ref={i === count - 1 ? end : undefined}>
          <span className="message-who small">
            {m.sender === "player" ? t("msg_you") : config?.club.name}
            {" · "}
            <time dateTime={m.createdAt}>{when(m.createdAt, locale)}</time>
          </span>
          <p className="message-body">{m.body}</p>
        </li>
      ))}
    </ol>
  );
}

function ThreadView({ id }: { id: number }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const thread = useThread(id);
  const reply = useReply(id);
  const [draft, setDraft] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, [id, thread.data?.id]);

  if (!thread.data) {
    if ((thread.error as { status?: number } | null)?.status === 404) return <p role="alert">{t("msg_not_found")}</p>;
    return thread.isError ? <LoadError compact onRetry={() => void thread.refetch()} /> : <Bones spec="H B96.sk-bubble B98 B44.sk-btn" />;
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    reply.mutate(body, { onSuccess: () => setDraft("") });
  };
  return (
    <div className="stack">
      <ScopeTag />
      <h2 ref={title} tabIndex={-1} className="title focus-target">{thread.data.subject}</h2>
      {thread.data.status === "closed" && <p className="notice">{t("msg_closed")}</p>}
      <Messages thread={thread.data} />
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span className="visually-hidden">{t("msg_body")}</span>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t("msg_placeholder")} maxLength={4000} rows={3} required />
        </label>
        {reply.isError && <p className="notice notice-error" role="alert">{sendError(t, reply.error)}</p>}
        <div>
          <button type="submit" className="button button-primary" disabled={reply.isPending || !draft.trim()}>
            {reply.isPending ? t("msg_sending") : t("msg_send")}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Several clubs: a new message starts with the club it goes to. */
function PickClub({ clubs }: { clubs: Club[] }) {
  const t = useT(null);
  const configs = useClubConfigs(clubs);
  return (
    <div className="stack">
      <h2>{t("msg_new")}</h2>
      <p className="muted">{t("msg_pick_club")}</p>
      <ul className="rows pick-club">
        {clubs.map((c, i) => (
          <li key={c.slug}>
            <Link to="/inbox/new" search={{ club: c.slug }} className="pick-club-link">
              <ClubTag club={c} config={configs[i]} />
              <Icon name="chevronRight" size={20} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Compose({ club }: { club: Club | null }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const navigate = useNavigate();
  const start = useStartThread();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !body.trim()) return;
    start.mutate({ subject: subject.trim(), body: body.trim() }, { onSuccess: (r) => void navigate({ to: "/inbox/$id", params: { id: String(r.id) }, search: club ? { club: club.slug } : {}, replace: true }) });
  };
  return (
    <form className="stack" onSubmit={submit}>
      <h2>{t("msg_new")}</h2>
      {club && (
        <p className="compose-to">
          <span className="muted small">{t("msg_which_club")}</span> <ClubTag club={club} config={config} />
        </p>
      )}
      <label className="field">
        <span>{t("msg_subject")}</span>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} required autoComplete="off" />
      </label>
      <label className="field">
        <span>{t("msg_body")}</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("msg_placeholder")} maxLength={4000} rows={5} required />
      </label>
      {start.isError && <p className="notice notice-error" role="alert">{sendError(t, start.error)}</p>}
      <div>
        <button type="submit" className="button button-primary" disabled={start.isPending || !subject.trim() || !body.trim()}>
          {start.isPending ? t("msg_sending") : t("msg_send")}
        </button>
      </div>
    </form>
  );
}


type Tab = "notices" | "messages";
/** How many notices show at first, and how many more each "Show earlier" adds: a long feed never becomes a long page. */
const FIRST = 10;
const MORE = 20;

/** "Today", "Yesterday", else the day: the heading over a day's notices. */
function dayHead(iso: string, locale: string, t: T): string {
  const d = new Date(iso);
  const day = (x: Date) => x.toDateString();
  const now = new Date();
  if (day(d) === day(now)) return t("ann_today");
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return t("ann_yesterday");
  return d.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
}

/** One club's notices (the app's own conversation), newest first, a few at a time. Opening it marks them read. */
function NoticeFeed({ id }: { id: number }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const locale = useLocale();
  const thread = useThread(id);
  const router = useRouter();
  const [shown, setShown] = useState(FIRST);
  if (!thread.data) return thread.isError ? <LoadError compact onRetry={() => void thread.refetch()} /> : <Bones spec="r3" />;
  const all = [...thread.data.messages].reverse();
  const items = all.slice(0, shown);
  let last = "";
  return (
    <div className="stack">
      <ul className="rows notice-feed">
        {items.map((m) => {
          const head = dayHead(m.createdAt, locale, t);
          const lines = m.body.split("\n");
          // A last line that is a path inside the app is where the notice leads (apps/web/lib/notify-player.ts inAppText).
          const path = lines.length > 1 ? pathFromPush({ path: lines[lines.length - 1] }) : null;
          if (path) lines.pop();
          const [title, ...rest] = lines;
          const body = rest.join(" ").trim();
          const heading = head !== last;
          last = head;
          return (
            <li key={m.id} className="notice-day-item">
              {heading && <p className="day-head muted small">{head}</p>}
              <div className="row">
                {path ? (
                  <button type="button" className="row-link" onClick={() => router.history.push(path)}>
                    <span className="row-text">
                      <strong>{title}</strong>
                      {body && <span className="muted small">{body}</span>}
                    </span>
                    <Icon name="chevronRight" size={18} />
                  </button>
                ) : (
                  <span className="row-text">
                    <strong>{title}</strong>
                    {body && <span className="muted small">{body}</span>}
                  </span>
                )}
                <time className="muted small" dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })}</time>
              </div>
            </li>
          );
        })}
      </ul>
      {all.length > shown && (
        <div>
          <button type="button" className="button button-quiet" onClick={() => setShown(shown + MORE)}>
            {t("ann_earlier", { n: Math.min(MORE, all.length - shown) })}
          </button>
        </div>
      )}
    </div>
  );
}

/** The notices of every club the person is in: one feed with one club, a titled feed for each with several. */
function Notices({ clubs, ids }: { clubs: Club[]; ids: (number | null)[] }) {
  const t = useT(null);
  const configs = useClubConfigs(clubs);
  const feeds = clubs.flatMap((c, i) => (ids[i] === null ? [] : [{ club: c, config: configs[i], id: ids[i] as number }]));
  if (feeds.length === 0) return <p className="muted">{t("ann_empty")}</p>;
  return (
    <div className="stack">
      {feeds.map(({ club, config, id }) => (
        <ClubScopeProvider key={club.slug} club={club}>
          {clubs.length > 1 && <ClubTag club={club} config={config} />}
          <NoticeFeed id={id} />
        </ClubScopeProvider>
      ))}
    </div>
  );
}

/** Each club's conversations, as the lists load: the notices' conversation and whether either kind has something unread. */
function useKinds(clubs: Club[]) {
  const who = useWho();
  const queryClient = useQueryClient();
  const [marking, setMarking] = useState(false);
  const lists = useQueries({
    queries: clubs.map((c) => ({
      queryKey: ["messages", c.slug, who],
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).messages.list({ club: c.slug }, { signal }),
      enabled: !!who,
      staleTime: 15_000,
    })),
  });
  // There is no "mark read" call: reading a conversation marks it read, so this reads each unread one.
  const markAll = async () => {
    setMarking(true);
    try {
      await Promise.allSettled(
        clubs.flatMap((c, i) => (lists[i].data?.threads ?? []).filter((th) => th.unread).map((th) => apiForClub(c.apiBase).messages.thread({ club: c.slug, id: th.id }))),
      );
    } finally {
      await Promise.all(clubs.flatMap((c) => [queryClient.invalidateQueries({ queryKey: ["messages", c.slug, who], exact: true }), queryClient.invalidateQueries({ queryKey: ["me", c.slug, who] })]));
      setMarking(false);
    }
  };
  const loaded = lists.length > 0 && lists.every((l) => l.data || l.isError);
  const noticeIds = lists.map((l) => l.data?.threads.find(isNotice)?.id ?? null);
  const unreadNotices = lists.some((l) => l.data?.threads.some((th) => isNotice(th) && th.unread));
  const unreadTalk = lists.some((l) => l.data?.threads.some((th) => !isNotice(th) && th.unread));
  return { loaded, noticeIds, unreadNotices, unreadTalk, markAll, marking };
}

/** The two halves of the announcements page: the app's notices, and the messages with the club's admins. */
function Tabs({ tab, set, t, unread }: { tab: Tab; set: (tab: Tab) => void; t: T; unread: Record<Tab, boolean> }) {
  return (
    <nav className="segmented" aria-label={t("ann_title")}>
      {(["notices", "messages"] as const).map((k) => (
        <button key={k} type="button" aria-pressed={tab === k} onClick={() => set(k)}>
          {k === "notices" ? t("top_notifications") : t("msg_title")}
          {unread[k] && tab !== k && (
            <>
              <span className="unread-dot" aria-hidden="true" />
              <span className="visually-hidden">{t("msg_new_badge")}</span>
            </>
          )}
        </button>
      ))}
    </nav>
  );
}

function InboxClassic() {
  const clubs = useClubs().data?.clubs ?? null;
  const multi = !!clubs && clubs.length > 1;
  const { config: clubConfig, current } = useCurrentClub();
  const t = useT(multi ? null : clubConfig);
  const search = useSearch({ strict: false }) as { club?: string };
  // Whose conversation this is: the address says, else the club in view.
  const club = multi ? (clubs.find((c) => c.slug === search.club) ?? null) : current;
  const { pathname } = useLocation();
  const params = useParams({ strict: false }) as { id?: string };
  const composing = /\/inbox\/new\/?$/.test(pathname);
  const id = !composing && params.id && /^\d{1,10}$/.test(params.id) ? Number(params.id) : null;
  const detail = composing || id !== null || (!!params.id && !composing);
  return (
    <section className="screen stack" data-screen="msg_title" data-open={detail ? "detail" : "list"}>
      <h1 className="page-title">{t("msg_title")}</h1>
      <div className="inbox">
        <div className="inbox-list card stack">
          <p className="muted small">{t("msg_sub")}</p>
          <div>
            <Link to="/inbox/new" className="button button-primary" aria-current={composing ? "page" : undefined}>
              {t("msg_new")}
            </Link>
          </div>
          {multi ? <AllThreads clubs={clubs} open={{ id, club: club?.slug ?? null }} /> : <ThreadList openId={id} />}
        </div>
        <div className="inbox-detail card stack">
          {composing ? (
            multi && !club ? (
              <PickClub clubs={clubs} />
            ) : (
              <Scoped club={multi ? club : null}>
                <Compose club={multi ? club : null} />
              </Scoped>
            )
          ) : id !== null ? (
            <Scoped club={multi ? (club ?? current) : null}>
              <ThreadView key={`${club?.slug ?? ""}:${id}`} id={id} />
            </Scoped>
          ) : params.id ? (
            <p role="alert">{t("msg_not_found")}</p>
          ) : (
            <p className="muted">{t("msg_pick")}</p>
          )}
        </div>
      </div>
    </section>
  );
}

function Scoped({ club, children }: { club: Club | null; children: React.ReactNode }) {
  return club ? <ClubScopeProvider club={club}>{children}</ClubScopeProvider> : <>{children}</>;
}

/** The announcements page (the new navigation): the app's notices and the messages with the admins, one at a time under two tabs. */
function InboxV2() {
  const clubs = useClubs().data?.clubs ?? null;
  const multi = !!clubs && clubs.length > 1;
  const { config: clubConfig, current } = useCurrentClub();
  const t = useT(multi ? null : clubConfig);
  const search = useSearch({ strict: false }) as { club?: string };
  const club = multi ? (clubs.find((c) => c.slug === search.club) ?? null) : current;
  const { pathname } = useLocation();
  const params = useParams({ strict: false }) as { id?: string };
  const navigate = useNavigate();
  const router = useRouter();
  const composing = /\/inbox\/new\/?$/.test(pathname);
  const id = !composing && params.id && /^\d{1,10}$/.test(params.id) ? Number(params.id) : null;
  const detail = composing || !!params.id;
  const list = clubs ?? (current ? [current] : []);
  const kinds = useKinds(list);
  // A link to the notices' own conversation (an old notification) lands on the notices.
  const noticeLink = id !== null && list.some((c, i) => kinds.noticeIds[i] === id && (!multi || c.slug === search.club));
  // Opens on what is waiting: the notices, unless only a message is unread. Then it stays where the person put it.
  const [auto, setAuto] = useState<Tab | null>(null);
  const [picked, setPicked] = useState<Tab | null>(null);
  useEffect(() => {
    if (auto === null && kinds.loaded) setAuto(!kinds.unreadNotices && kinds.unreadTalk ? "messages" : "notices");
  }, [auto, kinds.loaded, kinds.unreadNotices, kinds.unreadTalk]);
  const tab: Tab | null = noticeLink ? "notices" : detail ? "messages" : (picked ?? auto);
  const choose = (next: Tab) => {
    setPicked(next);
    // Out of a conversation to the other half: back to the list when that is where it was opened from, else in its place.
    if (detail && !backIfCameFrom(router, "/inbox")) void navigate({ to: "/inbox", search: {}, replace: true });
  };
  return (
    <section className="screen stack" data-screen="ann_title" data-open={detail ? "detail" : "list"}>
      <h1 className="page-title">{t("ann_title")}</h1>
      <div className="ann-bar">
        <Tabs tab={tab ?? "notices"} set={choose} t={t} unread={{ notices: kinds.unreadNotices, messages: kinds.unreadTalk }} />
        {(kinds.unreadNotices || kinds.unreadTalk) && (
          <button type="button" className="button button-quiet button-small" disabled={kinds.marking} onClick={() => void kinds.markAll()}>
            <Icon name="check" size={18} />
            {t("ann_mark_all")}
          </button>
        )}
      </div>
      {tab === null ? (
        <Bones spec="r3" />
      ) : tab === "notices" ? (
        <div className="card stack">
          <Notices clubs={list} ids={kinds.noticeIds} />
        </div>
      ) : (
        <div className="inbox">
          <div className="inbox-list card stack">
            <p className="muted small">{t("msg_sub")}</p>
            <div>
              <Link to="/inbox/new" className="button button-primary" aria-current={composing ? "page" : undefined}>
                {t("msg_new")}
              </Link>
            </div>
            {multi ? <AllThreads clubs={clubs} open={{ id, club: club?.slug ?? null }} /> : <ThreadList openId={id} />}
          </div>
          <div className="inbox-detail card stack">
            {composing ? (
              multi && !club ? (
                <PickClub clubs={clubs} />
              ) : (
                <Scoped club={multi ? club : null}>
                  <Compose club={multi ? club : null} />
                </Scoped>
              )
            ) : id !== null ? (
              <Scoped club={multi ? (club ?? current) : null}>
                <ThreadView key={`${club?.slug ?? ""}:${id}`} id={id} />
              </Scoped>
            ) : params.id ? (
              <p role="alert">{t("msg_not_found")}</p>
            ) : (
              <p className="muted">{t("msg_pick")}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default function InboxScreen() {
  return V2 ? <InboxV2 /> : <InboxClassic />;
}
