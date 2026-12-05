"use client";

import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ObjectDetector } from "@mediapipe/tasks-vision";
import { fillTerms, fillWords, useHostFocus, useVisionHost } from "../host";
import { formatClock, landmarkId, modeOfTeams, playersIn, type CourtTap, type GameMode, type Pt } from "../match-analyzer";
import { MatchEngine } from "../engine/engine";
import { LENS_PRIOR, fitCamera, suspectTap, type CourtCamera, type LensPreset } from "../engine/lens";
import type { CheckerWeights } from "../engine/checker";
import { isTrial, trialDaysLeft } from "../trial";
import { initialPayState, micNoteFor, mayShareTraining, shouldConsultPasses, VISION_STORE_UPDATING, type PayState } from "./access";
import { MatchSim, type SimOptions } from "../engine/sim";
import { scoreHits } from "../engine/simrun";
import type { MatchSetup, SavedMatchStats } from "../types";
import { CourtPicker, cornersFor, describePoint } from "./CourtPicker";
import {
  AUTOSAVE_EVERY_MS,
  ChunkRecorder,
  FrameStats,
  Throttle,
  addTotals,
  clearAutosave,
  loadAutosave,
  saveAutosave,
  totalsAsSummary,
  type Autosave,
  type CarriedTotals,
  type Wolf,
} from "./session";
import { WolfAvatar, WolfPicker } from "./WolfPicker";
import { cameraProblemFor, isPhone, listCameras, openCamera, pickCamera, type CameraChoice } from "./camera";
import { loadPersonDetector } from "./detector";
import { PLAYER_COLORS, drawOverlay, setOverlayTheme, type OverlayPlayer } from "./overlay";
import { MicListener, Pipeline, onsetsFromFile, type FrameSource } from "./pipeline";
import { COPY } from "./copy";
import type { AutoAccept } from "./CourtAutoDetect";
import s from "./analyzer.module.css";

// Automatic court finder: loaded only when the person asks for it, so it is not in the first-screen bundle.
const CourtAutoDetect = lazy(() => import("./CourtAutoDetect"));

type Mode = "camera" | "video" | "demo";
type Step = "start" | "setup" | "calibrate" | "track" | "summary";
type Summary = ReturnType<MatchEngine["finish"]>;
type DemoOpts = Required<Pick<SimOptions, "light" | "noise" | "shake" | "sameShirts" | "sameShorts" | "crowdNoise">> & { lens: LensPreset };

const MAX_CANVAS = 1920;
const COURT_KEY = "tw-match-analyzer-court-v3";
const HEARTBEAT_MS = 15_000;

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
}

/** AI layers running in this session, for the overlay label. */
function aiLayers(p: Pipeline | null): string[] {
  return p ? p.aiLayers() : [];
}

type DemoScore = ReturnType<typeof scoreHits> & { identity: number | null };
type Live = { elapsed: number; demoScore: DemoScore | null };

/** The engine numbers the UI shows; in the test scenario also the accuracy against the simulator's ground truth. */
function liveNumbers(pipe: Pipeline | null, sim: MatchSim | null, demo: boolean): Live {
  const demoScore = ((): DemoScore | null => {
    if (!demo || !sim || !pipe) return null;
    const e = pipe.engine;
    const cut = sim.t - 0.6;
    const sc = scoreHits(sim.hits.filter((h) => h.t < cut), e.fusion.hits.filter((h) => h.t < cut), 0.25, sim.mode);
    const f = pipe.lastSimFrame;
    let idOk = 0, idN = 0;
    if (f) {
      e.view(f.t).players.forEach((p, i) => {
        if (!p.pos) return;
        idN++;
        const d = f.truth.players.map((q) => Math.hypot(q.x - p.pos!.x, q.y - p.pos!.y));
        if (d.indexOf(Math.min(...d)) === i) idOk++;
      });
    }
    return { ...sc, identity: idN ? idOk / idN : null };
  })();
  return { elapsed: pipe?.engine.view().elapsed ?? 0, demoScore };
}

type Me = { id: number; name: string; avatarUrl: string | null };
type PassInfo = { id: number; kind: "live" | "upload"; test: boolean } | null;
type Size = { w: number; h: number };

const sameSize = (a: Size | null, b: Size | null) => a?.w === b?.w && a?.h === b?.h;

/** Browser-only values read with useSyncExternalStore (server render: the fallback). */
const noSubscribe = () => () => {};
function hasStoredCourt(): boolean {
  try {
    return Boolean(localStorage.getItem(COURT_KEY));
  } catch {
    return false; // storage blocked
  }
}

/** The players (four in doubles, two in singles): the signed-in player is Wolf 1 when it isn't a challenge. */
function startingPeople(me: Me | null | undefined, count = 4): Wolf[] {
  return Array.from({ length: count }, (_, i) => (i === 0 && me ? { name: me.name, avatarUrl: me.avatarUrl, playerId: me.id } : { name: "", placeholder: true }));
}

/** Changing the game between doubles and singles keeps who is already chosen: Wolf 1 against the other side. */
function resizePeople(prev: Wolf[], to: GameMode): Wolf[] {
  const blank: Wolf = { name: "", placeholder: true };
  if (to === "singles") return prev.length === 2 ? prev : [prev[0] ?? blank, prev[2] ?? blank];
  return prev.length === 4 ? prev : [prev[0] ?? blank, blank, prev[1] ?? blank, blank];
}

const identityOrder = (n: number) => Array.from({ length: n }, (_, i) => i);

