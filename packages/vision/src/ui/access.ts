// Who may use the tracker without a pass. In the store apps Vision is free
// until the store trial ends, then asks for an app update (the host says which,
// from the date); a browser keeps its own trial and passes. Kept as plain
// functions so the rules are tested without a screen.
import type { MicResult } from "./mic";

/** What the store app says about access: "open" (free), "update" (the trial is over), or nothing in a browser. */
export type StoreAccess = "open" | "update" | undefined;
export type PayState = "loading" | "ready" | "signed_out" | "free" | "trial";

/** "free" in a store app (the passes are never asked for; after the end date the update notice blocks use instead). */
export function initialPayState(store: StoreAccess, inTrial: boolean): PayState {
  if (store) return "free";
  return inTrial ? "trial" : "loading";
}

/** Whether the pass API is asked at all. */
export function shouldConsultPasses(state: PayState): boolean {
  return state === "loading";
}

/** After the store trial: Vision asks for an app update. */
export const VISION_STORE_UPDATING = {
  en: "Vision is being updated. Check for an app update.",
  vi: "Vision đang được cập nhật. Hãy kiểm tra bản cập nhật ứng dụng.",
} as const;

/** Which microphone note to keep on screen (its own state, so a short flash message can't clear it). */
export function micNoteFor(res: MicResult): "micDenied" | "micMissing" | null {
  if (res.audio) return null;
  return res.reason === "denied" ? "micDenied" : "micMissing";
}

/**
 * Whether an opted-in session may send its training weights. "free" on the web
 * means the server has no database to keep them in; in a store app "free" only
 * means no pass is asked for, so the upload goes ahead as before.
 */
export function mayShareTraining(state: PayState, store: StoreAccess): boolean {
  return state !== "free" || store !== undefined;
}
