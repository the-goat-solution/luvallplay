// Crash reporting's own small part of the first screen: when to load
// Sentry, and what to hold until it has. No Sentry code here (it is big and
// the first screen is at its size budget): lib/crash/sentry.ts is loaded
// after the first render, when the browser is idle.
//
// Without a DSN none of this listens, loads or sends anything.

type Target = Pick<EventTarget, "addEventListener" | "removeEventListener">;

export type CrashSink = { capture(error: unknown): void };
export type LoadOptions = { dsn: string; release: string; native: boolean };

/** The errors the page raises before Sentry is there, kept (a few of them) to hand over later. */
export function startEarlyQueue(target: Target, max = 10) {
  const held: unknown[] = [];
  const push = (error: unknown) => {
    if (held.length < max) held.push(error);
  };
  const onError = (e: Event) => push((e as ErrorEvent).error ?? new Error((e as ErrorEvent).message || "error"));
  const onRejection = (e: Event) => push((e as PromiseRejectionEvent).reason ?? new Error("unhandled rejection"));
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return {
    push,
    /** The kept errors, and stop listening (Sentry's own handlers take over). */
    take(): unknown[] {
      target.removeEventListener("error", onError);
      target.removeEventListener("unhandledrejection", onRejection);
      return held.splice(0);
    },
  };
}

type Deps = {
  dsn: string | undefined;
  release: string;
  native: boolean;
  target: Target;
  /** Fetches and starts Sentry. */
  load: (options: LoadOptions) => Promise<CrashSink>;
  /** Calls the function when the browser is idle (after the first screen). */
  idle: (run: () => void) => void;
};

export function createCrashReporter(deps: Deps) {
  let state: "off" | "waiting" | "on" = "off";
  let sink: CrashSink | undefined;
  let queue: ReturnType<typeof startEarlyQueue> | undefined;
  let finished: Promise<void> = Promise.resolve();

  const run = async (resolve: () => void) => {
    try {
      const loaded = await deps.load({ dsn: deps.dsn as string, release: deps.release, native: deps.native });
      const early = queue?.take() ?? [];
      sink = loaded;
      state = "on";
      for (const error of early) loaded.capture(error);
    } catch {
      // Sentry couldn't load (offline, blocked): the app carries on without it.
      queue?.take();
      state = "off";
    } finally {
      resolve();
    }
  };

  /** First thing the page does: catch errors raised while it starts up. Loads nothing. */
  function listen(): void {
    if (!deps.dsn || queue) return;
    queue = startEarlyQueue(deps.target);
  }
  /** After the first render was asked for: load Sentry when the browser is idle, and hand over what was caught. */
  function start(): void {
    if (!deps.dsn || state !== "off") return;
    state = "waiting";
    queue ??= startEarlyQueue(deps.target);
    finished = new Promise<void>((resolve) => deps.idle(() => void run(resolve)));
  }
  /** An error the app caught itself (components/Crash.tsx). */
  function report(error: unknown): void {
    if (state === "on") sink?.capture(error);
    else if (state === "waiting" || (state === "off" && queue)) queue?.push(error);
  }
  /**
   * Start-up work before the first render (the secret store, the language file). If it throws, crash
   * reporting starts anyway, so the error and whatever was queued are sent, and the error goes on.
   */
  async function guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      listen();
      report(error);
      start();
      throw error;
    }
  }

  return { listen, start, report, guard, state: () => state, settled: () => finished };
}
