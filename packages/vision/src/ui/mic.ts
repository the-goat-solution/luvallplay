// Asking for the microphone. Vision judges hits best with the sound of the
// racket, but a denied or missing microphone must never stop a match: the
// result says why, and the analysis carries on with the video alone.

export type MicResult = { audio: true; stream: MediaStream } | { audio: false; reason: "denied" | "unavailable" };

type GetUserMedia = (constraints: MediaStreamConstraints) => Promise<MediaStream>;

const AUDIO: MediaStreamConstraints = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };

/** The browser's own `getUserMedia` (undefined where there is none, e.g. an insecure page). */
export const browserGetUserMedia = (): GetUserMedia | undefined =>
  typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia ? navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices) : undefined;

/** Never throws. `getUserMedia` is a parameter so tests can stand in for the browser. */
export async function startAudio(getUserMedia: GetUserMedia | undefined): Promise<MicResult> {
  if (!getUserMedia) return { audio: false, reason: "unavailable" };
  try {
    return { audio: true, stream: await getUserMedia(AUDIO) };
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    // The person (or the phone's settings) said no, as opposed to there being no microphone to ask.
    return { audio: false, reason: name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable" };
  }
}
