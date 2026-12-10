"use client";

import { CLUB_TIME_ZONE } from "@/lib/constants";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { useClub } from "@/context/ClubContext";
import { ClubLogo } from "@/components/ClubLogo";
import { ModalShell } from "@/components/modals/ModalShell";
import type { Lang } from "@/lib/i18n";
import {
  MAX_COURTS,
  MAX_COURT_NUMBER,
  MAX_GUEST_NAME,
  MIN_COURTS,
  courtLabel,
  isConcluded,
  onCourtIds,
  queueOrder,
  rotationStyle,
  splitTime,
  summarise,
  tierPhase,
  type Action,
  type CasualPlayResponse,
  type CasualPlayState,
  type Game,
  type Player,
  type RotationStyle,
  type Tier,
  type TierMode,
} from "@/lib/casual-play";

const VIEWER_POLL_MS = 5_000;
const ORGANISER_POLL_MS = 8_000;
const PASSWORD_KEY = "cp-organiser-password";
// Set by "Exit": show the player view even to a logged-in admin, who the
// server would otherwise always treat as an organiser.
const VIEWER_KEY = "cp-view-as-player";

const COPY = {
  en: {
    eyebrow: "Casual Play",
    title: "Court Board",
    organiser: "Organiser",
    organiserOn: "Organiser mode",
    exitOrganiser: "Exit",
    tabSetup: "Players & Tiers",
    tabCourts: "Courts",
    playDay: "Play day",
    courtsInUse: "Courts in use",
    courtsSynced: "Same as the play day roster: changing it here changes it there too.",
    courtNumbers: "Court numbers at the venue",
    courtNumberLabel: (n: number) => `Board court ${n}`,
    courtNumberPlaceholder: (n: number) => `${n}`,
    rotation: "Tier rotation",
    rotationStyle: "Rotation style",
    styleRounds: "Rounds",
    styleContinuous: "Continuous",
    styleRoundsNote:
      "Every court waits for the last game, then everyone is drawn again onto new courts with new partners. Best when only a few people are waiting.",
    styleContinuousNote:
      "A court that finishes takes the next game straight away, from whoever has waited longest. Best on busy nights with plenty of people waiting.",
    modeAuto: "Auto",
    modeMixed: "Mixed tiers",
    modeSplit: "Within tiers",
    phaseMixedUntil: (t: string) => `Mixed tier 1 + tier 2 teams until ${t}, then games within each tier.`,
    phaseMixedPending: "Mixed tier 1 + tier 2 teams for the first hour after the courts start, then games within each tier until the play day is concluded.",
    phaseSplitSince: (t: string) =>
      `Games within each tier since ${t}: four tier 1 or four tier 2 players. If a tier is short of players, teams are mixed so no court sits empty. Games keep going until you conclude the play day.`,
    phaseMixedForced: "Mixed tier 1 + tier 2 teams (set by an organiser).",
    phaseSplitForced: "Games within each tier (set by an organiser).",
    phaseMixedShort: "Mixed tiers",
    phaseSplitShort: "Within tiers",
    tier1: "Tier 1",
    tier2: "Tier 2",
    out: "Not playing",
    outHint: "Not here today, or sitting out. Drag them into a tier when they arrive.",
    dragHint: "Drag players between the boxes. On a phone, press and hold a name, or tap a name and then tap “Move here”.",
    moveHere: "Move here",
    emptyZone: "Drop players here",
    addGuest: "Add a walk-in",
    guestName: "Name",
    add: "Add",
    guest: "Guest",
    remove: "Remove",
    rename: "Rename",
    renamePrompt: "Name shown on the board",
    balanced: (n: number) => `${n} vs ${n}: perfectly balanced.`,
    unbalanced: (t1: number, t2: number) =>
      `Tier 1 has ${t1}, tier 2 has ${t2}. Everyone still gets games; the bigger tier just waits a little longer between them.`,
    start: "Start courts",
    needPlayers: "Put at least 4 players into the tiers to start.",
    started: "Courts are live. Changes here apply to the next games.",
    court: "Court",
    upNext: "Up next",
    getReady: "Get ready: you're on the next free court",
    waiting: "Waiting",
    resting: "On a break",
    finish: "Finish · next game on",
    finishLast: "Finish game",
    confirmFinish: "Tap again to finish",
    nextOn: "Next on",
    callOff: "Call off",
    callOffConfirm: "Tap again to call off",
    shuffle: "Shuffle up next",
    shuffleRound: "Shuffle next round",
    round: (n: number) => `Round ${n}`,
    roundProgress: (done: number, total: number) => `${done} of ${total} courts finished`,
    roundDone: "Finished · waiting for the other courts",
    nextRound: "Next round",
    nextRoundReady: "Next round starts as soon as every court has finished.",
    sittingOut: "Sitting out",
    finishRound: "Finish · next round",
    startNextRound: "Start next round now",
    startNextRoundConfirm: "Tap again · games still on count as played",
    fullscreen: "Full screen",
    exitFullscreen: "Exit full screen",
    conclude: "Conclude play day",
    concludeTitle: "Conclude the play day?",
    concludeBody:
      "Games on court now count as finished and no new games start. Everyone sees tonight's summary. You can reopen the courts if you need to.",
    concludedTitle: "That's a wrap!",
    concludedSub: "Play day concluded. Thanks for playing, see you next week.",
    statGames: "Games played",
    statTime: "On court",
    statPlayers: "Players",
    colPlayer: "Player",
    colGames: "Games",
    colPartners: "Partners",
    reopen: "Reopen courts",
    duration: (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`),
    endSession: "Start over",
    endTitle: "Start over?",
    endBody: "All courts are cleared and everyone's game count goes back to zero. Tiers are kept.",
    endConfirm: "Start over",
    emptyCourt: "Waiting for players",
    notStarted: "Courts appear here as soon as the organiser starts the session.",
    playersToday: "Players today",
    gamesShort: (n: number) => `${n} ${n === 1 ? "game" : "games"}`,
    minutes: (n: number) => `${n} min`,
    takeBreak: "Break",
    backIn: "Back in",
    unlockTitle: "Organiser access",
    unlockBody: "Enter the organiser password to set up tiers and run the courts. Admins who are logged in don't need it.",
    password: "Password",
    wrongPassword: "Incorrect password.",
    unlock: "Unlock",
    cancel: "Cancel",
    loadError: "Couldn't load the court board. Check your connection and try again.",
    retry: "Try again",
    noPlayDay: "No play day is scheduled yet.",
    errGeneric: "Something went wrong. Please try again.",
    live: "Live",
    howTitle: "How the rotation works",
    how: [
      "For the first hour after the first games go on court (two thirds of a 1.5 hour play day), every team is one tier 1 player with one tier 2 player.",
      "After that, games are played within each tier: four tier 1 players or four tier 2 players, partners still mixed up. If a tier is short of players, teams are mixed so no court sits empty.",
      "Games keep going until the organiser concludes the play day, so extra court time is used too.",
      "Games are played in rounds: once every court has finished, everyone is drawn again across all the courts with new partners and opponents. A court that finishes early waits for the others; the organiser can start the next round early.",
      "Whoever has played the fewest games goes on first; between equals, whoever has gone longest without a game. Sitting out is shared around evenly.",
      "Partners and opponents are mixed up, so you rarely play with the same person twice.",
      "On busy nights the organiser can switch to continuous rotation: a court that finishes takes the next game straight away.",
    ],
    vs: "vs",
    onCourt: (n: string) => `on court ${n}`,
  },
  vi: {
    eyebrow: "Chơi Tự Do",
    title: "Bảng Sân",
    organiser: "Ban tổ chức",
    organiserOn: "Chế độ BTC",
    exitOrganiser: "Thoát",
    tabSetup: "Người chơi & Nhóm",
    tabCourts: "Sân",
    playDay: "Ngày chơi",
    courtsInUse: "Số sân",
    courtsSynced: "Giống danh sách ngày chơi: đổi ở đây thì bên đó cũng đổi theo.",
    courtNumbers: "Số sân tại nhà thi đấu",
    courtNumberLabel: (n: number) => `Sân ${n} trên bảng`,
    courtNumberPlaceholder: (n: number) => `${n}`,
    rotation: "Xoay vòng theo nhóm",
    rotationStyle: "Cách xoay sân",
    styleRounds: "Theo lượt",
    styleContinuous: "Liên tục",
    styleRoundsNote:
      "Sân nào xong cũng chờ trận cuối cùng, rồi mọi người được xếp lại vào sân mới với đồng đội mới. Hợp khi chỉ có ít người chờ.",
    styleContinuousNote:
      "Sân nào xong là trận tiếp theo vào ngay, lấy từ những người chờ lâu nhất. Hợp với tối đông người chờ.",
    modeAuto: "Tự động",
    modeMixed: "Trộn nhóm",
    modeSplit: "Trong nhóm",
    phaseMixedUntil: (t: string) => `Đội gồm nhóm 1 + nhóm 2 đến ${t}, sau đó chơi trong từng nhóm.`,
    phaseMixedPending: "Đội gồm nhóm 1 + nhóm 2 trong 1 giờ đầu sau khi bắt đầu, sau đó chơi trong từng nhóm cho đến khi kết thúc ngày chơi.",
    phaseSplitSince: (t: string) =>
      `Chơi trong từng nhóm từ ${t}: bốn người nhóm 1 hoặc bốn người nhóm 2. Nếu một nhóm thiếu người, đội sẽ được trộn để không sân nào bị trống. Các trận tiếp tục cho đến khi bạn kết thúc ngày chơi.`,
    phaseMixedForced: "Đội gồm nhóm 1 + nhóm 2 (BTC chọn).",
    phaseSplitForced: "Chơi trong từng nhóm (BTC chọn).",
    phaseMixedShort: "Trộn nhóm",
    phaseSplitShort: "Trong nhóm",
    tier1: "Nhóm 1",
    tier2: "Nhóm 2",
    out: "Không chơi",
    outHint: "Chưa đến hoặc nghỉ hôm nay. Kéo vào một nhóm khi họ đến.",
    dragHint: "Kéo người chơi giữa các ô. Trên điện thoại, nhấn giữ tên, hoặc chạm tên rồi chạm “Chuyển vào đây”.",
    moveHere: "Chuyển vào đây",
    emptyZone: "Thả người chơi vào đây",
    addGuest: "Thêm khách",
    guestName: "Tên",
    add: "Thêm",
    guest: "Khách",
    remove: "Xoá",
    rename: "Đổi tên",
    renamePrompt: "Tên hiển thị trên bảng",
    balanced: (n: number) => `${n} vs ${n}: cân bằng hoàn hảo.`,
    unbalanced: (t1: number, t2: number) =>
      `Nhóm 1 có ${t1}, nhóm 2 có ${t2}. Mọi người vẫn được chơi; nhóm đông hơn sẽ chờ lâu hơn một chút.`,
    start: "Bắt đầu",
    needPlayers: "Cần ít nhất 4 người trong các nhóm để bắt đầu.",
    started: "Các sân đang chạy. Thay đổi ở đây áp dụng cho các trận tiếp theo.",
    court: "Sân",
    upNext: "Trận tiếp theo",
    getReady: "Chuẩn bị: bạn vào sân trống tiếp theo",
    waiting: "Đang chờ",
    resting: "Đang nghỉ",
    finish: "Xong trận · vào trận tiếp",
    finishLast: "Xong trận",
    confirmFinish: "Chạm lần nữa để kết thúc",
    nextOn: "Trận tiếp",
    callOff: "Huỷ trận",
    callOffConfirm: "Chạm lần nữa để huỷ",
    shuffle: "Đổi trận tiếp theo",
    shuffleRound: "Xếp lại lượt tiếp theo",
    round: (n: number) => `Lượt ${n}`,
    roundProgress: (done: number, total: number) => `${done}/${total} sân đã xong`,
    roundDone: "Đã xong · chờ các sân khác",
    nextRound: "Lượt tiếp theo",
    nextRoundReady: "Lượt mới bắt đầu ngay khi tất cả các sân đã xong.",
    sittingOut: "Ngồi ngoài",
    finishRound: "Xong trận · lượt mới",
    startNextRound: "Bắt đầu lượt mới ngay",
    startNextRoundConfirm: "Chạm lần nữa · trận đang đánh tính là xong",
    fullscreen: "Toàn màn hình",
    exitFullscreen: "Thoát toàn màn hình",
    conclude: "Kết thúc ngày chơi",
    concludeTitle: "Kết thúc ngày chơi?",
    concludeBody:
      "Các trận đang đánh được tính là đã xong và không có trận mới. Mọi người sẽ thấy tổng kết tối nay. Bạn có thể mở lại sân nếu cần.",
    concludedTitle: "Hết giờ rồi!",
    concludedSub: "Ngày chơi đã kết thúc. Cảm ơn mọi người, hẹn tuần sau.",
    statGames: "Số trận",
    statTime: "Thời gian",
    statPlayers: "Người chơi",
    colPlayer: "Người chơi",
    colGames: "Trận",
    colPartners: "Đồng đội",
    reopen: "Mở lại sân",
    duration: (min: number) => (min >= 60 ? `${Math.floor(min / 60)}g ${min % 60}p` : `${min}p`),
    endSession: "Làm lại từ đầu",
    endTitle: "Làm lại từ đầu?",
    endBody: "Tất cả sân được xoá và số trận của mọi người về 0. Nhóm vẫn được giữ.",
    endConfirm: "Làm lại",
    emptyCourt: "Đang chờ người chơi",
    notStarted: "Các sân sẽ hiện ở đây ngay khi BTC bắt đầu buổi chơi.",
    playersToday: "Người chơi hôm nay",
    gamesShort: (n: number) => `${n} trận`,
    minutes: (n: number) => `${n} phút`,
    takeBreak: "Nghỉ",
    backIn: "Vào lại",
    unlockTitle: "Quyền ban tổ chức",
    unlockBody: "Nhập mật khẩu BTC để xếp nhóm và điều hành sân. Admin đã đăng nhập thì không cần.",
    password: "Mật khẩu",
    wrongPassword: "Sai mật khẩu.",
    unlock: "Mở khoá",
    cancel: "Huỷ",
    loadError: "Không tải được bảng sân. Kiểm tra kết nối và thử lại.",
    retry: "Thử lại",
    noPlayDay: "Chưa có ngày chơi nào.",
    errGeneric: "Đã xảy ra lỗi. Vui lòng thử lại.",
    live: "Trực tiếp",
    howTitle: "Cách xoay vòng",
    how: [
      "Trong 1 giờ đầu kể từ khi các trận đầu tiên vào sân (hai phần ba của ngày chơi 1,5 giờ), mỗi đội gồm một người nhóm 1 và một người nhóm 2.",
      "Sau đó, chơi trong từng nhóm: bốn người nhóm 1 hoặc bốn người nhóm 2, đồng đội vẫn được xáo trộn. Nếu một nhóm thiếu người, đội sẽ được trộn để không sân nào bị trống.",
      "Các trận tiếp tục cho đến khi BTC kết thúc ngày chơi, nên thời gian sân thêm cũng được dùng.",
      "Chơi theo lượt: khi tất cả các sân đã xong, mọi người được xếp lại trên tất cả các sân với đồng đội và đối thủ mới. Sân xong sớm sẽ chờ các sân khác; BTC có thể bắt đầu lượt mới sớm hơn.",
      "Ai chơi ít trận nhất được vào trước; bằng nhau thì ai lâu chưa được chơi hơn vào trước. Lượt ngồi ngoài được chia đều.",
      "Đồng đội và đối thủ được xáo trộn để hiếm khi chơi cùng một người hai lần.",
      "Vào tối đông người, BTC có thể chuyển sang xoay liên tục: sân nào xong là trận tiếp theo vào ngay.",
    ],
    vs: "vs",
    onCourt: (n: string) => `đang ở sân ${n}`,
  },
} satisfies Record<Lang, Record<string, unknown>>;

type Copy = (typeof COPY)[Lang];
type Zone = "1" | "2" | "out";

const zoneTier = (z: Zone): Tier | null => (z === "1" ? 1 : z === "2" ? 2 : null);
const playerZone = (p: Player): Zone => (p.tier === 1 ? "1" : p.tier === 2 ? "2" : "out");

function readPassword(): string | null {
  try {
    return sessionStorage.getItem(PASSWORD_KEY);
  } catch {
    return null;
  }
}

function readViewer(): boolean {
  try {
    return sessionStorage.getItem(VIEWER_KEY) === "1";
  } catch {
    return false;
  }
}

function writeViewer(on: boolean) {
  try {
    if (on) sessionStorage.setItem(VIEWER_KEY, "1");
    else sessionStorage.removeItem(VIEWER_KEY);
  } catch {
    // Private mode: the choice just won't survive a reload.
  }
}

function writePassword(value: string | null) {
  try {
    if (value) sessionStorage.setItem(PASSWORD_KEY, value);
    else sessionStorage.removeItem(PASSWORD_KEY);
  } catch {
    // Private mode: organiser mode just won't survive a reload.
  }
}

const noSubscribe = () => () => {};
/** False for the server render and hydration, true on the client after that. */
function useHydrated(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

function formatPlayDay(date: string, lang: Lang) {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-NZ", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(y, m - 1, d));
}

export function CasualPlay() {
  const { lang, setLang } = useLanguage();
  const { brand } = useClub();
  const c = COPY[lang];
  const [data, setData] = useState<CasualPlayResponse | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "error" | "none" | "ok">("loading");
  const [date, setDate] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [tab, setTab] = useState<"setup" | "courts" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [concludeOpen, setConcludeOpen] = useState(false);
  const [clockSkew, setClockSkew] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [fullscreen, setFullscreen] = useState(false);
  const dragging = useRef(false);
  const pageRef = useRef<HTMLDivElement>(null);
  // The newest board seen. A poll that left before an action can land after
  // it; anything older than this is dropped so the board never jumps back.
  const seen = useRef<{ date: string; version: number } | null>(null);
  // The play day being shown, so a late answer for another day is ignored.
  const dateRef = useRef<string | null>(null);
  // Actions go to the server one at a time, in the order they were made.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [inFlight, setInFlight] = useState(0);

  const [viewer, setViewer] = useState(false);

  // The saved mode loads once on the client, after hydration so the server
  // HTML matches; after that the state is the source of truth.
  const hydrated = useHydrated();
  const [storageRead, setStorageRead] = useState(false);
  if (hydrated && !storageRead) {
    setStorageRead(true);
    setPassword(readPassword());
    setViewer(readViewer());
  }

  const headers = useCallback(
    (pw: string | null = password, asPlayer: boolean = viewer): HeadersInit => ({
      "Content-Type": "application/json",
      ...(pw ? { "x-organiser-password": pw } : asPlayer ? { "x-view-as": "player" } : {}),
    }),
    [password, viewer],
  );

  const accept = useCallback((body: CasualPlayResponse) => {
    if (dateRef.current && body.state.date !== dateRef.current) return;
    const last = seen.current;
    if (last && last.date === body.state.date && body.version < last.version) return;
    seen.current = { date: body.state.date, version: body.version };
    dateRef.current = body.state.date;
    setData(body);
    setDate(body.state.date);
    setClockSkew(body.serverNow - Date.now());
    setLoadState("ok");
  }, []);

  const load = useCallback(
    async (pw: string | null = password, asPlayer: boolean = viewer): Promise<number> => {
      try {
        const qs = date ? `?date=${encodeURIComponent(date)}` : "";
        const res = await fetch(`/api/casual-play${qs}`, { cache: "no-store", headers: headers(pw, asPlayer) });
        if (res.status === 401) return 401;
        if (res.status === 404) {
          setLoadState("none");
          return 404;
        }
        if (!res.ok) throw new Error(String(res.status));
        accept((await res.json()) as CasualPlayResponse);
        return 200;
      } catch {
        setLoadState((s) => (s === "ok" ? s : "error"));
        return 0;
      }
    },
    [date, headers, password, viewer, accept],
  );

  // A stale saved password (changed on the server) quietly drops back to viewer mode.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- false positive: load() is async and only sets state after awaiting fetch
    load().then((status) => {
      if (status === 401) {
        writePassword(null);
        setPassword(null);
      }
    });
  }, [load]);

  const organiser = data?.organiser ?? false;

  useEffect(() => {
    const every = organiser ? ORGANISER_POLL_MS : VIEWER_POLL_MS;
    const poll = window.setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === "visible" && !dragging.current) load();
    }, every);
    const tick = window.setInterval(() => setNow(Date.now()), 20_000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, organiser]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const state = data?.state ?? null;
  const activeTab = tab ?? (state?.started ? "courts" : "setup");

  const busy = inFlight > 0;

  const send = async (date: string, action: Action): Promise<boolean> => {
    setNotice(null);
    try {
      const res = await fetch("/api/casual-play", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ date, action }),
      });
      const body = (await res.json().catch(() => null)) as (CasualPlayResponse & { error?: string }) | null;
      if (res.status === 401) {
        writePassword(null);
        setPassword(null);
        setNotice(c.wrongPassword);
        return false;
      }
      if (body && "state" in body) accept(body);
      if (!res.ok) {
        setNotice(body?.error ?? c.errGeneric);
        return false;
      }
      return true;
    } catch {
      setNotice(c.errGeneric);
      return false;
    }
  };

  const act = (action: Action): Promise<boolean> => {
    if (!state) return Promise.resolve(false);
    const date = state.date;
    setInFlight((n) => n + 1);
    const run = queue.current.then(() => send(date, action));
    queue.current = run.catch(() => {});
    return run.finally(() => setInFlight((n) => n - 1));
  };

  const setLanguage = (l: Lang) => {
    setLang(l);
    document.documentElement.lang = l;
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else pageRef.current?.requestFullscreen?.().catch(() => {});
  };

  const exitOrganiser = () => {
    writePassword(null);
    setPassword(null);
    writeViewer(true);
    setViewer(true);
    setTab(null);
    load(null, true);
  };

  // Admins are organisers without a password, so try that first and only
  // ask for the password if the server says no.
  const enterOrganiser = async () => {
    if (checkingAdmin) return;
    setCheckingAdmin(true);
    try {
      const qs = date ? `?date=${encodeURIComponent(date)}` : "";
      const res = await fetch(`/api/casual-play${qs}`, { cache: "no-store", headers: headers(null, false) });
      const body = res.ok ? ((await res.json()) as CasualPlayResponse) : null;
      if (body?.organiser) {
        writeViewer(false);
        setViewer(false);
        accept(body);
        return;
      }
    } catch {
      // Fall through to the password prompt.
    } finally {
      setCheckingAdmin(false);
    }
    setUnlockOpen(true);
  };

  const names = useMemo(() => new Map(state?.players.map((p) => [p.id, p]) ?? []), [state?.players]);
  const serverNow = now + clockSkew;

  return (
    <div className={`cp-page${fullscreen ? " cp-fullscreen" : ""}`} ref={pageRef}>
      <header className="cp-hero">
        <div className="mg-hero-bg" />
        <div className="mg-hero-overlay" />
        <div className="container cp-topbar">
          <div className="cp-brand">
            <ClubLogo className="cp-logo" wordmark={false} />
            <div>
              <div className="cp-eyebrow">{c.eyebrow}</div>
              <h1 className="cp-title">{c.title}</h1>
            </div>
          </div>
          <div className="cp-top-actions">
            {state?.started && !isConcluded(state) && (
              <span className="cp-live">
                <span className="cp-live-dot" />
                {c.live}
              </span>
            )}
            <div className="lang-toggle">
              <button type="button" className={`lang-btn${lang === "en" ? " active" : ""}`} onClick={() => setLanguage("en")}>
                EN
              </button>
              <button type="button" className={`lang-btn${lang === "vi" ? " active" : ""}`} onClick={() => setLanguage("vi")}>
                VI
              </button>
            </div>
          </div>
        </div>
        {state && (
          <div className="container cp-dayline">
            <div>
              <div className="cp-day">{formatPlayDay(state.date, lang)}</div>
              {data?.session && (data.session.time || data.session.location) && (
                <div className="cp-day-meta">
                  {[data.session.time, data.session.location].filter(Boolean).join(" · ")}
                </div>
              )}
            </div>
            <div className="cp-day-actions">
              {organiser ? (
                <span className="cp-organiser-badge">
                  <KeyIcon />
                  {c.organiserOn}
                  <button type="button" onClick={exitOrganiser}>
                    {c.exitOrganiser}
                  </button>
                </span>
              ) : (
                <button type="button" className="cp-ghost-btn" onClick={enterOrganiser} disabled={checkingAdmin} aria-busy={checkingAdmin}>
                  <KeyIcon />
                  {c.organiser}
                </button>
              )}
              <button type="button" className="cp-ghost-btn cp-hide-mobile" onClick={toggleFullscreen}>
                <ExpandIcon />
                {fullscreen ? c.exitFullscreen : c.fullscreen}
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="cp-main">
        <div className="container">
          {notice && (
            <div className="mg-notice" role="status">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label={c.cancel}>
                ×
              </button>
            </div>
          )}

          {loadState === "loading" && <div className="mg-loading" aria-hidden="true" />}
          {loadState === "error" && (
            <div className="mg-card mg-error">
              <p>{c.loadError}</p>
              <button type="button" className="btn btn-navy mg-btn-sm" onClick={() => load()}>
                {c.retry}
              </button>
            </div>
          )}
          {loadState === "none" && (
            <div className="mg-card mg-error">
              <p>{c.noPlayDay}</p>
            </div>
          )}

          {loadState === "ok" && state && (
            <>
              {organiser && (
                <div className="cp-toolbar">
                  <div className="cp-tabs" role="tablist">
                    {(["setup", "courts"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === t}
                        className={`cp-tab${activeTab === t ? " active" : ""}`}
                        onClick={() => setTab(t)}
                      >
                        {t === "setup" ? c.tabSetup : c.tabCourts}
                      </button>
                    ))}
                  </div>
                  {data && data.dates.length > 1 && (
                    <label className="cp-date-select">
                      <span>{c.playDay}</span>
                      <select
                        value={state.date}
                        onChange={(e) => {
                          setTab(null);
                          dateRef.current = e.target.value;
                          setDate(e.target.value);
                        }}
                      >
                        {data.dates.map((d) => (
                          <option key={d} value={d}>
                            {formatPlayDay(d, lang)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}

              {organiser && activeTab === "setup" ? (
                <SetupPanel
                  state={state}
                  copy={c}
                  lang={lang}
                  busy={busy}
                  serverNow={serverNow}
                  onAction={act}
                  onDragChange={(d) => (dragging.current = d)}
                  onStarted={() => setTab("courts")}
                />
              ) : (
                <CourtsPanel
                  state={state}
                  names={names}
                  copy={c}
                  organiser={organiser}
                  lang={lang}
                  busy={busy}
                  serverNow={serverNow}
                  onAction={act}
                  onEnd={() => setEndOpen(true)}
                  onConclude={() => setConcludeOpen(true)}
                />
              )}
            </>
          )}
        </div>
      </main>

      <footer className="mg-footer">
        <div className="container">
          <span>{brand.name}</span>
        </div>
      </footer>

      <UnlockModal
        open={unlockOpen}
        copy={c}
        onClose={() => setUnlockOpen(false)}
        onUnlock={async (pw) => {
          const status = await load(pw, false);
          if (status === 401) return false;
          writePassword(pw);
          setPassword(pw);
          writeViewer(false);
          setViewer(false);
          setUnlockOpen(false);
          return true;
        }}
      />

      <ModalShell
        id="cp-end-modal"
        open={endOpen}
        onClose={() => setEndOpen(false)}
        title={c.endTitle}
        footer={
          <>
            <button type="button" className="btn btn-bronze-outline" onClick={() => setEndOpen(false)}>
              {c.cancel}
            </button>
            <button
              type="button"
              className="btn btn-primary mg-btn-grow"
              disabled={busy}
              onClick={async () => {
                if (await act({ type: "endSession" })) {
                  setEndOpen(false);
                  setTab("setup");
                }
              }}
            >
              {c.endConfirm}
            </button>
          </>
        }
      >
        <p className="mg-modal-text">{c.endBody}</p>
      </ModalShell>

      <ModalShell
        id="cp-conclude-modal"
        open={concludeOpen}
        onClose={() => setConcludeOpen(false)}
        title={c.concludeTitle}
        footer={
          <>
            <button type="button" className="btn btn-bronze-outline" onClick={() => setConcludeOpen(false)}>
              {c.cancel}
            </button>
            <button
              type="button"
              className="btn btn-navy mg-btn-grow"
              disabled={busy}
              onClick={async () => {
                if (await act({ type: "conclude" })) {
                  setConcludeOpen(false);
                  setTab("courts");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            >
              <FlagIcon />
              {c.conclude}
            </button>
          </>
        }
      >
        <p className="mg-modal-text">{c.concludeBody}</p>
      </ModalShell>
    </div>
  );
}

/* ── Setup: tiers ─────────────────────────────────────── */

function SetupPanel({
  state,
  copy: c,
  busy,
  onAction,
  onDragChange,
  onStarted,
  lang,
  serverNow,
}: {
  state: CasualPlayState;
  copy: Copy;
  lang: Lang;
  serverNow: number;
  busy: boolean;
  onAction: (a: Action) => Promise<boolean>;
  onDragChange: (dragging: boolean) => void;
  onStarted: () => void;
}) {
  const [guestName, setGuestName] = useState("");
  const [guestTier, setGuestTier] = useState<Zone>("2");
  // Optimistic placement while a move is in flight, so a dropped chip
  // doesn't jump back for a moment. Each move has its own token so an earlier
  // move finishing doesn't clear a later one for the same player.
  const [pendingMoves, setPendingMoves] = useState<Record<string, { zone: Zone; token: number }>>({});
  const moveToken = useRef(0);

  const players = state.players.map((p) =>
    pendingMoves[p.id] ? { ...p, tier: zoneTier(pendingMoves[p.id].zone) } : p,
  );
  const t1 = players.filter((p) => p.tier === 1).length;
  const t2 = players.filter((p) => p.tier === 2).length;
  const busyIds = onCourtIds(state);

  const move = async (id: string, zone: Zone) => {
    // Compared with where the chip is shown, which may be a move still on its
    // way: dragging someone across and straight back must send both moves.
    const p = players.find((x) => x.id === id);
    if (!p || playerZone(p) === zone) return;
    const token = ++moveToken.current;
    setPendingMoves((m) => ({ ...m, [id]: { zone, token } }));
    await onAction({ type: "setTier", playerId: id, tier: zoneTier(zone) });
    setPendingMoves((m) => {
      if (m[id]?.token !== token) return m;
      const next = { ...m };
      delete next[id];
      return next;
    });
  };

  const addGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = guestName.trim();
    if (!name) return;
    if (await onAction({ type: "addGuest", name, tier: zoneTier(guestTier) })) setGuestName("");
  };

  const rename = (p: Player) => {
    const name = window.prompt(c.renamePrompt, p.name)?.trim();
    if (name && name !== p.name) onAction({ type: "rename", playerId: p.id, name });
  };

  return (
    <section className="cp-setup">
      <div className="cp-setup-head">
        <div className="mg-card cp-courts-card">
          <div className="section-label">{c.courtsInUse}</div>
          <div className="cp-stepper">
            <button
              type="button"
              aria-label="−"
              disabled={busy || state.courts <= MIN_COURTS}
              onClick={() => onAction({ type: "setCourts", courts: state.courts - 1 })}
            >
              −
            </button>
            <span className="cp-stepper-value">{state.courts}</span>
            <button
              type="button"
              aria-label="+"
              disabled={busy || state.courts >= MAX_COURTS}
              onClick={() => onAction({ type: "setCourts", courts: state.courts + 1 })}
            >
              +
            </button>
          </div>
          <p className="cp-field-note">{c.courtsSynced}</p>
          <div className="cp-court-numbers">
            <div className="section-label">{c.courtNumbers}</div>
            <div className="cp-court-number-row">
              {Array.from({ length: state.courts }, (_, i) => (
                <CourtNumberField
                  key={i}
                  court={i + 1}
                  value={state.courtNumbers?.[i] ?? ""}
                  copy={c}
                  busy={busy}
                  onSave={(number) => onAction({ type: "setCourtNumber", court: i + 1, number })}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="mg-card cp-start-card">
          <p className={`cp-balance${t1 === t2 ? " ok" : ""}`}>
            {t1 + t2 < 4 ? c.needPlayers : t1 === t2 ? c.balanced(t1) : c.unbalanced(t1, t2)}
          </p>
          {state.started ? (
            <p className="cp-started-note">{c.started}</p>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-full cp-start-btn"
              disabled={busy || t1 + t2 < 4}
              onClick={async () => {
                if (await onAction({ type: "start" })) onStarted();
              }}
            >
              <PlayIcon />
              {c.start}
            </button>
          )}
        </div>
      </div>

      <RotationCard state={state} copy={c} lang={lang} busy={busy} serverNow={serverNow} onAction={onAction} />

      <p className="cp-hint">{c.dragHint}</p>

      <TierBoard
        players={players}
        busyIds={busyIds}
        started={state.started}
        copy={c}
        onMove={move}
        onRename={rename}
        onRemoveGuest={(id) => onAction({ type: "removeGuest", playerId: id })}
        onDragChange={onDragChange}
      />

      <form className="mg-card cp-guest" onSubmit={addGuest}>
        <div className="section-label">{c.addGuest}</div>
        <div className="cp-guest-row">
          <input
            type="text"
            value={guestName}
            maxLength={MAX_GUEST_NAME}
            placeholder={c.guestName}
            aria-label={c.guestName}
            onChange={(e) => setGuestName(e.target.value)}
          />
          <select value={guestTier} onChange={(e) => setGuestTier(e.target.value as Zone)} aria-label={c.tier1}>
            <option value="1">{c.tier1}</option>
            <option value="2">{c.tier2}</option>
            <option value="out">{c.out}</option>
          </select>
          <button type="submit" className="btn btn-navy mg-btn-sm" disabled={busy || !guestName.trim()}>
            {c.add}
          </button>
        </div>
      </form>

      <details className="cp-how">
        <summary>{c.howTitle}</summary>
        <ol className="mg-how-list">
          {c.how.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </details>
    </section>
  );
}

function formatClock(ms: number, lang: Lang) {
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-NZ", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: CLUB_TIME_ZONE,
  }).format(new Date(ms));
}

/** One venue court number; saved when the field loses focus or on Enter. */
function CourtNumberField({
  court,
  value,
  copy: c,
  busy,
  onSave,
}: {
  court: number;
  value: string;
  copy: Copy;
  busy: boolean;
  onSave: (number: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  // The same flag for rendering (the ref is read by the effect).
  const [editingNow, setEditingNow] = useState(false);
  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);

  const save = async () => {
    editing.current = false;
    setEditingNow(false);
    const number = draft.trim();
    if (number === value) return setDraft(value);
    if (!(await onSave(number))) setDraft(value);
  };

  return (
    <label className="cp-court-number">
      <span>{c.courtNumberLabel(court)}</span>
      <input
        type="text"
        inputMode="numeric"
        value={draft}
        maxLength={MAX_COURT_NUMBER}
        placeholder={c.courtNumberPlaceholder(court)}
        disabled={busy && !editingNow}
        onFocus={() => {
          editing.current = true;
          setEditingNow(true);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}

/** Mixed-tier vs within-tier games: follows the clock unless an organiser overrides it. */
function RotationCard({
  state,
  copy: c,
  lang,
  busy,
  serverNow,
  onAction,
}: {
  state: CasualPlayState;
  copy: Copy;
  lang: Lang;
  busy: boolean;
  serverNow: number;
  onAction: (a: Action) => Promise<boolean>;
}) {
  const mode = state.tierMode ?? "auto";
  const phase = tierPhase(state, serverNow);
  const at = splitTime(state);
  const status =
    mode === "mixed"
      ? c.phaseMixedForced
      : mode === "split"
        ? c.phaseSplitForced
        : at === null
          ? c.phaseMixedPending
          : phase === "split"
            ? c.phaseSplitSince(formatClock(at, lang))
            : c.phaseMixedUntil(formatClock(at, lang));
  const modes: [TierMode, string][] = [
    ["auto", c.modeAuto],
    ["mixed", c.modeMixed],
    ["split", c.modeSplit],
  ];
  const style = rotationStyle(state);
  const styles: [RotationStyle, string][] = [
    ["rounds", c.styleRounds],
    ["continuous", c.styleContinuous],
  ];
  return (
    <div className="mg-card cp-rotation">
      <div className="section-label">{c.rotationStyle}</div>
      <div className="cp-segmented" role="radiogroup" aria-label={c.rotationStyle}>
        {styles.map(([r, label]) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={style === r}
            className={style === r ? "active" : ""}
            disabled={busy}
            onClick={() => style !== r && onAction({ type: "setRotation", rotation: r })}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="cp-field-note">{style === "rounds" ? c.styleRoundsNote : c.styleContinuousNote}</p>
      <div className="section-label cp-rotation-second">{c.rotation}</div>
      <div className="cp-segmented" role="radiogroup" aria-label={c.rotation}>
        {modes.map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            className={mode === m ? "active" : ""}
            disabled={busy}
            onClick={() => mode !== m && onAction({ type: "setTierMode", mode: m })}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="cp-field-note">{status}</p>
    </div>
  );
}

type DragState = { id: string; x: number; y: number; over: Zone | null };

function zoneAt(x: number, y: number): Zone | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-zone]");
  return (el?.dataset.zone as Zone | undefined) ?? null;
}

/**
 * Three drop zones with pointer-based dragging, so it behaves the same with
 * a mouse and on a phone (HTML5 drag and drop doesn't fire for touch). On
 * touch a drag starts after a short press, so the list still scrolls
 * normally; a quick tap selects a player for the "Move here" buttons.
 */
function TierBoard({
  players,
  busyIds,
  started,
  copy: c,
  onMove,
  onRename,
  onRemoveGuest,
  onDragChange,
}: {
  players: Player[];
  busyIds: Set<string>;
  started: boolean;
  copy: Copy;
  onMove: (id: string, zone: Zone) => void;
  onRename: (p: Player) => void;
  onRemoveGuest: (id: string) => void;
  onDragChange: (dragging: boolean) => void;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(false);
  // A drop runs the newest onMove, not the one from when the press began
  // (the board may have refreshed in between).
  const onMoveRef = useRef(onMove);
  useLayoutEffect(() => {
    onMoveRef.current = onMove;
  });

  useEffect(() => () => cleanupRef.current?.(), []);

  // Stops the page scrolling under a finger that is dragging a chip. It has to
  // be in place before the touch starts: browsers decide whether a touch can
  // be held back from scrolling when it begins, and a listener added mid-touch
  // is too late (the drag then gets cancelled as soon as the finger moves).
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const block = (ev: TouchEvent) => {
      if (activeRef.current && ev.cancelable) ev.preventDefault();
    };
    el.addEventListener("touchmove", block, { passive: false });
    return () => el.removeEventListener("touchmove", block);
  }, []);

  const startPointer = (e: React.PointerEvent, player: Player) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    const touch = e.pointerType !== "mouse";
    const origin = { x: e.clientX, y: e.clientY };
    let last = origin;
    let active = false;
    let cancelled = false;

    let frame = 0;
    // Near the top or bottom of the screen the page scrolls, so a chip can be
    // carried to a box that's off screen (the boxes stack on a phone).
    const autoScroll = () => {
      const edge = 70;
      const y = last.y;
      const speed = y < edge ? -(edge - y) / 4 : y > window.innerHeight - edge ? (y - (window.innerHeight - edge)) / 4 : 0;
      if (speed) {
        window.scrollBy(0, Math.max(-18, Math.min(18, speed)));
        setDrag({ id: player.id, x: last.x, y: last.y, over: zoneAt(last.x, last.y) });
      }
      frame = window.requestAnimationFrame(autoScroll);
    };
    const begin = () => {
      active = true;
      activeRef.current = true;
      onDragChange(true);
      setSelected(null);
      setDrag({ id: player.id, x: last.x, y: last.y, over: zoneAt(last.x, last.y) });
      navigator.vibrate?.(12);
      frame = window.requestAnimationFrame(autoScroll);
    };
    const timer = touch ? window.setTimeout(begin, 220) : undefined;

    const onMovePointer = (ev: PointerEvent) => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!active) {
        const dist = Math.hypot(last.x - origin.x, last.y - origin.y);
        if (dist > 8) {
          if (touch) {
            cancelled = true; // the finger is scrolling, not dragging
            cleanup();
          } else begin();
        }
        return;
      }
      setDrag({ id: player.id, x: last.x, y: last.y, over: zoneAt(last.x, last.y) });
    };
    const onUp = () => {
      const wasActive = active;
      cleanup();
      if (wasActive) {
        const zone = zoneAt(last.x, last.y);
        if (zone) onMoveRef.current(player.id, zone);
      } else if (!cancelled) {
        setSelected((s) => (s === player.id ? null : player.id));
      }
    };
    const onCancel = () => cleanup();
    function cleanup() {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMovePointer);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      cleanupRef.current = null;
      if (active) {
        active = false;
        activeRef.current = false;
        onDragChange(false);
        setDrag(null);
      }
    }
    cleanupRef.current?.();
    cleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMovePointer);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const zones: { zone: Zone; title: string; hint?: string }[] = [
    { zone: "1", title: c.tier1 },
    { zone: "2", title: c.tier2 },
    { zone: "out", title: c.out, hint: c.outHint },
  ];
  const selectedPlayer = players.find((p) => p.id === selected) ?? null;
  const dragged = drag ? players.find((p) => p.id === drag.id) : null;

  return (
    <>
      <div ref={boardRef} className={`cp-tiers${drag ? " cp-dragging" : ""}`}>
        {zones.map(({ zone, title, hint }) => {
          const list = players
            .filter((p) => playerZone(p) === zone)
            .sort((a, b) => a.name.localeCompare(b.name, "vi"));
          const canDropSelected = selectedPlayer && playerZone(selectedPlayer) !== zone;
          return (
            <div
              key={zone}
              data-zone={zone}
              className={`cp-zone cp-zone-${zone}${drag?.over === zone ? " cp-zone-over" : ""}`}
            >
              <div className="cp-zone-head">
                <span className="cp-zone-title">{title}</span>
                <span className="cp-zone-count">{list.length}</span>
                {canDropSelected && (
                  <button
                    type="button"
                    className="cp-move-here"
                    onClick={() => {
                      onMove(selectedPlayer.id, zone);
                      setSelected(null);
                    }}
                  >
                    {c.moveHere}
                  </button>
                )}
              </div>
              {hint && <p className="cp-zone-hint">{hint}</p>}
              <ul className="cp-chips">
                {list.map((p) => (
                  <li
                    key={p.id}
                    className={`cp-chip${selected === p.id ? " selected" : ""}${drag?.id === p.id ? " ghosted" : ""}`}
                    onPointerDown={(e) => startPointer(e, p)}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    {busyIds.has(p.id) && <span className="cp-chip-dot" aria-hidden="true" />}
                    <span className="cp-chip-name">{p.name}</span>
                    {p.guest && <span className="cp-chip-tag">{c.guest}</span>}
                    {started && p.games > 0 && <span className="cp-chip-games">{p.games}</span>}
                    {selected === p.id && p.guest && (
                      <span className="cp-chip-tools">
                        <button type="button" onClick={() => onRename(p)}>
                          {c.rename}
                        </button>
                        <button type="button" onClick={() => onRemoveGuest(p.id)}>
                          {c.remove}
                        </button>
                      </span>
                    )}
                  </li>
                ))}
                {list.length === 0 && <li className="cp-zone-empty">{c.emptyZone}</li>}
              </ul>
            </div>
          );
        })}
      </div>
      {drag && dragged && (
        <div className="cp-chip cp-chip-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <span className="cp-chip-name">{dragged.name}</span>
        </div>
      )}
    </>
  );
}

/* ── Courts board ─────────────────────────────────────── */

function CourtsPanel({
  state,
  names,
  copy: c,
  organiser,
  lang,
  busy,
  serverNow,
  onAction,
  onEnd,
  onConclude,
}: {
  state: CasualPlayState;
  names: Map<string, Player>;
  copy: Copy;
  organiser: boolean;
  lang: Lang;
  busy: boolean;
  serverNow: number;
  onAction: (a: Action) => Promise<boolean>;
  onEnd: () => void;
  onConclude: () => void;
}) {
  const rounds = rotationStyle(state) === "rounds";
  const busyIds = onCourtIds(state);
  const nextGames = rounds ? (state.nextRound ?? []) : state.next ? [state.next] : [];
  const nextIds = new Set(nextGames.flatMap((g) => [...g.teamA, ...g.teamB]));
  const inRotation = state.players.filter((p) => p.tier !== null);
  // Continuous: the queue behind the up-next game. Rounds: everyone off court
  // (sitting this round out, or already finished on their court).
  const waiting = queueOrder(
    inRotation.filter((p) => !p.paused && !busyIds.has(p.id) && (rounds || !nextIds.has(p.id))),
  );
  const resting = inRotation.filter((p) => p.paused).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  const sittingNext = rounds
    ? inRotation
        .filter((p) => !p.paused && !nextIds.has(p.id))
        .sort((a, b) => a.name.localeCompare(b.name, "vi"))
    : [];
  const name = (id: string) => names.get(id)?.name ?? "—";
  const courtOf = new Map(
    state.onCourt.flatMap((g) =>
      g ? [...g.teamA, ...g.teamB].map((id) => [id, courtLabel(state, g.court)] as const) : [],
    ),
  );
  const running = state.onCourt.filter(Boolean).length;
  // A round's games all go on together, so the ones already finished this
  // round are the ones in history with the same start time.
  const roundStart = state.onCourt.find(Boolean)?.startedAt;
  const roundCourts = rounds ? running + state.history.filter((g) => g.startedAt === roundStart).length : 0;
  const nextOnCourt = (court: number) => (rounds ? state.nextRound?.find((g) => g.court === court) ?? null : null);

  if (isConcluded(state)) {
    return <ConcludedPanel state={state} copy={c} organiser={organiser} busy={busy} onAction={onAction} onEnd={onEnd} />;
  }

  if (!state.started) {
    return (
      <section className="cp-waiting-start">
        <div className="mg-card cp-not-started">
          <CourtIcon />
          <p>{c.notStarted}</p>
        </div>
        {inRotation.length > 0 && (
          <div className="mg-card">
            <div className="section-label">
              {c.playersToday} · {inRotation.length}
            </div>
            <ul className="mg-roster">
              {[...inRotation]
                .sort((a, b) => a.name.localeCompare(b.name, "vi"))
                .map((p) => (
                  <li key={p.id}>{p.name}</li>
                ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  const phasePill = organiser && (
    <span className="cp-phase-pill">
      {tierPhase(state, serverNow) === "split" ? c.phaseSplitShort : c.phaseMixedShort}
      {(state.tierMode ?? "auto") === "auto" && tierPhase(state, serverNow) === "mixed" && splitTime(state)
        ? ` · ${formatClock(splitTime(state)!, lang)}`
        : ""}
    </span>
  );

  return (
    <section className="cp-board-wrap">
      {rounds && (state.round ?? 0) > 0 && (
        <div className="cp-round-bar">
          <span className="cp-round-num">{c.round(state.round!)}</span>
          {running > 0 && running < roundCourts && (
            <span className="cp-round-progress">{c.roundProgress(roundCourts - running, roundCourts)}</span>
          )}
          {organiser && running > 0 && (
            <ConfirmButton
              label={c.startNextRound}
              confirmLabel={c.startNextRoundConfirm}
              className="cp-link-btn cp-round-now"
              disabled={busy}
              onConfirm={() => onAction({ type: "nextRound" })}
            >
              <NextIcon />
            </ConfirmButton>
          )}
        </div>
      )}

      <div className={`cp-courts cp-courts-${state.courts}`}>
        {state.onCourt.map((game, i) => (
          <CourtCard
            key={`${i}-${game?.id ?? "free"}`}
            court={courtLabel(state, i + 1)}
            game={game}
            name={name}
            copy={c}
            organiser={organiser}
            busy={busy}
            serverNow={serverNow}
            rounds={rounds}
            roundWaiting={rounds && !game && running > 0}
            lastInRound={rounds && running === 1}
            next={rounds ? nextOnCourt(i + 1) : state.next}
            onFinish={() => game && onAction({ type: "finish", court: i + 1, gameId: game.id })}
            onCallOff={() => game && onAction({ type: "void", court: i + 1, gameId: game.id })}
          />
        ))}
      </div>

      <div className="cp-lower">
        <div className="cp-next">
          <div className="cp-next-head">
            <span className="cp-next-label">{rounds ? c.nextRound : c.upNext}</span>
            {phasePill}
            {organiser && nextGames.length > 0 && (
              <button
                type="button"
                className="cp-link-btn"
                disabled={busy}
                onClick={() => onAction({ type: "reshuffleNext" })}
              >
                <ShuffleIcon />
                {rounds ? c.shuffleRound : c.shuffle}
              </button>
            )}
          </div>
          {nextGames.length === 0 ? (
            <p className="cp-next-empty">{c.emptyCourt}</p>
          ) : rounds ? (
            <>
              <ol className="cp-next-round">
                {[...nextGames]
                  .sort((a, b) => a.court - b.court)
                  .map((g) => (
                    <li key={g.court}>
                      <span className="cp-next-court">
                        {c.court} <strong>{courtLabel(state, g.court)}</strong>
                      </span>
                      <Matchup game={g} name={name} copy={c} compact />
                    </li>
                  ))}
              </ol>
              {sittingNext.length > 0 && (
                <p className="cp-next-sitting">
                  <span>{c.sittingOut}</span>
                  {sittingNext.map((p) => p.name).join(", ")}
                </p>
              )}
              <p className="cp-next-ready">{c.nextRoundReady}</p>
            </>
          ) : (
            <>
              <Matchup game={state.next!} name={name} copy={c} compact courtOf={courtOf} />
              <p className="cp-next-ready">{c.getReady}</p>
            </>
          )}
        </div>

        {(waiting.length > 0 || resting.length > 0) && (
          <div className="cp-queue">
            <div className="cp-queue-head">
              <span className="section-label">{c.waiting}</span>
              <span className="cp-zone-count">{waiting.length}</span>
            </div>
            <ol className="cp-queue-list">
              {waiting.map((p) => (
                <li key={p.id}>
                  <span className="cp-queue-name">{p.name}</span>
                  <span className="cp-queue-games">{c.gamesShort(p.games)}</span>
                  {organiser && (
                    <button
                      type="button"
                      className="cp-mini-btn"
                      disabled={busy}
                      onClick={() => onAction({ type: "setPaused", playerId: p.id, paused: true })}
                    >
                      {c.takeBreak}
                    </button>
                  )}
                </li>
              ))}
            </ol>
            {resting.length > 0 && (
              <>
                <div className="cp-queue-head cp-resting-head">
                  <span className="section-label">{c.resting}</span>
                  <span className="cp-zone-count">{resting.length}</span>
                </div>
                <ul className="cp-queue-list cp-resting">
                  {resting.map((p) => (
                    <li key={p.id}>
                      <span className="cp-queue-name">{p.name}</span>
                      <span className="cp-queue-games">{c.gamesShort(p.games)}</span>
                      {organiser && (
                        <button
                          type="button"
                          className="cp-mini-btn"
                          disabled={busy}
                          onClick={() => onAction({ type: "setPaused", playerId: p.id, paused: false })}
                        >
                          {c.backIn}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>

      {organiser && (
        <div className="cp-end-row">
          <button type="button" className="btn btn-navy cp-conclude-btn" disabled={busy} onClick={onConclude}>
            <FlagIcon />
            {c.conclude}
          </button>
          <button type="button" className="cp-calloff-btn cp-startover-btn" disabled={busy} onClick={onEnd}>
            {c.endSession}
          </button>
        </div>
      )}
    </section>
  );
}

function ConcludedPanel({
  state,
  copy: c,
  organiser,
  busy,
  onAction,
  onEnd,
}: {
  state: CasualPlayState;
  copy: Copy;
  organiser: boolean;
  busy: boolean;
  onAction: (a: Action) => Promise<boolean>;
  onEnd: () => void;
}) {
  const summary = summarise(state);
  const most = summary.players[0]?.games ?? 0;
  return (
    <section className="cp-concluded">
      <div className="cp-wrap-banner">
        <div className="cp-wrap-icon" aria-hidden="true">
          <FlagIcon size={34} />
        </div>
        <h2 className="cp-wrap-title">{c.concludedTitle}</h2>
        <p>{c.concludedSub}</p>
        <div className="cp-stats">
          <div>
            <strong>{summary.games}</strong>
            <span>{c.statGames}</span>
          </div>
          <div>
            <strong>{c.duration(summary.minutes)}</strong>
            <span>{c.statTime}</span>
          </div>
          <div>
            <strong>{summary.players.length}</strong>
            <span>{c.statPlayers}</span>
          </div>
        </div>
      </div>

      {summary.players.length > 0 && (
        <div className="mg-card mg-table-card cp-summary-card">
          <table className="mg-table">
            <thead>
              <tr>
                <th className="mg-col-team">{c.colPlayer}</th>
                <th>{c.colGames}</th>
                <th>{c.colPartners}</th>
              </tr>
            </thead>
            <tbody>
              {summary.players.map((p) => (
                <tr key={p.id}>
                  <td className="mg-col-team">
                    <div className="mg-table-team">{p.name}</div>
                    <div className="cp-games-bar" aria-hidden="true">
                      <span style={{ width: `${most ? (p.games / most) * 100 : 0}%` }} />
                    </div>
                  </td>
                  <td className="mg-col-pts">{p.games}</td>
                  <td>{p.partners}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {organiser && (
        <div className="cp-end-row">
          <button
            type="button"
            className="btn btn-primary mg-btn-sm"
            disabled={busy}
            onClick={() => onAction({ type: "reopen" })}
          >
            {c.reopen}
          </button>
          <button type="button" className="btn btn-bronze-outline mg-btn-sm" disabled={busy} onClick={onEnd}>
            {c.endSession}
          </button>
        </div>
      )}
    </section>
  );
}

function Matchup({
  game,
  name,
  copy: c,
  compact = false,
  courtOf,
}: {
  game: Game;
  name: (id: string) => string;
  copy: Copy;
  compact?: boolean;
  /** For the preview: which court a player is still finishing on, if any. */
  courtOf?: Map<string, string>;
}) {
  const team = (ids: [string, string]) => (
    <div className="cp-team">
      {ids.map((id) => (
        <span key={id}>
          {name(id)}
          {courtOf?.has(id) && <em className="cp-on-court">{c.onCourt(courtOf.get(id)!)}</em>}
        </span>
      ))}
    </div>
  );
  return (
    <div className={`cp-matchup${compact ? " compact" : ""}`}>
      {team(game.teamA)}
      <div className="cp-vs">{c.vs}</div>
      {team(game.teamB)}
    </div>
  );
}

/** A button that needs a second tap within a few seconds, so a stray tap can't end a game. */
function ConfirmButton({
  label,
  confirmLabel,
  className,
  disabled,
  onConfirm,
  children,
}: {
  label: string;
  confirmLabel: string;
  className: string;
  disabled: boolean;
  onConfirm: () => void;
  children?: React.ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3500);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={`${className}${armed ? " armed" : ""}`}
      disabled={disabled}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
    >
      {children}
      {armed ? confirmLabel : label}
    </button>
  );
}

function CourtCard({
  court,
  game,
  name,
  copy: c,
  organiser,
  busy,
  serverNow,
  rounds,
  roundWaiting,
  lastInRound,
  next,
  onFinish,
  onCallOff,
}: {
  /** The court's name on the board: venue number, or its position. */
  court: string;
  game: Game | null;
  rounds: boolean;
  /** Rounds: this court has finished and waits for the rest of the round. */
  roundWaiting: boolean;
  /** Rounds: the only game still on, so finishing it starts the next round. */
  lastInRound: boolean;
  /** Continuous: the game for the next free court. Rounds: this court's game next round. */
  next: Game | null;
  name: (id: string) => string;
  copy: Copy;
  organiser: boolean;
  busy: boolean;
  serverNow: number;
  onFinish: () => void;
  onCallOff: () => void;
}) {
  const minutes = game ? Math.max(0, Math.floor((serverNow - game.startedAt) / 60_000)) : 0;
  return (
    <article className={`cp-court${game ? "" : " cp-court-free"}`}>
      <div className="cp-court-top">
        <div className="cp-court-num">
          <span>{c.court}</span>
          <strong>{court}</strong>
        </div>
        {game && <span className="cp-court-time">{c.minutes(minutes)}</span>}
      </div>
      {game ? (
        <Matchup game={game} name={name} copy={c} />
      ) : (
        <div className="cp-court-empty">
          <span>{roundWaiting ? c.roundDone : c.emptyCourt}</span>
          {roundWaiting && next && (
            <p className="cp-court-next">
              <span>{c.nextRound}</span>
              {next.teamA.map(name).join(" & ")} <em>{c.vs}</em> {next.teamB.map(name).join(" & ")}
            </p>
          )}
        </div>
      )}
      {organiser && game && (
        <div className="cp-court-actions">
          {next && (
            <p className="cp-court-next">
              <span>{rounds ? c.nextRound : c.nextOn}</span>
              {next.teamA.map(name).join(" & ")} <em>{c.vs}</em> {next.teamB.map(name).join(" & ")}
            </p>
          )}
          <ConfirmButton
            label={rounds ? (lastInRound ? c.finishRound : c.finishLast) : next ? c.finish : c.finishLast}
            confirmLabel={c.confirmFinish}
            className="btn btn-primary cp-finish-btn"
            disabled={busy}
            onConfirm={onFinish}
          >
            {rounds ? lastInRound ? <NextIcon /> : <CheckIcon /> : next ? <NextIcon /> : <CheckIcon />}
          </ConfirmButton>
          <ConfirmButton
            label={c.callOff}
            confirmLabel={c.callOffConfirm}
            className="cp-calloff-btn"
            disabled={busy}
            onConfirm={onCallOff}
          />
        </div>
      )}
    </article>
  );
}

function UnlockModal({
  open,
  copy: c,
  onClose,
  onUnlock,
}: {
  open: boolean;
  copy: Copy;
  onClose: () => void;
  onUnlock: (password: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  // Opening the dialog starts it empty.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue("");
      setError(false);
    }
  }
  const submit = async () => {
    if (!value || busy) return;
    setBusy(true);
    const ok = await onUnlock(value);
    setBusy(false);
    if (!ok) setError(true);
  };
  return (
    <ModalShell
      id="cp-unlock-modal"
      open={open}
      onClose={onClose}
      title={c.unlockTitle}
      footer={
        <>
          <button type="button" className="btn btn-bronze-outline" onClick={onClose}>
            {c.cancel}
          </button>
          <button type="button" className="btn btn-primary mg-btn-grow" onClick={submit} disabled={busy || !value}>
            {c.unlock}
          </button>
        </>
      }
    >
      <p className="mg-modal-text">{c.unlockBody}</p>
      <form
        className="mg-password"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="cp-password">{c.password}</label>
        <input
          id="cp-password"
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(false);
          }}
          aria-invalid={error ? true : undefined}
        />
        {error && <p className="mg-password-error">{c.wrongPassword}</p>}
      </form>
    </ModalShell>
  );
}

/* ── Icons ────────────────────────────────────────────── */

const iconProps = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function KeyIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m10.7 12.3 9.3-9.3M17 6l3 3M14.5 8.5l2 2" />
    </svg>
  );
}
function ExpandIcon() {
  return (
    <svg {...iconProps}>
      <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
    </svg>
  );
}
function PlayIcon() {
  return (
    <svg {...iconProps} width={18} height={18}>
      <path d="M7 4v16l13-8z" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg {...iconProps} width={18} height={18}>
      <path d="M4 12.5 9.5 18 20 6" />
    </svg>
  );
}
function NextIcon() {
  return (
    <svg {...iconProps} width={18} height={18}>
      <path d="M5 12h13M13 6l6 6-6 6" />
    </svg>
  );
}
function FlagIcon({ size = 16 }: { size?: number }) {
  return (
    <svg {...iconProps} width={size} height={size}>
      <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}
function ShuffleIcon() {
  return (
    <svg {...iconProps} width={14} height={14}>
      <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
    </svg>
  );
}
function CourtIcon() {
  return (
    <svg {...iconProps} width={40} height={40} strokeWidth={1.6}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 12h18M12 4v16M7 4v16M17 4v16" />
    </svg>
  );
}