export function MatchAnalyzer({
  challengeId,
  sandbox,
  demo,
  embedded = false,
  me = null,
}: {
  challengeId: number | null;
  sandbox: boolean;
  demo: boolean;
  embedded?: boolean;
  /** The signed-in player (Wolf 1 in a session that isn't a challenge). */
  me?: Me | null;
}) {
  const host = useVisionHost();
  const { lang, setLang, termed, transport, links } = host;
  /** False in the Android store app until Play Billing exists: no prices, no buying. */
  const sells = host.purchases !== false;
  /** The store apps: free until their trial ends ("open"), then an update notice ("update"). */
  const storeAccess = host.storeAccess;
  // The club's own name for the tracker is filled in as each line is read.
  const c = useMemo(() => fillTerms(termed(COPY[lang], lang), (text) => fillWords(text, lang, host)), [lang, termed, host]);
  /** English, for the stats emailed to players who aren't registered. */
  const en = useMemo(() => fillTerms(COPY.en, (text) => fillWords(text, "en", host)), [host]);

  // ── Challenge ─────────────────────────────────────────────────────────
  const [setup, setSetup] = useState<MatchSetup | null>(null);
  const [existing, setExisting] = useState<SavedMatchStats | null>(null);
  const [setupError, setSetupError] = useState<"signed_out" | "not_found" | "failed" | null>(null);
  /**
   * Doubles or singles. A challenge says which (its teams: a pair or one player a side); only a session that
   * isn't a challenge, which has nothing to say it, is chosen on the start screen.
   */
  const [freeMode, setFreeMode] = useState<GameMode>("doubles");
  const gameMode: GameMode = setup ? (setup.format ?? modeOfTeams(setup.teams)) : freeMode;
  const n = playersIn(gameMode);
  const perTeam = n / 2;
  /** Player index (0,1 the posting side; doubles 2,3 the accepting pair) → team. */
  const teamOf = (i: number): 0 | 1 => (i < perTeam ? 0 : 1);
  /** The overlay's colour of a player: singles uses the two teams' colours (coral, teal). */
  const colorOf = (i: number) => (n === 2 ? (i === 0 ? 0 : 2) : i);
  const corners = useMemo(() => cornersFor(gameMode), [gameMode]);
  const [people, setPeople] = useState<Wolf[]>(() => startingPeople(me));
  /** order[slot] = player index (doubles: 0,1 posting pair; 2,3 accepting pair; slots near-left, near-right, far-left, far-right. Singles: 0 posting, 1 accepting; slots near, far). */
  const [order, setOrder] = useState<number[]>([0, 1, 2, 3]);
  const names = people.map((p, i) => (p.placeholder ? c.player(i + 1) : p.name));
  /** Player index whose "who is this?" picker is open (set-up screen). */
  const [choosing, setChoosing] = useState<number | null>(null);
  const [emailState, setEmailState] = useState<{ kind: "idle" | "sending" } | { kind: "sent" | "error"; to: string[] }>({ kind: "idle" });
  const emailedRef = useRef<string>("");
  const [teams, setTeams] = useState<[string, string]>(() => [en.teamA, en.teamB]);
  useEffect(() => {
    if (!challengeId) return;
    let alive = true;
    (async () => {
      try {
        const res = await transport("challenge", { query: { challenge: String(challengeId) } });
        if (!alive) return;
        if (res.status === 401) return setSetupError("signed_out");
        if (res.status === 404) return setSetupError("not_found");
        if (!res.ok) return setSetupError("failed");
        const data = (await res.json()) as { setup: MatchSetup; stats: SavedMatchStats | null };
        setSetup(data.setup);
        setExisting(data.stats);
        // The challenge says doubles or singles: set the players' places to match.
        const m = data.setup.format ?? modeOfTeams(data.setup.teams);
        setOrder(identityOrder(playersIn(m)));
        pickTarget(cornersFor(m)[0]);
        setPeople(data.setup.teams.flatMap((t) => t.players.map((p) => ({ name: p.name, avatarUrl: p.avatarUrl ?? null, playerId: p.id }))));
        setTeams([data.setup.teams[0].name, data.setup.teams[1].name]);
      } catch {
        if (alive) setSetupError("failed");
      }
    })();
    return () => {
      alive = false;
    };
  }, [challengeId, transport]);

  // ── Paywall: $5 live match, $2 video analysis (the test scenario is free) ──
  const [passes, setPasses] = useState<{ live: PassInfo; upload: PassInfo }>({ live: null, upload: null });
  /** "free": no paywall here (local runs without a database). "trial": free for everyone until the end of Feb 2027. */
  const [payState, setPayState] = useState<PayState>(() => initialPayState(storeAccess, isTrial()));
  const [testMode, setTestMode] = useState(false);

  // ── Passes ────────────────────────────────────────────────────────────
  useEffect(() => {
    const loadPasses = async () => {
      // payState already started as "trial" (isTrial() only ever turns from true to false),
      // or as "free" in a store app: no pass is asked for there.
      if (!shouldConsultPasses(payState) || isTrial()) return;
      const url = new URL(window.location.href);
      const paidKind = url.searchParams.get("wv_paid");
      const sessionId = url.searchParams.get("session_id");
      const one = async (kind: "live" | "upload") => {
        const q = new URLSearchParams({ kind });
        if (sessionId && paidKind === kind) q.set("session_id", sessionId);
        const res = await transport("pass", { query: Object.fromEntries(q) });
        if (res.status === 401) return "signed_out" as const;
        if (res.status === 503) return "free" as const;
        if (!res.ok) throw new Error("pass");
        return (await res.json()) as { pass: PassInfo; testMode: boolean };
      };
      try {
        const [live, upload] = await Promise.all([one("live"), one("upload")]);
        if (live === "free" || upload === "free") return setPayState("free");
        if (live === "signed_out" || upload === "signed_out") return setPayState("signed_out");
        setPasses({ live: live.pass, upload: upload.pass });
        setTestMode(live.testMode);
        setPayState("ready");
        if (paidKind) {
          // Back from Stripe Checkout: tidy the address bar.
          url.searchParams.delete("wv_paid");
          url.searchParams.delete("session_id");
          window.history.replaceState(null, "", url.toString());
        }
      } catch {
        setPayState("ready");
      }
    };
    void loadPasses();
  }, []);

  // ── Session state ─────────────────────────────────────────────────────
  const phone = useSyncExternalStore(noSubscribe, isPhone, () => false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [step, setStep] = useState<Step>("start");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The microphone's note stays until the match ends: its own state, so the short flash messages can't clear it. */
  const [micNote, setMicNote] = useState<string | null>(null);
  const [lens, setLens] = useState<LensPreset>("wide");
  const [cameras, setCameras] = useState<CameraChoice[]>([]);
  /** The camera would not open: its own screen (say where to turn it on, try again, or use a video), not a line above the set-up. */
  const [cameraProblem, setCameraProblem] = useState<"denied" | "failed" | null>(null);
  const [deviceId, setDeviceId] = useState<string>("");
  const [sound, setSound] = useState(true);
  const [taps, setTaps] = useState<CourtTap[]>([]);
  /** What the automatic court finder found; only valid while `taps` is the very array it set (any edit drops it). */
  const [autoCourt, setAutoCourt] = useState<(AutoAccept & { forTaps: CourtTap[] }) | null>(null);
  const [autoOpen, setAutoOpen] = useState(false);
  const [target, setTarget] = useState<Pt | null>(cornersFor("doubles")[0]);
  const [showPicker, setShowPicker] = useState(true);
  /** A court saved by an earlier session (re-read on every render, so it is true once startTracking saves one). */
  const hasLastCourt = useSyncExternalStore(noSubscribe, hasStoredCourt, () => false);
  const [detectorState, setDetectorState] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [paused, setPaused] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const [picker, setPicker] = useState<Pt | null>(null);
  const [recording, setRecording] = useState(false);
  const [download, setDownload] = useState<{ url: string; name: string } | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [saveState, setSaveState] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; code: string }>({ kind: "idle" });
  /** Size of the analysed picture (video or simulator), kept in step with the refs by the drawing loop. */
  const [videoSize, setVideoSize] = useState<Size | null>(null);
  /** Engine numbers shown in the UI, refreshed by the drawing loop about 4× a second. */
  const [live, setLive] = useState<Live>({ elapsed: 0, demoScore: null });
  const [demoOpts, setDemoOpts] = useState<DemoOpts>({ light: 1, noise: 2, shake: 0, sameShirts: true, sameShorts: false, crowdNoise: 0.3, lens: "wide" });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileObj = useRef<File | null>(null);
  const urlRef = useRef<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<ObjectDetector | null>(null);
  const pipeRef = useRef<Pipeline | null>(null);
  const srcRef = useRef<FrameSource | null>(null);
  const micRef = useRef<MicListener | null>(null);
  const simRef = useRef<MatchSim | null>(null);
  const simCanvas = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<ChunkRecorder | null>(null);
  const statsRef = useRef(new FrameStats());
  const throttleRef = useRef(new Throttle());
  /** Totals from before a resume (added to this part's numbers). */
  const carriedRef = useRef<CarriedTotals | null>(null);
  /** Upload resume: where to continue in the video. */
  const resumeAtRef = useRef(0);
  const lastAutosave = useRef(0);
  const [resumable, setResumable] = useState<Autosave | null>(null);
  const [paywallFor, setPaywallFor] = useState<"live" | "upload" | null>(null);
  const [buying, setBuying] = useState(false);
  const [shareTraining, setShareTraining] = useState(true);
  const passIdRef = useRef<number | null>(null);
  const [recNote, setRecNote] = useState<string | null>(null);
  const logoRef = useRef<HTMLImageElement | null>(null);
  const clock0 = useRef(0);
  const dragging = useRef<number | null>(null);
  const calTarget = useRef<Pt | null>(cornersFor("doubles")[0]);
  const pausedRef = useRef(false);
  useLayoutEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // The overlay wears the host's look (the club's colours, fonts and name), and holds still for less motion.
  const brandLine = host.brand?.line ?? host.visionName.toUpperCase();
  const logoUrl = host.brand?.logoUrl ?? null;
  const overlayLook = host.overlay;
  useLayoutEffect(() => {
    const still = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setOverlayTheme({ ...overlayLook, still });
    return () => setOverlayTheme();
  }, [overlayLook]);
  useEffect(() => {
    logoRef.current = null;
    if (!logoUrl) return;
    const img = new Image();
    img.src = logoUrl;
    img.onload = () => (logoRef.current = img);
  }, [logoUrl]);

  useEffect(() => {
    const saved = loadAutosave();
    // Only offer a match that belongs here (same challenge, or a free session).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the autosave in localStorage after mount; reading it during render would break SSR hydration
    if (saved && saved.challengeId === challengeId) setResumable(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickTarget = (p: Pt | null) => {
    calTarget.current = p;
    setTarget(p);
  };

  const dims = useCallback((): { w: number; h: number } | null => {
    if (mode === "demo" && simRef.current) return { w: simRef.current.W, h: simRef.current.H };
    const v = videoRef.current;
    return v?.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : null;
  }, [mode]);

  const syncSize = (d: Size | null) => setVideoSize((prev) => (sameSize(prev, d) ? prev : d));
  const videoW = videoSize?.w ?? 0;
  const videoH = videoSize?.h ?? 0;
  const auto = autoCourt && autoCourt.forTaps === taps ? autoCourt : null;
  const cam: CourtCamera | null = useMemo(() => {
    const fit = videoW ? fitCamera(taps, videoW, videoH, LENS_PRIOR[lens]) : null;
    // Taps made from a fitted model sit on it exactly: keep the model-to-paint error in the court-fit quality.
    return fit && auto ? { ...fit, rms: Math.max(fit.rms, auto.rms) } : fit;
  }, [taps, lens, videoW, videoH, auto]);
  const suspect = useMemo(() => (cam ? suspectTap(cam, taps, videoW) : null), [cam, taps, videoW]);

  const ensureDetector = useCallback(async () => {
    if (detectorRef.current) return detectorRef.current;
    setDetectorState("loading");
    try {
      detectorRef.current = await loadPersonDetector();
      setDetectorState("ready");
      return detectorRef.current;
    } catch (err) {
      console.error("[wolf-vision] detector", err);
      setDetectorState("failed");
      return null;
    }
  }, []);

  const slotNames = order.map((p) => names[p]);
  const slotColors = order.map((p) => PLAYER_COLORS[colorOf(p)]);

  const stopEverything = () => {
    micRef.current?.stop();
    micRef.current = null;
    setMicNote(null);
    if (recorderRef.current?.active) recorderRef.current.stop();
  };

  // ── Starting ──────────────────────────────────────────────────────────
  /** Opens a mode if a pass covers it, otherwise shows the paywall for it. */
  const gate = (kind: "live" | "upload", go: () => void) => {
    if (storeAccess === "update") return; // the update notice is showing
    if (payState === "free" || payState === "trial" || passes[kind]) {
      passIdRef.current = passes[kind]?.id ?? null;
      go();
    } else setPaywallFor(kind);
  };

  const buyPass = async (kind: "live" | "upload") => {
    if (!sells) return;
    setBuying(true);
    setError(null);
    try {
      const res = await transport("pass", {
        method: "POST",
        body: { kind, challengeId, returnTo: `${window.location.pathname}${window.location.search}` },
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; pass?: PassInfo; error?: string };
      if (data.url) {
        window.location.href = data.url; // Stripe Checkout; comes back with ?wv_paid=…
        return;
      }
      if (data.pass) {
        setPasses((p) => ({ ...p, [kind]: data.pass! }));
        setPaywallFor(null);
        setNotice(c.passReady(kind));
      } else setError(c.payFailed);
    } catch {
      setError(c.payFailed);
    }
    setBuying(false);
  };

  const chooseCamera = async () => {
    setError(null);
    setCameraProblem(null);
    setMode("camera");
    setStep("setup");
    try {
      const list = await listCameras();
      setCameras(list);
      setDeviceId(pickCamera(list, lens)?.deviceId ?? list[0]?.deviceId ?? "");
    } catch (e) {
      setCameraProblem(cameraProblemFor(e));
    }
  };

  // ── Resume after a crash / closed tab ───────────────────────────────────
  const resumeMatch = () => {
    const a = resumable;
    if (!a) return;
    carriedRef.current = a.totals;
    resumeAtRef.current = a.mode === "video" ? (a.videoTime ?? 0) : 0;
    setLens(a.lens);
    const resumedMode: GameMode = a.format ?? "doubles";
    if (!challengeId) setFreeMode(resumedMode);
    setOrder(a.order);
    setSound(a.sound);
    setTaps(a.taps);
    if (a.people?.length === playersIn(resumedMode) && !challengeId) setPeople(a.people);
    pickTarget(null);
    setResumable(null);
    setNotice(c.resumedNote(Math.round(a.totals.duration / 60)));
    if (a.mode === "camera") void chooseCamera();
    else {
      setNotice(c.resumeVideo);
      fileRef.current?.click();
    }
  };

  const discardResume = () => {
    clearAutosave();
    setResumable(null);
  };

  const chooseVideo = (file: File) => {
    setError(null);
    setCameraProblem(null);
    setMode("video");
    fileObj.current = file;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(file);
    const v = videoRef.current!;
    v.srcObject = null;
    v.src = urlRef.current;
    v.muted = true;
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(1, v.duration / 2);
      setStep("setup");
      syncSize(v.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : null);
    };
  };

  const startDemo = (opts: DemoOpts = demoOpts) => {
    stopEverything();
    setError(null);
    setMode("demo");
    const sim = new MatchSim({ w: 960, h: 540, seed: Math.floor(Math.random() * 1e6), mode: gameMode, ...opts });
    simRef.current = sim;
    const cv = document.createElement("canvas");
    cv.width = sim.W;
    cv.height = sim.H;
    simCanvas.current = cv;
    syncSize({ w: sim.W, h: sim.H });
    // Calibrated the way an assistant would: six taps, each a little off.
    const t6 = sim.taps(6);
    setTaps(t6);
    setLens(opts.lens);
    const camFit = fitCamera(t6, sim.W, sim.H, LENS_PRIOR[opts.lens])!;
    const engine = new MatchEngine({ cam: camFit, videoW: sim.W, videoH: sim.H, courtPoints: 6, lens: opts.lens, audioOn: true, mode: gameMode });
    const pipe = new Pipeline(engine, sim.W, sim.H, null);
    pipeRef.current = pipe;
    srcRef.current = { kind: "sim", sim, canvas: cv };
    setLive(liveNumbers(pipe, sim, true));
    setOrder(identityOrder(n));
    setSummary(null);
    setStep("track");
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- auto-starts the test scenario on mount (?demo=1): startDemo builds a canvas and a random simulator, which only exist in the browser
    if (demo && sandbox && !challengeId) startDemo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, sandbox]);

  const continueSetup = async () => {
    setError(null);
    if (mode === "camera") {
      try {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        const stream = await openCamera(deviceId || null, lens);
        streamRef.current = stream;
        const v = videoRef.current!;
        v.srcObject = stream;
        v.muted = true;
        await v.play();
      } catch (e) {
        return setCameraProblem(cameraProblemFor(e));
      }
    }
    ensureDetector();
    if (!taps.length) pickTarget(corners[0]);
    setStep("calibrate");
    window.setTimeout(() => syncSize(dims()), 300);
  };

  // ── Court ─────────────────────────────────────────────────────────────
  const toVideo = (ev: React.PointerEvent): { p: Pt; perPx: number } | null => {
    const canvas = canvasRef.current;
    const d = dims();
    if (!canvas || !d) return null;
    const rect = canvas.getBoundingClientRect();
    const ar = d.w / d.h;
    let w = rect.width, h = rect.height, ox = 0, oy = 0;
    if (w / h > ar) {
      w = h * ar;
      ox = (rect.width - w) / 2;
    } else {
      h = w / ar;
      oy = (rect.height - h) / 2;
    }
    const perPx = d.w / w;
    return { p: { x: (ev.clientX - rect.left - ox) * perPx, y: (ev.clientY - rect.top - oy) * perPx }, perPx };
  };

  const onPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const at = toVideo(ev);
    if (!at) return;
    if (step === "calibrate") {
      ev.currentTarget.setPointerCapture(ev.pointerId);
      const near = taps.findIndex((q) => Math.hypot(q.image.x - at.p.x, q.image.y - at.p.y) < 40 * at.perPx);
      if (near >= 0) {
        dragging.current = near;
        return;
      }
      const court = calTarget.current;
      if (!court) return;
      const next = [...taps.filter((q) => landmarkId(q.court) !== landmarkId(court)), { image: at.p, court }];
      setTaps(next);
      dragging.current = next.length - 1;
      const used = new Set(next.map((q) => landmarkId(q.court)));
      pickTarget(corners.find((p) => !used.has(landmarkId(p))) ?? null);
      return;
    }
    if (step === "track" && fixOpen) setPicker(at.p);
  };

  const onPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (step !== "calibrate" || dragging.current === null) return;
    const at = toVideo(ev);
    if (!at) return;
    const k = dragging.current;
    setTaps((t) => t.map((q, i) => (i === k ? { ...q, image: at.p } : q)));
  };

  const useLastCourt = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(COURT_KEY) ?? "null") as { taps: CourtTap[]; w: number; h: number; lens: LensPreset } | null;
      const d = dims();
      if (!saved || !d) return;
      const sx = d.w / saved.w, sy = d.h / saved.h;
      setTaps(saved.taps.map((q) => ({ court: q.court, image: { x: q.image.x * sx, y: q.image.y * sy } })));
      setLens(saved.lens);
      pickTarget(null);
    } catch {
      /* ignore */
    }
  };

  // ── Arena: only challenges with a phone set up show tracking ──────────
  const heartbeat = useCallback(
    (kind: "start" | "beat" | "end") => {
      if (!setup || mode === "demo") return;
      const v = pipeRef.current?.engine.view();
      transport("stats", {
        method: "PUT",
        body: {
          challengeId: setup.challengeId,
          kind,
          rallies: v?.rally?.total ?? 0,
          hits: v ? v.estimate.seen + v.estimate.predicted : 0,
          quality: Math.round((v?.quality.q ?? 0) * 100) / 100,
        },
      }).catch(() => {});
    },
    [setup, mode, transport],
  );

  // ── Tracking ──────────────────────────────────────────────────────────
  const startTracking = async () => {
    const d = dims();
    if (!cam || !d) return;
    try {
      // hasLastCourt re-reads the storage on the next render.
      localStorage.setItem(COURT_KEY, JSON.stringify({ taps, w: d.w, h: d.h, lens }));
    } catch {
      /* storage blocked */
    }
    // Paywall: this session uses the pass (a resume within 6 hours reuses it).
    if (payState !== "free" && payState !== "trial" && mode !== "demo") {
      const kind = mode === "camera" ? "live" : "upload";
      const id = passIdRef.current ?? passes[kind]?.id;
      const ok = id
        ? await transport("pass", { method: "PATCH", body: { passId: id } })
            .then((r) => r.ok || r.status === 503)
            .catch(() => false)
        : false;
      if (!ok) return setError(c.passNeeded);
    }
    const det = await ensureDetector();
    if (!det) return setError(c.modelFailed);
    // The shared AI model (improved by everyone's sessions); the bundled one if it cannot load in time.
    const shared = await Promise.race([
      transport("model")
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { model?: { weights?: CheckerWeights } } | null) => j?.model?.weights ?? undefined)
        .catch(() => undefined),
      new Promise<undefined>((r) => setTimeout(() => r(undefined), 2500)),
    ]);
    const engine = new MatchEngine({ cam, videoW: d.w, videoH: d.h, courtPoints: taps.length, lens, audioOn: sound, checker: shared, autoTrain: true, hfov: auto?.hfov || undefined, mode: gameMode });
    const pipe = new Pipeline(engine, d.w, d.h, det);
    pipe.realtime = mode === "camera";
    pipeRef.current = pipe;
    // AI pose layer: loads in the background; tracking starts without waiting for it.
    void import("./pose")
      .then(async ({ loadPose, PoseRunner }) => {
        const { softwareGpu } = await import("./detector");
        const model = await loadPose(!softwareGpu());
        if (pipeRef.current === pipe) pipe.pose = new PoseRunner(model);
      })
      .catch(() => {
        /* no pose layer: the motion swing detector still runs */
      });
    // Test environments only: lets the browser test harness read the engine.
    if (sandbox) (window as unknown as { __wolfVision?: Pipeline }).__wolfVision = pipe;
    const v = videoRef.current!;
    if (mode === "camera") {
      clock0.current = performance.now();
      const clock = () => (performance.now() - clock0.current) / 1000;
      srcRef.current = { kind: "video", video: v, clock };
      const track = streamRef.current?.getVideoTracks()[0];
      statsRef.current.cameraFps = track?.getSettings().frameRate ?? null;
      if (sound) {
        const mic = new MicListener();
        micRef.current = mic;
        setMicNote(null);
        void mic.start((o) => pipe.pushOnset(o), clock).then((res) => {
          // A late answer from a session that has since ended must not touch the current one.
          if (micRef.current !== mic) return;
          engine.setAudio(res.audio);
          // Video only: say so, and where to turn the microphone back on.
          const note = micNoteFor(res);
          setMicNote(note ? c[note] : null);
        });
      }
    } else {
      srcRef.current = { kind: "video", video: v, clock: () => v.currentTime };
      // A file with no (decodable) sound track: judge hits on the picture alone.
      const onsets = sound && fileObj.current ? await onsetsFromFile(fileObj.current) : null;
      if (onsets) pipe.setOfflineOnsets(onsets);
      engine.setAudio(!!onsets);
      v.currentTime = resumeAtRef.current;
      v.playbackRate = 1;
      await v.play().catch(() => {});
    }
    setLive(liveNumbers(pipe, simRef.current, mode === "demo"));
    setStep("track");
    heartbeat("start");
  };

  // Not a challenge: after the match, the stats go by email to the players
  // added by email (not registered). Once per result; "Try again" on failure.
  const emailStatsRef = useRef<(final: Summary, again?: boolean) => void>(() => {});
  const emailStats = (final: Summary, again = false) => {
    if (!setup && mode !== "demo" && people.some((p) => p.email)) {
      // Per player (Wolf 1–4), whichever slot they were tracked in.
      const players = people.map((p, i) => {
        const st = final.players[order.indexOf(i)];
        return {
          name: (p.placeholder ? en.player(i + 1) : p.name).slice(0, 60),
          team: teamOf(i),
          hits: st?.hits ?? 0,
          distance: Math.round((st?.distance ?? 0) * 10) / 10,
          topSpeed: Math.min(15, Math.round((st?.topSpeed ?? 0) * 10) / 10),
          ...(p.email ? { email: p.email } : {}),
        };
      });
      const key = JSON.stringify([Math.round(final.duration), players.map((p) => p.hits)]);
      if (again || key !== emailedRef.current) {
        emailedRef.current = key;
        setEmailState({ kind: "sending" });
        void transport("share", {
          method: "POST",
          keepalive: true,
          body: {
            // The two pairs by name ("Tim & Anna"), not "Pack A / B".
            teams: [0, 1].map((t) => players.slice(t * perTeam, t * perTeam + perTeam).map((p) => p.name.split(" ")[0]).join(" & ").slice(0, 60)),
            duration: Math.round(final.duration),
            rallies: final.rallies,
            longestRally: final.longestRally,
            avgRallyShots: final.avgRallyShots,
            fastestShotKmh: final.fastestShotKmh,
            players,
          },
        })
          .then(async (r) => {
            const j = (await r.json().catch(() => ({}))) as { sent?: string[]; failed?: string[] };
            if (r.ok && j.sent?.length) setEmailState({ kind: "sent", to: j.sent });
            else {
              emailedRef.current = "";
              setEmailState({ kind: "error", to: people.filter((p) => p.email).map((p) => p.email!) });
            }
          })
          .catch(() => {
            emailedRef.current = "";
            setEmailState({ kind: "error", to: people.filter((p) => p.email).map((p) => p.email!) });
          });
      }
    }
  };
  useLayoutEffect(() => {
    emailStatsRef.current = emailStats;
  });

  const finish = useCallback(() => {
    const e = pipeRef.current?.engine;
    if (!e) return;
    stopEverything();
    videoRef.current?.pause();
    const part = e.finish();
    // Auto-training: send this session's fine-tuned checker weights (numbers only, never video).
    if (shareTraining && e.checker && e.training.trained >= 200 && mode !== "demo" && mayShareTraining(payState, storeAccess)) {
      void transport("model", {
        method: "POST",
        keepalive: true,
        body: {
          kind: "checker",
          weights: e.checker.toJSON(),
          trained: e.training.trained,
          meta: { mode: mode === "camera" ? "live" : "upload", quality: part.quality, pos: e.training.pos, neg: e.training.neg },
        },
      }).catch(() => {});
    }
    const final = carriedRef.current ? totalsAsSummary(addTotals(carriedRef.current, part), part) : part;
    setSummary(final);
    emailStatsRef.current(final);
    clearAutosave();
    setSaveState({ kind: "idle" });
    setStep("summary");
    heartbeat("end");
  }, [heartbeat, shareTraining, mode, payState, storeAccess]);

  // Drawing + processing loop.
  useEffect(() => {
    if (step !== "track" && step !== "calibrate") return;
    let raf = 0;
    let lastVideoT = -1;
    let acc = 0;
    let lastNow = performance.now();
    let lastUi = 0;
    // Uploads: analysed frames per second of video, to slow playback on devices that can't keep up.
    let rateWall = performance.now();
    let rateVideo = -1;
    let rateSteps = 0;
    // Only newly presented video frames are analysed: the screen refreshes faster
    // than the camera (60–120 Hz vs 30 fps) and slowed uploads repeat frames, and a
    // repeated frame looks like "nothing moved" to the motion detectors.
    type VFCVideo = HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (h: number) => void;
    };
    const vfv = (srcRef.current?.kind === "video" ? srcRef.current.video : null) as VFCVideo | null;
    let vfSeq = 0;
    let vfMedia = 0;
    let vfDone = 0;
    let vfHandle = 0;
    const onFrame = (_n: number, meta: { mediaTime: number }) => {
      vfSeq++;
      vfMedia = meta.mediaTime;
      vfHandle = vfv!.requestVideoFrameCallback!(onFrame);
    };
    const hasVfc = !!vfv?.requestVideoFrameCallback;
    if (hasVfc) vfHandle = vfv!.requestVideoFrameCallback!(onFrame);
    let seenSize: Size | null | undefined;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const canvas = canvasRef.current;
      const d = dims();
      // The picture's size feeds the court fit (cam) rendered by the component.
      if (seenSize === undefined || !sameSize(seenSize, d)) {
        seenSize = d;
        syncSize(d);
      }
      if (!canvas || !d) return;
      const scale = Math.min(1, MAX_CANVAS / Math.max(d.w, d.h));
      const cw = Math.round(d.w * scale), ch = Math.round(d.h * scale);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext("2d")!;
      const pipe = pipeRef.current;
      const src = srcRef.current;
      const now = performance.now();
      if (step === "track" && pipe && src && !pausedRef.current) {
        if (src.kind === "sim") {
          acc += Math.min(0.1, (now - lastNow) / 1000);
          let n = 0;
          while (acc >= 1 / 30 && n < 2) {
            pipe.step(src, 0);
            acc -= 1 / 30;
            n++;
          }
        } else {
          const v = src.video;
          const t = hasVfc && !v.srcObject ? vfMedia : src.clock();
          const fresh = hasVfc && v === vfv ? vfSeq !== vfDone : t !== lastVideoT;
          if (v.readyState >= 2 && fresh) {
            lastVideoT = t;
            vfDone = vfSeq;
            const stats = statsRef.current;
            stats.frameDelivered(now);
            const r = pipe.step(src, t);
            stats.frameAnalysed(r.ms, r.detected, now);
            rateSteps++;
            if (v.srcObject) {
              // Live: when the phone falls behind (heat, a busy main thread), run the person
              // detector less often; motion analysis (shuttle, swings) keeps every frame.
              const snap = stats.snapshot(now);
              pipe.detectEvery = throttleRef.current.update(snap.workMs, 1000 / Math.max(10, snap.delivered), now);
            }
          }
          if (!v.srcObject) {
            // An upload is analysed at the same cadence on any device: when fewer
            // than ~24 frames per video second get through, play it slower.
            if (rateVideo < 0) rateVideo = t;
            if (now - rateWall > 1000 && t > rateVideo) {
              const perSec = rateSteps / (t - rateVideo);
              const want = perSec < 22 ? v.playbackRate * Math.max(0.5, perSec / 25) : perSec >= 24 ? v.playbackRate * 1.15 : v.playbackRate;
              const next = Math.min(1, Math.max(0.0625, want));
              if (Math.abs(next - v.playbackRate) > 0.01) v.playbackRate = next;
              rateWall = now;
              rateVideo = t;
              rateSteps = 0;
            }
            if (v.ended) finish();
          }
        }
      }
      lastNow = now;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (mode === "demo" && simCanvas.current) ctx.drawImage(simCanvas.current, 0, 0, cw, ch);
      else if (videoRef.current) ctx.drawImage(videoRef.current, 0, 0, cw, ch);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const e = pipe?.engine;
      if (step === "calibrate" || !e) {
        drawOverlay(ctx, d.w, d.h, {
          cam,
          t: now / 1000,
          players: [],
          rally: null,
          teams,
          mode: gameMode,
          shuttle: [],
          hits: [],
          quality: null,
          estimate: null,
          waiting: 0,
          calibration: { taps: taps.map((q) => q.image), selected: dragging.current ?? undefined },
          show: { hud: false, cards: false, players: false, map: false, system: false },
        });
        return;
      }
      const view = e.view();
      const rs = e.rallyStats(view.t);
      const players: OverlayPlayer[] = view.players.map((p, i) => ({
        name: slotNames[i],
        color: slotColors[i],
        team: teamOf(order[i]),
        pos: p.pos,
        box: p.box,
        conf: p.conf,
        tracked: p.tracked,
        hits: rs.hits[i],
        distance: rs.distance[i],
        topSpeed: rs.topSpeed[i],
        speed: p.speed,
      }));
      const nearIsPosting = teamOf(order[0]) === 0;
      // Singles: the court map names the two players; doubles: the two pairs.
      const teamLabels: [string, string] = n === 2 ? [names[0] ?? "", names[1] ?? ""] : teams;
      drawOverlay(ctx, d.w, d.h, {
        cam: e.camera,
        t: view.t,
        players,
        rally: view.rally,
        teams: nearIsPosting ? teamLabels : [teamLabels[1], teamLabels[0]],
        mode: gameMode,
        shuttle: view.shuttle,
        hits: view.hits,
        quality: view.quality,
        perf: (() => {
          const sn = statsRef.current.snapshot(now);
          return { camera: sn.cameraFps ?? (mode === "camera" ? sn.delivered : null), analysed: sn.analysed, detector: sn.detector, throttled: throttleRef.current.throttled, ai: aiLayers(pipe) };
        })(),
        estimate: view.estimate,
        waiting: view.waiting,
        logo: logoRef.current,
        brand: brandLine,
        show: { hud: true, cards: true, players: true, map: true, system: true },
      });
      if (now - lastUi > 250) {
        lastUi = now;
        setLive(liveNumbers(pipe, simRef.current, mode === "demo"));
      }
      // Autosave the running totals (resume after a crash, a locked phone or a closed tab).
      if (step === "track" && e && mode !== "demo" && now - lastAutosave.current > AUTOSAVE_EVERY_MS) {
        lastAutosave.current = now;
        saveAutosave({
          v: 1,
          savedAt: Date.now(),
          challengeId,
          mode: mode === "camera" ? "camera" : "video",
          lens,
          taps,
          order,
          format: gameMode,
          sound,
          totals: addTotals(carriedRef.current, e.snapshot()),
          videoTime: mode === "video" ? videoRef.current?.currentTime : undefined,
          videoName: mode === "video" ? fileObj.current?.name : undefined,
          people: setup ? undefined : people,
        });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      if (hasVfc) vfv!.cancelVideoFrameCallback?.(vfHandle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, mode, cam, taps, order, teams, people, lang, finish, gameMode]);

  useEffect(() => {
    if (step !== "track" || !setup || mode === "demo") return;
    const id = window.setInterval(() => heartbeat("beat"), HEARTBEAT_MS);
    return () => window.clearInterval(id);
  }, [step, setup, mode, heartbeat]);

  // Keep the screen awake while filming.
  useEffect(() => {
    if (mode !== "camera" || (step !== "track" && step !== "calibrate")) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => {
      lock?.release().catch(() => {});
    };
  }, [mode, step]);


  useEffect(
    () => () => {
      stopEverything();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
     
    [],
  );

  const togglePause = () => {
    const v = videoRef.current;
    if (mode === "video" && v) {
      if (paused) v.play().catch(() => {});
      else v.pause();
    }
    setPaused((p) => !p);
  };

  const toggleRecording = () => {
    if (recorderRef.current?.active) return recorderRef.current.stop();
    const canvas = canvasRef.current;
    const mime = pickMime();
    if (!canvas || !mime || !canvas.captureStream) return setError(c.unsupported);
    // Chunks go to the phone's storage as they are made (a whole match in memory crashes Safari).
    const rec = new ChunkRecorder(mime);
    recorderRef.current = rec;
    setRecNote(null);
    void rec.start(canvas.captureStream(30), (blob) => {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      setDownload({ url: URL.createObjectURL(blob), name: `wolf-vision-${stamp}.${mime.startsWith("video/mp4") ? "mp4" : "webm"}` });
      setRecording(false);
      if (rec.stoppedFor) setRecNote(rec.stoppedFor === "limit" ? c.recLimit : c.recStorage);
    });
    setRecording(true);
  };

  const save = async () => {
    if (!summary || !setup) return;
    setSaveState({ kind: "saving" });
    const ids = setup.teams.flatMap((t) => t.players.map((p) => p.id));
    // Engine slots → challenge players (posting pair, then accepting pair).
    const bySlot = (playerIndex: number) => summary.players[order.indexOf(playerIndex)];
    try {
      const res = await transport("stats", {
        method: "POST",
        body: {
          challengeId: setup.challengeId,
          mode: mode === "camera" ? "live" : "upload",
          duration: summary.duration,
          rallies: summary.rallies,
          longestRally: summary.longestRally,
          avgRallyShots: summary.avgRallyShots,
          fastestShotKmh: summary.fastestShotKmh,
          players: ids.map((id, j) => ({ playerId: id, hits: bySlot(j).hits, distance: bySlot(j).distance, topSpeed: bySlot(j).topSpeed })),
          auto: {
            quality: summary.quality,
            accepted: summary.breakdown.accepted,
            inferred: summary.breakdown.inferred,
            predicted: summary.breakdown.predicted,
            estimated: summary.estimate.estimated,
            plusMinus: summary.estimate.plusMinus,
          },
        },
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; stats?: SavedMatchStats };
      if (!res.ok) return setSaveState({ kind: "error", code: data.error ?? "server" });
      setExisting(data.stats ?? null);
      setSaveState({ kind: "saved" });
    } catch {
      setSaveState({ kind: "error", code: "server" });
    }
  };

  const newSession = () => {
    stopEverything();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.srcObject = null;
      v.removeAttribute("src");
      v.load();
    }
    pipeRef.current = null;
    srcRef.current = null;
    simRef.current = null;
    setLive(liveNumbers(null, null, false));
    syncSize(null);
    setMode(null);
    setStep("start");
    setCameraProblem(null);
    carriedRef.current = null;
    resumeAtRef.current = 0;
    clearAutosave();
    setTaps([]);
    pickTarget(corners[0]);
    setSummary(null);
    setDownload(null);
    setFixOpen(false);
    setPaused(false);
    setEmailState({ kind: "idle" });
    emailedRef.current = "";
  };

  // ── Leaving a session ─────────────────────────────────────────────────
  // Past the start screen Wolf Vision takes the whole page (the profile app's
  // top bar and tabs are hidden), so it has its own Exit. Leaving a session
  // that is under way asks first; so do the phone's back gesture and, while
  // it is running or paid for, reloading or closing the tab.
  const inSession = step !== "start";
  const paid = payState === "ready";
  const unsavedChallenge = step === "summary" && Boolean(setup) && mode !== "demo" && saveState.kind !== "saved";
  const running = mode !== "demo" && (step === "calibrate" || step === "track" || unsavedChallenge || (paid && inSession));
  const [exitAsk, setExitAsk] = useState(false);
  useHostFocus(embedded && inSession);

  const exitSession = () => {
    setExitAsk(false);
    // Leaving mid-match keeps the numbers so far, offered as "Resume match".
    const e = pipeRef.current?.engine;
    const keep: Autosave | null =
      step === "track" && e && mode !== "demo"
        ? {
            v: 1,
            savedAt: Date.now(),
            challengeId,
            mode: mode === "camera" ? "camera" : "video",
            lens,
            taps,
            order,
            format: gameMode,
            sound,
            totals: addTotals(carriedRef.current, e.snapshot()),
            videoTime: mode === "video" ? videoRef.current?.currentTime : undefined,
            videoName: mode === "video" ? fileObj.current?.name : undefined,
            people: setup ? undefined : people,
          }
        : null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (step === "track") heartbeat("end");
    newSession();
    if (keep) {
      saveAutosave(keep);
      setResumable(keep);
    }
    window.scrollTo(0, 0);
  };
  const askExit = () => (running ? setExitAsk(true) : exitSession());
  const exitRef = useRef({ running, exit: exitSession });
  useLayoutEffect(() => {
    exitRef.current = { running, exit: exitSession };
  });

  // The back gesture / button: one history entry for the session, so going
  // back returns to the start screen (asking first if the session is under way).
  useEffect(() => {
    if (!inSession) return;
    window.scrollTo(0, 0);
    window.history.pushState({ wvSession: true }, "");
    const onPop = (ev: PopStateEvent) => {
      if ((ev.state as { wvSession?: boolean } | null)?.wvSession) return; // still inside the session
      if (exitRef.current.running) {
        window.history.pushState({ wvSession: true }, "");
        setExitAsk(true);
      } else exitRef.current.exit();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Left with Exit: drop the session's history entry again.
      if ((window.history.state as { wvSession?: boolean } | null)?.wvSession) window.history.back();
    };
  }, [inSession]);

  // Reload / close tab: the browser's own "Leave site?" dialog (the only one a page may show then).
  useEffect(() => {
    if (!running) return;
    const onLeave = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [running]);

  useEffect(() => {
    if (!exitAsk) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExitAsk(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exitAsk]);

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2200);
  };

  // ── Test scenario: accuracy against the simulator's ground truth (computed by the drawing loop) ──
  const demoScore = mode === "demo" ? live.demoScore : null;

  const elapsed = live.elapsed;
  const banner =
    step === "calibrate"
      ? cam
        ? c.calCheck
        : target
          ? c.calTap(taps.length + 1, describePoint(target, lang, gameMode))
          : c.calMore
      : step === "track"
        ? notice ?? (fixOpen ? c.fixHint : detectorState === "loading" ? c.model : null)
        : null;
  const blocked = Boolean(challengeId) && !setup;
  /** A free session: Wolf 2–4 can be chosen (Wolf 1 is the signed-in player). */
  const canChoose = (i: number) => !challengeId && !(i === 0 && me);
  const PlayerChip = ({ slot }: { slot: number }) => {
    const i = order[slot];
    const p = people[i];
    const inner = (
      <>
        <WolfAvatar wolf={{ name: names[i], avatarUrl: p.avatarUrl }} color={slotColors[slot]} size={36} />
        <span className={s.posText}>
          <small>
            {n === 2 ? (slot === 0 ? c.singlesNear : c.singlesFar) : slot === 0 || slot === 2 ? c.left : c.right}
            {i === 0 && me && !challengeId ? ` · ${c.you}` : ""}
          </small>
          <b>{names[i]}</b>
          {p.email ? <em>✉ {c.byEmail}</em> : null}
        </span>
      </>
    );
    return canChoose(i) ? (
      <button type="button" className={`${s.posName} ${s.posPick}`} style={{ borderColor: slotColors[slot] }} onClick={() => setChoosing(i)} data-testid={`wolf-${i + 1}`}>
        {inner}
        <span className={s.posEdit} aria-hidden="true">
          {p.placeholder ? "+" : "✎"}
        </span>
      </button>
    ) : (
      <span className={s.posName} style={{ borderColor: slotColors[slot] }} data-testid={`wolf-${i + 1}`}>
        {inner}
      </span>
    );
  };
  /** A session that isn't a challenge chooses doubles or singles (a challenge's teams say which). */
  const chooseFormat = (m: GameMode) => {
    if (m === gameMode) return;
    setFreeMode(m);
    setPeople((ps) => resizePeople(ps, m));
    setOrder(identityOrder(playersIn(m)));
    setTaps([]);
    pickTarget(cornersFor(m)[0]);
  };
  const swap = (a: number, b: number) => setOrder((o) => o.map((v, i) => (i === a ? o[b] : i === b ? o[a] : v)));

  // Inside the app's own <main> a second one would be a nested landmark.
  const Body = embedded ? "div" : "main";

  return (
    <div className={`${s.page} ${embedded ? (inSession ? s.focus : s.embedded) : ""}`}>
      <header className={s.top}>
        {inSession ? (
          <button type="button" className={s.exitBtn} onClick={askExit} data-testid="wv-exit">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
            {c.exit}
          </button>
        ) : null}
        <h1>
          {c.title}
          {isTrial() ? <span className={s.betaBadge} data-testid="beta-badge">{c.beta}</span> : null}
          <small>{c.sub}</small>
        </h1>
        {challengeId && !inSession ? <a href={links.arena}>{c.back}</a> : null}
        {setLang ? (
          <button className={s.langBtn} onClick={() => setLang(lang === "en" ? "vi" : "en")} type="button">
            {lang === "en" ? "VI" : "EN"}
          </button>
        ) : null}
      </header>

      <Body className={s.body}>
        {/* Always mounted: "Analyse a video instead" on the camera screen opens it too. */}
        <input
          ref={fileRef}
          type="file"
          accept="video/*"
          hidden
          data-testid="video-file"
          onChange={(ev) => {
            const f = ev.target.files?.[0];
            if (f) chooseVideo(f);
            ev.target.value = "";
          }}
        />
        {error ? (
          <div className={s.error} role="alert">
            {error}
          </div>
        ) : null}

        {step === "start" ? (
          <>
            {setupError === "signed_out" ? (
              <div className={s.notice}>
                {c.signIn}{" "}
                <a href={links.signIn(`${links.tracker}?challenge=${challengeId}`)} style={{ color: "inherit", fontWeight: 700 }}>
                  {c.signInBtn}
                </a>
              </div>
            ) : setupError ? (
              <div className={s.error}>{setupError === "not_found" ? c.notFound : c.loadFailed}</div>
            ) : null}
            {existing ? <div className={s.notice}>{c.savedBefore(existing.recordedBy.name)}</div> : null}
            {setup ? (
              <section className={s.matchup}>
                {setup.teams.map((team, ti) => (
                  <div className={`${s.team} ${ti === 0 ? s.teamCoral : s.teamTeal}`} key={ti}>
                    <b>{team.name}</b>
                    {team.players.map((p, pi) => (
                      <span key={p.id}>
                        <i className={s.dot} style={{ background: PLAYER_COLORS[colorOf(ti * perTeam + pi)], color: PLAYER_COLORS[colorOf(ti * perTeam + pi)] }} />
                        {p.name}
                      </span>
                    ))}
                  </div>
                ))}
                <span className={s.vs}>{c.vs}</span>
              </section>
            ) : null}
            {resumable ? (
              <section className={s.card} data-testid="resume-card">
                <h2>{c.resumeTitle}</h2>
                <p>{c.resumeText(Math.max(1, Math.round(resumable.totals.duration / 60)), new Date(resumable.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</p>
                <div className={s.row}>
                  <button className={s.btn} type="button" onClick={resumeMatch} data-testid="resume">
                    {c.resumeMatch}
                  </button>
                  <button className={s.btnGhost} type="button" onClick={discardResume}>
                    {c.discard}
                  </button>
                </div>
              </section>
            ) : null}
            {payState === "trial" ? (
              <section className={s.trial} data-testid="trial-banner">
                <div className={s.trialRibbon}>{c.freeNow}</div>
                <div>
                  <h2>{c.trialTitle}</h2>
                  <p>{c.trialText}</p>
                  <p className={s.trialAfter}>
                    <b>{c.trialDays(trialDaysLeft())}</b>
                    {sells ? <> · {c.trialAfter}</> : null}
                  </p>
                </div>
              </section>
            ) : null}
            {storeAccess === "update" ? (
              <p className={s.notice} role="status" data-testid="vision-updating">
                {VISION_STORE_UPDATING[lang]}
              </p>
            ) : null}
            {!challengeId ? (
              <section className={s.card} data-testid="format-card">
                <div className={s.label}>{c.formatLabel}</div>
                <div className={s.seg} role="group" aria-label={c.formatLabel}>
                  {(["doubles", "singles"] as const).map((m) => (
                    <button key={m} type="button" aria-pressed={gameMode === m} onClick={() => chooseFormat(m)} data-testid={`format-${m}`}>
                      {m === "doubles" ? c.formatDoubles : c.formatSingles}
                    </button>
                  ))}
                </div>
                <p className={s.hint}>{c.formatHint}</p>
              </section>
            ) : null}
            <div className={s.modes}>
              <button className={s.mode} type="button" onClick={() => gate("live", () => void chooseCamera())} disabled={blocked || !phone || storeAccess === "update"} data-testid="mode-camera">
                <strong><span aria-hidden="true">📱 </span>{c.cameraTitle}</strong>
                <small>{phone ? c.cameraSub : c.cameraOnlyPhone}</small>
                {payState === "trial" ? (
                  <span className={s.freeChipRow}>
                    <span className={s.freeChip}>{c.freeNow}</span>
                    {sells ? <span className={s.freeThen}>{c.trialThen(c.priceLive)}</span> : null}
                  </span>
                ) : (
                  <span className={s.price}>{passes.live ? c.passReady("live") : sells ? c.priceLive : ""}</span>
                )}
              </button>
              <button className={s.mode} type="button" onClick={() => gate("upload", () => fileRef.current?.click())} disabled={blocked || storeAccess === "update"} data-testid="mode-video">
                <strong><span aria-hidden="true">🎞️ </span>{c.videoTitle}</strong>
                <small>{c.videoSub}</small>
                {payState === "trial" ? (
                  <span className={s.freeChipRow}>
                    <span className={s.freeChip}>{c.freeNow}</span>
                    {sells ? <span className={s.freeThen}>{c.trialThen(c.priceUpload)}</span> : null}
                  </span>
                ) : (
                  <span className={s.price}>{passes.upload ? c.passReady("upload") : sells ? c.priceUpload : ""}</span>
                )}
              </button>
              {sandbox ? (
                <button className={`${s.mode} ${s.modeDemo}`} type="button" onClick={() => startDemo()} data-testid="demo">
                  <strong><span aria-hidden="true">🧪 </span>{c.demoTitle}</strong>
                  <small>{c.demoSub}</small>
                </button>
              ) : null}
            </div>
            {paywallFor ? (
              <section className={`${s.card} ${s.paywall}`} data-testid="paywall">
                <span className={s.aiBadge}>✦ {c.aiBadge}</span>
                <h2>{c.payTitle(paywallFor)}</h2>
                {sells ? <p>{c.payText(paywallFor)}</p> : null}
                <p className={s.muted}>{c.aiLayers}</p>
                {!sells ? (
                  <div className={s.row}>
                    <p className={s.notice} role="status" data-testid="pass-not-in-app">{c.payNotInApp}</p>
                    <button className={s.btnGhost} type="button" onClick={() => setPaywallFor(null)}>
                      {c.cancel}
                    </button>
                  </div>
                ) : payState === "signed_out" ? (
                  <div className={s.notice}>
                    {c.paySignIn}{" "}
                    <a href={links.signIn(`${links.tracker}${challengeId ? `?challenge=${challengeId}` : ""}`)} style={{ color: "inherit", fontWeight: 700 }}>
                      {c.signInBtn}
                    </a>
                  </div>
                ) : (
                  <div className={s.row}>
                    <button className={s.btn} type="button" disabled={buying || payState === "loading"} onClick={() => void buyPass(paywallFor)} data-testid="buy-pass">
                      {buying ? c.payWorking : c.payBtn(paywallFor)}
                    </button>
                    <button className={s.btnGhost} type="button" onClick={() => setPaywallFor(null)}>
                      {c.cancel}
                    </button>
                    {testMode ? <span className={s.hint}>{c.payTest}</span> : null}
                  </div>
                )}
              </section>
            ) : null}
            <section className={`${s.card} ${s.train}`} data-testid="wv-train">
              <div>
                <h2>✦ {c.trainTitle}</h2>
                <p>{c.trainText}</p>
              </div>
              <a className={s.btn} href={links.label} data-testid="wv-train-link">
                {c.trainBtn} →
              </a>
            </section>
            <section className={`${s.card} ${s.hero}`} data-testid="wv-about">
              <span className={s.aiBadge} data-testid="ai-badge">✦ {c.aiBadge}</span>
              <p>{c.intro}</p>
              <p className={s.muted}>{c.aiLayers}</p>
              <p className={s.muted}>{c.privacy}</p>
            </section>
          </>
        ) : null}

        {step === "setup" && cameraProblem ? (
          <section className={`${s.card} ${s.blocked}`} data-testid="camera-problem" data-problem={cameraProblem}>
            <svg className={s.blockedIcon} viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 2l20 20" />
              <path d="M9.5 5h5l1.5 2H19a2 2 0 0 1 2 2v7M16 19H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1" />
              <path d="M9.9 9.9a3.5 3.5 0 0 0 4.2 4.2" />
            </svg>
            <div role="alert">
              <h2>{cameraProblem === "denied" ? c.cameraDeniedTitle : c.cameraFailedTitle}</h2>
              <p>{cameraProblem === "denied" ? (storeAccess ? c.cameraDeniedApp : c.cameraDeniedWeb) : c.cameraFailed}</p>
            </div>
            <div className={s.row}>
              <button className={s.btn} type="button" onClick={() => void chooseCamera()} data-testid="camera-retry">
                {c.tryAgain}
              </button>
              <button className={s.btnGhost} type="button" onClick={() => gate("upload", () => fileRef.current?.click())} disabled={storeAccess === "update"} data-testid="camera-use-video">
                {c.cameraUseVideo}
              </button>
            </div>
          </section>
        ) : null}

        {step === "setup" && !cameraProblem ? (
          <section className={s.card}>
            <h2>{c.setupTitle}</h2>
            <div className={s.setupGrid}>
              <div>
                <div className={s.label}>{c.lens}</div>
                <div className={s.seg} role="group">
                  {(["wide", "ultrawide"] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      aria-pressed={lens === l}
                      onClick={() => {
                        setLens(l);
                        const pick = pickCamera(cameras, l);
                        if (pick) setDeviceId(pick.deviceId);
                      }}
                    >
                      {l === "wide" ? c.lensWide : c.lensUltra}
                    </button>
                  ))}
                </div>
                <p className={s.hint}>{c.lensHint}</p>
                {mode === "camera" ? (
                  <label className={s.field}>
                    {c.cameraPick}
                    <select value={deviceId} onChange={(ev) => setDeviceId(ev.target.value)}>
                      {cameras.map((cm) => (
                        <option key={cm.deviceId} value={cm.deviceId}>
                          {cm.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className={s.check}>
                  <input type="checkbox" checked={sound} onChange={(ev) => setSound(ev.target.checked)} />
                  {mode === "camera" ? c.sound : c.soundVideo}
                </label>
                <p className={s.hint}>{c.soundHint}</p>
                <label className={s.check}>
                  <input type="checkbox" checked={shareTraining} onChange={(e) => setShareTraining(e.target.checked)} data-testid="share-training" /> {c.shareTraining}
                </label>
              </div>
              <div>
                <div className={s.label}>{c.positions}</div>
                <div className={s.positions}>
                  <div className={s.posRow}>
                    <span className={s.posSide}>{c.far}</span>
                    {(n === 2 ? [1] : [2, 3]).map((slot) => (
                      <PlayerChip key={slot} slot={slot} />
                    ))}
                    {n === 4 ? (
                      <button type="button" className={`${s.btnGhost} ${s.swapBtn}`} onClick={() => swap(2, 3)} aria-label={c.swapPartners}>
                        ⇄ <span className={s.swapLabel}>{c.swapPartners}</span>
                      </button>
                    ) : null}
                  </div>
                  <div className={s.netLine} />
                  <div className={s.posRow}>
                    <span className={s.posSide}>{c.near}</span>
                    {(n === 2 ? [0] : [0, 1]).map((slot) => (
                      <PlayerChip key={slot} slot={slot} />
                    ))}
                    {n === 4 ? (
                      <button type="button" className={`${s.btnGhost} ${s.swapBtn}`} onClick={() => swap(0, 1)} aria-label={c.swapPartners}>
                        ⇄ <span className={s.swapLabel}>{c.swapPartners}</span>
                      </button>
                    ) : null}
                  </div>
                  <div className={s.posCam}>📷</div>
                </div>
                <button type="button" className={s.btnGhost} onClick={() => setOrder((o) => (n === 2 ? [o[1], o[0]] : [o[2], o[3], o[0], o[1]]))}>
                  ⇅ {c.swapEnds}
                </button>
                <p className={s.hint}>{challengeId ? c.positionsChallenge : n === 2 ? c.positionsSingles : c.positionsFree}</p>
              </div>
            </div>
            <div className={s.row} style={{ justifyContent: "flex-end" }}>
              <button className={s.btn} type="button" onClick={continueSetup}>
                {c.continue}
              </button>
            </div>
          </section>
        ) : null}

        {/* The stage stays mounted so the video element keeps playing. */}
        <div className={s.stage} ref={stageRef} hidden={step === "start" || step === "setup" || step === "summary"}>
          <canvas
            ref={canvasRef}
            data-testid="stage"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => (dragging.current = null)}
            onPointerCancel={() => (dragging.current = null)}
          />
          <video ref={videoRef} className={s.hiddenVideo} playsInline muted preload="auto" />
          {banner ? <div className={s.banner}>{banner}</div> : null}
          {micNote && step === "track" ? (
            <div className={s.micNote} role="status" data-testid="mic-note">
              {micNote}
            </div>
          ) : null}
          {step === "calibrate" ? (
            showPicker ? (
              <div className={s.pickerOverlay}>
                {/* Beside the diagram, never on it: a corner of the court sits in each corner of the drawing. */}
                <button type="button" className={s.pickerHide} onClick={() => setShowPicker(false)} aria-label={c.hideDiagram} data-testid="picker-hide">
                  ×
                </button>
                <CourtPicker taps={taps} target={target} onPick={pickTarget} compact mode={gameMode} />
              </div>
            ) : (
              <button type="button" className={s.pickerShow} onClick={() => setShowPicker(true)}>
                {c.showDiagram}
              </button>
            )
          ) : null}
          {autoOpen && step === "calibrate" ? (
            <Suspense fallback={null}>
              <CourtAutoDetect
                video={videoRef.current}
                lang={lang}
                lens={lens}
                onClose={() => setAutoOpen(false)}
                onAccept={(a) => {
                  setLens(a.lens);
                  setTaps(a.taps);
                  setAutoCourt({ ...a, forTaps: a.taps });
                  setAutoOpen(false);
                }}
              />
            </Suspense>
          ) : null}
          {recording ? (
            <div className={s.rec}>
              <i /> REC
            </div>
          ) : null}
        </div>

        {step === "calibrate" ? (
          <>
            <div className={s.toolbar}>
              <div className={s.row}>
                <button
                  className={s.btnGhost}
                  type="button"
                  disabled={!taps.length}
                  onClick={() => {
                    const last = taps[taps.length - 1];
                    setTaps((t) => t.slice(0, -1));
                    if (last) pickTarget(last.court);
                  }}
                >
                  {c.undo}
                </button>
                <button
                  className={s.btnGhost}
                  type="button"
                  onClick={() => {
                    setTaps([]);
                    pickTarget(corners[0]);
                  }}
                >
                  {c.reset}
                </button>
                {mode !== "demo" ? (
                  <button className={s.btnGhost} type="button" onClick={() => setAutoOpen(true)} data-testid="court-auto-open">
                    {lang === "vi" ? "Tự tìm sân" : "Find the court for me"}
                  </button>
                ) : null}
                {hasLastCourt ? (
                  <button className={s.btnGhost} type="button" onClick={useLastCourt}>
                    {c.lastCourt}
                  </button>
                ) : null}
                {cam ? <span className={s.hint}>{c.calQuality((cam.rms * 1920) / Math.max(1, videoW), cam.lens.lambda)}</span> : null}
                {suspect ? (
                  <span className={s.warn} role="status" data-testid="cal-suspect">
                    {c.calSuspect(suspect.index + 1, describePoint(taps[suspect.index].court, lang, gameMode))}
                  </span>
                ) : null}
              </div>
              <button className={s.btn} type="button" disabled={!cam || detectorState === "loading"} onClick={startTracking}>
                {detectorState === "loading" ? c.model : c.start}
              </button>
            </div>
            <section className={s.card}>
              <h2>{c.calTitle}</h2>
              <p>{c.calHelp}</p>
            </section>
          </>
        ) : null}

        {step === "track" ? (
          <>
            <div className={s.toolbar}>
              <div className={s.statusPill}>
                <i />
                {c.tracking} · {formatClock(elapsed).slice(0, 5)}
              </div>
              <div className={s.row}>
                {mode !== "camera" ? (
                  <button className={s.btnGhost} type="button" onClick={togglePause}>
                    {paused ? `▶ ${c.resume}` : `⏸ ${c.pause}`}
                  </button>
                ) : null}
                <button className={recording ? s.btnDanger : s.btnGhost} type="button" onClick={toggleRecording}>
                  {recording ? `⏹ ${c.stopRec}` : `⏺ ${c.record}`}
                </button>
                <button className={s.btnGhost} type="button" aria-pressed={fixOpen} onClick={() => setFixOpen((x) => !x)}>
                  🛠 {c.fix}
                </button>
                <button className={s.btnGhost} type="button" onClick={toggleFullscreen}>
                  ⛶ {c.fullscreen}
                </button>
                <button className={s.btn} type="button" onClick={finish}>
                  {c.endGame}
                </button>
              </div>
            </div>
            {fixOpen ? (
              <section className={s.card}>
                <div className={s.row}>
                  <button
                    className={s.btnGhost}
                    type="button"
                    onClick={() => {
                      const e = pipeRef.current?.engine;
                      const last = e?.fusion.hits[e.fusion.hits.length - 1];
                      if (e && last) e.removeHit(last.t);
                    }}
                  >
                    ↶ {c.removeLast}
                  </button>
                  <span className={s.hint}>{c.addHitFor}</span>
                  {slotNames.map((n, i) => (
                    <button
                      key={i}
                      type="button"
                      className={s.chip}
                      style={{ borderColor: slotColors[i] }}
                      onClick={() => {
                        const e = pipeRef.current?.engine;
                        if (e) e.addHit(e.view().t, i);
                      }}
                    >
                      {n.split(" ")[0]}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {mode === "demo" ? (
              <section className={s.card}>
                <div className={s.demoGrid}>
                  <div>
                    <h2>{c.demoControls}</h2>
                    {(
                      [
                        ["light", c.light, 0.3, 1, 0.05],
                        ["shake", c.shake, 0, 4, 0.5],
                        ["noise", c.noise, 0, 10, 1],
                        ["crowdNoise", c.crowd, 0, 2, 0.1],
                      ] as const
                    ).map(([k, label, min, max, st]) => (
                      <label key={k} className={s.slider}>
                        <span>
                          {label} <b>{demoOpts[k]}</b>
                        </span>
                        <input type="range" min={min} max={max} step={st} value={demoOpts[k]} onChange={(ev) => setDemoOpts((o) => ({ ...o, [k]: Number(ev.target.value) }))} />
                      </label>
                    ))}
                    <div className={s.seg} role="group">
                      {(["wide", "ultrawide"] as const).map((l) => (
                        <button key={l} type="button" aria-pressed={demoOpts.lens === l} onClick={() => setDemoOpts((o) => ({ ...o, lens: l }))}>
                          {l === "wide" ? c.lensWide : c.lensUltra}
                        </button>
                      ))}
                    </div>
                    <label className={s.check}>
                      <input type="checkbox" checked={demoOpts.sameShirts} onChange={(ev) => setDemoOpts((o) => ({ ...o, sameShirts: ev.target.checked }))} />
                      {c.sameShirts}
                    </label>
                    <label className={s.check}>
                      <input type="checkbox" checked={demoOpts.sameShorts} onChange={(ev) => setDemoOpts((o) => ({ ...o, sameShorts: ev.target.checked }))} />
                      {c.sameShorts}
                    </label>
                    <button className={s.btn} type="button" onClick={() => startDemo(demoOpts)} data-testid="demo-restart">
                      ↻ {c.restart}
                    </button>
                  </div>
                  <div>
                    <h2>{c.accuracy}</h2>
                    {demoScore ? (
                      <div className={s.kpis} data-testid="demo-accuracy">
                        <div className={s.kpi}>
                          <b>{demoScore.truth}</b>
                          <span>{c.truthHits}</span>
                        </div>
                        <div className={s.kpi}>
                          <b>{Math.round(demoScore.precision * 100)}%</b>
                          <span>{c.precision}</span>
                        </div>
                        <div className={s.kpi}>
                          <b>{Math.round(demoScore.recall * 100)}%</b>
                          <span>{c.recall}</span>
                        </div>
                        <div className={s.kpi}>
                          <b>{Math.round(demoScore.attribution * 100)}%</b>
                          <span>{c.hitter}</span>
                        </div>
                        <div className={s.kpi}>
                          <b>{Math.round(demoScore.side * 100)}%</b>
                          <span>{c.side}</span>
                        </div>
                        <div className={s.kpi}>
                          <b>{demoScore.identity === null ? "–" : `${Math.round(demoScore.identity * 100)}%`}</b>
                          <span>{c.identity}</span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
            ) : null}
            {download ? (
              <div className={s.ok}>
                {c.recordingReady}:{" "}
                <a href={download.url} download={download.name} style={{ color: "inherit", fontWeight: 700 }}>
                  {c.download}
                </a>
              </div>
            ) : null}
            {recNote ? <div className={s.notice}>{recNote}</div> : null}
          </>
        ) : null}

        {step === "summary" && summary ? (
          <section className={s.card}>
            <h2>{c.summaryTitle}</h2>
            <div className={s.kpis}>
              <div className={s.kpi}>
                <b>{formatClock(summary.duration).slice(0, 5)}</b>
                <span>{c.duration}</span>
              </div>
              <div className={s.kpi}>
                <b>{summary.rallies}</b>
                <span>{c.rallies}</span>
              </div>
              <div className={s.kpi}>
                <b>{summary.longestRally}</b>
                <span>{c.longest}</span>
              </div>
              <div className={s.kpi}>
                <b>{summary.avgRallyShots}</b>
                <span>{c.avgRally}</span>
              </div>
              <div className={s.kpi}>
                <b>{summary.fastestShotKmh != null ? `${summary.fastestShotKmh} km/h` : "–"}</b>
                <span>{c.fastest}</span>
              </div>
            </div>
            <table className={s.table}>
              <thead>
                <tr>
                  <th />
                  <th>{c.hits}</th>
                  <th>{c.distance}</th>
                  <th>{c.topSpeed}</th>
                </tr>
              </thead>
              <tbody>
                {summary.players.map((p, i) => (
                  <tr key={i}>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <WolfAvatar wolf={{ name: slotNames[i], avatarUrl: people[order[i]]?.avatarUrl }} color={slotColors[i]} size={26} />
                        {slotNames[i]}
                      </span>
                    </td>
                    <td>{p.hits}</td>
                    <td>{p.distance.toFixed(1)} m</td>
                    <td>{p.topSpeed.toFixed(1)} m/s</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={s.hint} style={{ marginTop: 12 }}>
              {c.breakdown(summary.breakdown.accepted, summary.breakdown.inferred, summary.breakdown.predicted)} ·{" "}
              {c.estimate(summary.estimate.estimated, summary.estimate.plusMinus, summary.quality)}
            </p>
            <p className={s.hint}>{c.formula}</p>
            {payState === "trial" && mode !== "demo" ? <p className={s.trialNote}>✦ {c.trialSummary}</p> : null}
            {saveState.kind === "saved" ? <div className={s.ok}>{c.saved}</div> : null}
            {emailState.kind === "sending" ? <div className={s.notice}>{c.emailing}</div> : null}
            {emailState.kind === "sent" ? (
              <div className={s.ok} data-testid="stats-emailed">
                ✉ {c.emailed(emailState.to.join(", "))}
              </div>
            ) : null}
            {emailState.kind === "error" ? (
              <div className={s.error}>
                {c.emailFailed(emailState.to.join(", "))}{" "}
                <button type="button" className={s.linkBtn} onClick={() => summary && emailStatsRef.current(summary, true)}>
                  {c.tryAgain}
                </button>
              </div>
            ) : null}
            {saveState.kind === "error" ? <div className={s.error}>{c.saveFailed(saveState.code)}</div> : null}
            {mode === "demo" ? <div className={s.notice}>{c.demoNotSaved}</div> : null}
            <div className={s.row} style={{ marginTop: 12 }}>
              {setup && mode !== "demo" ? (
                <button className={s.btn} type="button" onClick={save} disabled={saveState.kind === "saving"}>
                  {saveState.kind === "saving" ? c.saving : c.save}
                </button>
              ) : null}
              {download ? (
                <a className={s.btnGhost} href={download.url} download={download.name} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
                  {c.download}
                </a>
              ) : null}
              <button
                className={s.btnGhost}
                type="button"
                onClick={() => {
                  setStep("track");
                  if (mode === "video") videoRef.current?.play().catch(() => {});
                }}
              >
                {c.backToTracking}
              </button>
              <button
                className={s.btnGhost}
                type="button"
                onClick={() => (mode === "demo" || saveState.kind === "saved" ? newSession() : setExitAsk(true))}
              >
                {c.newSession}
              </button>
              {setup && saveState.kind === "saved" ? (
                <a className={s.btnGhost} href={links.arena} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
                  {c.back}
                </a>
              ) : null}
            </div>
          </section>
        ) : null}
      </Body>

      {choosing !== null ? (
        <WolfPicker
          index={choosing}
          color={PLAYER_COLORS[colorOf(choosing)]}
          people={people}
          copy={c}
          onClose={() => setChoosing(null)}
          onPick={(w) => {
            const i = choosing;
            setPeople((ps) => ps.map((p, k) => (k === i ? (w ?? { name: "", placeholder: true }) : p)));
            setChoosing(null);
          }}
        />
      ) : null}

      {exitAsk ? (
        <div className={s.picker} onClick={() => setExitAsk(false)}>
          <div className={s.pickerSheet} onClick={(ev) => ev.stopPropagation()} role="alertdialog" aria-modal="true" aria-labelledby="wv-exit-title" data-testid="exit-modal">
            <h3 id="wv-exit-title">{c.exitTitle}</h3>
            <p className={s.modalText}>
              {step === "track" ? c.exitTracking : unsavedChallenge ? c.exitUnsaved : step === "summary" ? c.leaveWarn : c.exitSetup}
            </p>
            {paid && mode !== "demo" ? <p className={s.modalText}>{c.exitPaid}</p> : null}
            <div className={s.modalActions}>
              <button className={s.btnGhost} type="button" onClick={() => setExitAsk(false)} autoFocus>
                {c.exitStay}
              </button>
              <button className={s.btnDanger} type="button" onClick={exitSession} data-testid="exit-confirm">
                {c.exitConfirm}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {picker ? (
        <div className={s.picker} onClick={() => setPicker(null)}>
          <div className={s.pickerSheet} onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label={c.whoIsThis}>
            <h3>{c.whoIsThis}</h3>
            <div className={s.pickerGrid}>
              {slotNames.map((n, i) => (
                <button
                  key={i}
                  type="button"
                  className={s.hitBtn}
                  style={{ ["--c" as string]: slotColors[i] }}
                  onClick={() => {
                    const ok = pipeRef.current?.engine.tag(picker, i);
                    setPicker(null);
                    if (!ok) flash(c.noPerson);
                  }}
                >
                  {n}
                </button>
              ))}
            </div>
            <button className={s.btnGhost} type="button" onClick={() => setPicker(null)} style={{ width: "100%" }}>
              {c.cancel}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
