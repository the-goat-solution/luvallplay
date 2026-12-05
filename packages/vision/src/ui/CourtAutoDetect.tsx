"use client";

// "Find the court for me": looks at one frame, draws the court it believes it sees, and only then asks. It never
// applies anything by itself, and when it is not sure it says so and leaves the person with the manual taps.
// Lazy-loaded from MatchAnalyzer, so neither this file nor the detector is in the first-screen bundle.

import { useEffect, useMemo, useRef, useState } from "react";
import type { CourtTap } from "../match-analyzer";
import { COURT } from "../match-analyzer";
import { LENS_PRIOR, fitCamera, type LensPreset } from "../engine/lens";
import type { AutoCourt } from "../engine/court-detect";
import s from "./analyzer.module.css";

export type AutoAccept = {
  taps: CourtTap[];
  lens: LensPreset;
  /** Horizontal field of view found for the picture (degrees), for the engine's 3-D camera. */
  hfov: number;
  /** How far the model is from the paint, in video pixels: keeps the court-fit quality honest. */
  rms: number;
};

const COPY = {
  en: {
    title: "Find the court for me",
    looking: "Looking for the court lines…",
    found: (pct: number) => `This is the court I found (${pct}% sure). Do the green lines sit on the painted lines?`,
    use: "Yes, use it",
    swap: "Swap the ends",
    manual: "No, I will mark it by hand",
    close: "Mark it by hand",
    none: "I could not find the court in this picture. Mark the corners by hand, or move the camera so the whole court is in view and try again.",
    lowConf: "I am not sure enough to suggest anything. Mark the corners by hand, or try again with the whole court in view.",
    dark: "The picture is too dark to see the lines.",
    note: "The near end is the baseline closest to the camera. If it is the wrong way round, swap the ends.",
    retry: "Try again",
    noFrame: "The camera has no picture yet.",
  },
  vi: {
    title: "Tự tìm sân",
    looking: "Đang tìm các vạch sân…",
    found: (pct: number) => `Đây là sân tôi tìm được (chắc ${pct}%). Các vạch xanh có nằm đúng trên vạch sơn không?`,
    use: "Đúng, dùng sân này",
    swap: "Đổi hai đầu sân",
    manual: "Không, tôi sẽ tự chấm",
    close: "Tự chấm bằng tay",
    none: "Tôi không tìm thấy sân trong hình này. Hãy tự chấm các góc, hoặc dời máy để thấy cả sân rồi thử lại.",
    lowConf: "Tôi chưa đủ chắc để gợi ý. Hãy tự chấm các góc, hoặc thử lại khi thấy cả sân.",
    dark: "Hình quá tối nên không thấy vạch.",
    note: "Đầu gần là đường biên ngang sát máy nhất. Nếu bị ngược, hãy đổi hai đầu sân.",
    retry: "Thử lại",
    noFrame: "Máy quay chưa có hình.",
  },
} as const;

const MAX_W = 1280;

/** The same court seen from the other end: every tap's court position is turned half a turn. */
function swapEnds(taps: CourtTap[]): CourtTap[] {
  return taps.map((t) => ({ court: { x: COURT.width - t.court.x, y: COURT.length - t.court.y }, image: t.image }));
}

