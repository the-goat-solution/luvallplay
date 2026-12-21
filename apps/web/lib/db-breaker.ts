// The database's circuit breaker (the compute diet, docs/superpowers/plans/2026-12-21-database-compute-diet.md).
//
// When the database can't be had at all (the provider's quota is spent, the
// endpoint is switched off, nothing answers), asking again at once only
// wastes work and, on a provider that bills by the minute the database is
// awake, money. So:
//
// - A definitive refusal (quota spent, endpoint disabled) opens the breaker
//   at once.
// - A connection that fails (refused, terminated, timed out) counts; three
//   in a row open it. One failed connection alone does not: a database that
//   has just gone to sleep can drop an idle connection once.
// - Any answer from the database (a result, or an ordinary SQL error such as
//   a unique violation) closes the count again.
// - While open (60 seconds, DB_BREAKER_MS to change it), every statement is
//   refused here, at once, with DatabaseUnavailableError, without a network
//   call.
//
// Kept per connection string, so a test (or a script) that talks to a
// database that isn't there never stops another one from being used.
//
// `failedSince(t)` says whether an "unavailable" failure happened at or after
// t: the players' app API and the website's cached pages use it to refuse to
// pass off a fallback (built-in settings, an empty list) as the real answer.

export const BREAKER_OPEN_MS_DEFAULT = 60_000;
/** Connection failures in a row that open the breaker. */
export const BREAKER_THRESHOLD = 3;

export type FailureKind = "definitive" | "connection" | null;

/** Thrown in place of a statement while the breaker is open. */
export class DatabaseUnavailableError extends Error {
  readonly code = "DB_UNAVAILABLE";
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number, cause?: unknown) {
    super("The database is unavailable for now.", cause === undefined ? undefined : { cause });
    this.name = "DatabaseUnavailableError";
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

// Postgres codes for a server that can't take work (class 08: connection
// exception; 57P01-57P03: shut down or starting; 53300: too many connections;
// 53000: insufficient resources, which is what the provider answers once its
// quota is spent).
const CONNECTION_CODES = new Set(["08000", "08001", "08003", "08004", "08006", "57P01", "57P02", "57P03", "53300"]);
const DEFINITIVE = /exceeded the (data transfer |compute time )?quota|endpoint (is|has been) disabled|project (is|has been) (suspended|disabled)|HTTP status 402/i;
const CONNECTION =
  /Connection terminated|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|fetch failed|socket hang up|timeout exceeded when trying to connect|Couldn't connect to compute node|HTTP status 5\d\d|WebSocket/i;

function* causes(err: unknown): Generator<unknown> {
  let e: unknown = err;
  for (let i = 0; i < 6 && e; i++) {
    yield e;
    e = (e as { cause?: unknown }).cause;
  }
}

/** What kind of failure this is, looking through wrapped causes (Drizzle's "Failed query" wraps the driver's error). */
export function failureKind(err: unknown): FailureKind {
  if (err instanceof DatabaseUnavailableError) return null;
  let kind: FailureKind = null;
  for (const e of causes(err)) {
    const code = String((e as { code?: unknown })?.code ?? "");
    const message = String((e as { message?: unknown })?.message ?? e);
    if (code === "53000" || DEFINITIVE.test(message)) return "definitive";
    if (CONNECTION_CODES.has(code) || CONNECTION.test(message)) kind = "connection";
  }
  return kind;
}

/** Whether an error means the database couldn't be had (now or a moment ago), as opposed to a statement it refused. */
export function isUnavailableError(err: unknown): boolean {
  for (const e of causes(err)) if (e instanceof DatabaseUnavailableError) return true;
  return failureKind(err) !== null;
}

type State = { openUntil: number; inARow: number; lastFailureAt: number };

export type Breaker = {
  /** Throws DatabaseUnavailableError while open. */
  check(): void;
  /** Runs `work` unless the breaker is open, and learns from how it ends. */
  run<T>(work: () => Promise<T>): Promise<T>;
  /** An error seen outside run() (the pool's own "error" event). */
  noteFailure(err: unknown): void;
  noteSuccess(): void;
  isOpen(): boolean;
  /** Whether an "unavailable" failure was seen at or after `since` (ms), or the breaker is open now. */
  failedSince(since: number): boolean;
  reset(): void;
};

export function createBreaker({ now = Date.now, openMs = () => openMsSetting() }: { now?: () => number; openMs?: () => number } = {}): Breaker {
  const state: State = { openUntil: 0, inARow: 0, lastFailureAt: -Infinity };
  const open = () => {
    state.openUntil = now() + openMs();
  };
  // An error passes through more than one guard (a scoped statement and the pool under it): counted once.
  const seen = new WeakSet<object>();
  const noteFailure = (err: unknown) => {
    if (err && typeof err === "object") {
      if (seen.has(err)) return;
      seen.add(err);
    }
    const kind = failureKind(err);
    if (kind === null) {
      // The database answered (an ordinary SQL error): it is there.
      if (!(err instanceof DatabaseUnavailableError)) state.inARow = 0;
      return;
    }
    state.lastFailureAt = now();
    if (kind === "definitive") return open();
    state.inARow += 1;
    if (state.inARow >= BREAKER_THRESHOLD) {
      state.inARow = 0;
      open();
    }
  };
  const breaker: Breaker = {
    check() {
      const left = state.openUntil - now();
      if (left > 0) throw new DatabaseUnavailableError(left / 1000);
    },
    async run(work) {
      breaker.check();
      try {
        const result = await work();
        state.inARow = 0;
        return result;
      } catch (err) {
        noteFailure(err);
        throw err;
      }
    },
    noteFailure,
    noteSuccess() {
      state.inARow = 0;
    },
    isOpen: () => state.openUntil > now(),
    failedSince: (since) => state.openUntil > now() || state.lastFailureAt >= since,
    reset() {
      state.openUntil = 0;
      state.inARow = 0;
      state.lastFailureAt = -Infinity;
    },
  };
  return breaker;
}

function openMsSetting(): number {
  const v = Number(process.env.DB_BREAKER_MS);
  return process.env.DB_BREAKER_MS && Number.isFinite(v) && v >= 0 ? v : BREAKER_OPEN_MS_DEFAULT;
}

// One breaker per connection string (never more than a handful in a process).
const breakers = new Map<string, Breaker>();

export function breakerFor(connection: string): Breaker {
  let b = breakers.get(connection);
  if (!b) {
    if (breakers.size >= 20) breakers.clear();
    b = createBreaker();
    breakers.set(connection, b);
  }
  return b;
}

/** Whether any database this process uses failed as "unavailable" at or after `since`, or is refused now. */
export function databaseFailedSince(since: number): boolean {
  for (const b of breakers.values()) if (b.failedSince(since)) return true;
  return false;
}

/** For tests and scripts. */
export function resetBreakers(): void {
  breakers.clear();
}

/** Seconds a client should wait before asking again: what's left of the open breaker, else 30. */
export function retryAfterSeconds(err?: unknown): number {
  for (const e of causes(err)) if (e instanceof DatabaseUnavailableError) return e.retryAfterSeconds;
  return 30;
}