export default function CourtAutoDetect({
  video,
  lang,
  lens,
  onAccept,
  onClose,
}: {
  video: HTMLVideoElement | null;
  lang: "en" | "vi";
  lens: LensPreset;
  onAccept: (a: AutoAccept) => void;
  onClose: () => void;
}) {
  const t = COPY[lang];
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"working" | "done" | "noframe">("working");
  const [result, setResult] = useState<AutoCourt | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [run, setRun] = useState(0);
  const dims = useRef({ w: 0, h: 0, vw: 0, vh: 0 });

  useEffect(() => {
    let alive = true;
    setState("working");
    setResult(null);
    setFlipped(false);
    const vw = video?.videoWidth ?? 0, vh = video?.videoHeight ?? 0;
    if (!video || !vw || !vh) {
      setState("noframe");
      return;
    }
    const w = Math.min(MAX_W, vw), h = Math.round((vh * w) / vw);
    dims.current = { w, h, vw, vh };
    const cv = canvas.current;
    const ctx = cv?.getContext("2d", { willReadFrequently: true });
    if (!cv || !ctx) {
      setState("noframe");
      return;
    }
    cv.width = w;
    cv.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    // One tick so "looking…" is on screen before the search takes the thread for a couple of seconds.
    const timer = setTimeout(() => {
      void import("../engine/court-detect").then(({ detectCourt }) => {
        if (!alive) return;
        setResult(detectCourt(img));
        setState("done");
      });
    }, 30);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [video, run]);

  // The taps as the pipeline would get them, with the ends swapped on request, fitted the way manual taps are.
  const chosen = useMemo(() => {
    if (!result || !result.suggest) return null;
    const { w, h, vw, vh } = dims.current;
    const k = vw / w;
    const taps0 = result.taps.map((p) => ({ court: p.court, image: { x: p.image.x * k, y: p.image.y * (vh / h) } }));
    const taps = flipped ? swapEnds(taps0) : taps0;
    const cam = fitCamera(taps, vw, vh, LENS_PRIOR[result.lensPreset]);
    return cam ? { taps, cam } : null;
  }, [result, flipped]);

  const message = (() => {
    if (state === "working") return t.looking;
    if (state === "noframe") return t.noFrame;
    if (!result) return t.none;
    if (result.suggest && chosen) return t.found(Math.round(result.confidence * 100));
    if (result.reason === "too-dark") return t.dark;
    if (result.reason === "no-court") return t.none;
    return t.lowConf;
  })();

  const { w, h } = dims.current;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
      data-testid="court-auto"
      style={{ position: "absolute", inset: 0, zIndex: 30, background: "rgba(0,0,0,0.82)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 12 }}
    >
      <div style={{ position: "relative", maxWidth: "100%", maxHeight: "60%", aspectRatio: w && h ? `${w} / ${h}` : "16 / 9" }}>
        <canvas ref={canvas} style={{ maxWidth: "100%", maxHeight: "100%", display: "block", borderRadius: 8 }} />
        {state === "done" && result?.suggest && w && h ? (
          <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} aria-hidden="true">
            {result.overlay.map((poly, i) => (
              <polyline key={i} points={poly.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#3dff7a" strokeWidth={Math.max(1.5, w / 480)} strokeLinecap="round" />
            ))}
          </svg>
        ) : null}
      </div>
      <p role="status" style={{ color: "#fff", textAlign: "center", maxWidth: 560, margin: 0 }} data-testid="court-auto-msg">
        {message}
      </p>
      {chosen ? <p style={{ color: "#cfd8dc", textAlign: "center", maxWidth: 560, margin: 0, fontSize: 13 }}>{t.note}</p> : null}
      <div className={s.row} style={{ justifyContent: "center", flexWrap: "wrap" }}>
        {chosen ? (
          <>
            <button
              type="button"
              className={s.btn}
              data-testid="court-auto-use"
              onClick={() =>
                onAccept({
                  taps: chosen.taps,
                  lens: result!.lensPreset ?? lens,
                  hfov: result!.pose?.hfovDeg ?? 0,
                  rms: Math.max(chosen.cam.rms, ((result!.rmsPx1920 * dims.current.vw) / 1920)),
                })
              }
            >
              {t.use}
            </button>
            <button type="button" className={s.btnGhost} onClick={() => setFlipped((f) => !f)}>
              {t.swap}
            </button>
            <button type="button" className={s.btnGhost} onClick={onClose}>
              {t.manual}
            </button>
          </>
        ) : (
          <>
            {state !== "working" ? (
              <button type="button" className={s.btnGhost} onClick={() => setRun((n) => n + 1)}>
                {t.retry}
              </button>
            ) : null}
            <button type="button" className={s.btn} onClick={onClose}>
              {t.close}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
