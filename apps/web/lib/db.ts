import { clubClock } from "./club";
import { parseMembershipDay } from "./club-brand";
import { db, sql } from "./database";
import { getClubConfig } from "./club-config";
import { sessionCapacityFor } from "@luvallplay/core/club-config";
// DATE columns come back as plain 'YYYY-MM-DD' strings (lib/database.ts).
import {
  MEMBERSHIP_ACCESS_DAYS,
  MEMBERSHIP_CYCLE_DAYS,
  MEMBERSHIP_DAY_TO_DOW,
  type MembershipDay,
  type MembershipTier,
} from "./constants";
import {
  defaultCourtsForDate,
  getClubToday,
  getMembershipDayForDate,
} from "./dates";
import { memberHasRoom } from "./membership-start";
import { isReviewAccountEmail, reviewSignIn } from "./review-signin";
import { paymentMethodFromRef, type PaymentMethod } from "./offline-payment";

// A member who said they can't make that play day (see player_absences).
// `dateExpr` as for membershipCoversDateSql; `alias` is what the outer query
// calls the memberships table (the table's own name when it has no alias).
//
// The member's email must always be qualified: player_absences has an
// `email` column too, so a bare `email` inside this subquery means the
// absence row's own email. Then one absence on a date matched every member
// and hid them all from that day's roster, headcount and reminders.
export function memberNotAbsentSql(dateExpr: string, alias = "memberships"): string {
  return `NOT EXISTS (
    SELECT 1 FROM player_absences pa
    WHERE pa.session_date = ${dateExpr} AND pa.email = lower(trim(${alias || "memberships"}.email))
  )`;
}

// The store review account (lib/review-signin.ts) is a test account: App Review
// and Play's reviewers sign in with it and try the flows, so it can end up with
// a membership or a booking in a real club. It must not count as a real
// player: not in the roster, the headcount, the places a play day has left,
// the member counts or the admin lists. `alias` is as for memberNotAbsentSql.
// Always true while the review sign-in is off (no review address is set).
export function memberIsRealSql(alias = "memberships"): string {
  const review = reviewSignIn()?.email;
  return review ? `lower(trim(${alias || "memberships"}.email)) <> '${review.replace(/'/g, "''")}'` : "TRUE";
}

/** A member who counts toward a play day on `dateExpr`: not absent that day, and not the review account. */
export function memberCountsSql(dateExpr: string, alias = "memberships"): string {
  return `${memberNotAbsentSql(dateExpr, alias)} AND ${memberIsRealSql(alias)}`;
}

// Whether a `memberships` row grants access to a given play day.
//
// period_start..period_end is only the CURRENT billing cycle: period_end
// moves forward when Stripe's renewal invoice is paid (see
// applyMembershipRenewal), which happens at the END of that cycle. So for
// most of every cycle the next play day past period_end falls outside the
// stored window, and a member who is plainly going to be there is counted as
// absent — the roster and headcount under-report that day, and casual
// bookings oversell the court against the spot they'll occupy.
//
// An auto-renewing subscription that isn't scheduled to stop (recurring, and
// no pending cancel_at_period_end) therefore covers every play day from
// period_start onward, not just the cycle that happens to be paid for right
// now. One-time memberships (recurring = FALSE, e.g. cash members) and
// subscriptions already set to cancel keep the hard period_end, since those
// genuinely do lapse.
//
// `dateExpr` is whatever SQL yields the play day being tested — a bind
// placeholder like `$1`, or a column such as `t.d`. Callers must also filter
// on status and `day` themselves; this covers the date window only.
/**
 * SQL for the membership day a date belongs to ('friday'), or NULL on a day
 * memberships don't cover. Written from the club's days (MEMBERSHIP_DAY_TO_DOW),
 * not typed into each query.
 */
export function membershipDayOfDateSql(dateExpr: string): string {
  const whens = MEMBERSHIP_ACCESS_DAYS.map((d) => `WHEN ${MEMBERSHIP_DAY_TO_DOW[d]} THEN '${d}'`).join(" ");
  return `CASE EXTRACT(DOW FROM ${dateExpr}) ${whens} END`;
}

export function membershipCoversDateSql(dateExpr: string, alias = ""): string {
  const c = alias ? `${alias}.` : "";
  return `(
    ${c}period_start <= ${dateExpr}
    AND (
      ${c}period_end >= ${dateExpr}
      OR (${c}recurring AND ${c}cancel_at_period_end = FALSE)
    )
  )`;
}

// The effective end of a member's access window as of `dateExpr`: the stored
// period_end rolled forward by whole billing cycles until it covers that day.
// For a member whose stored window already covers the date this is a no-op,
// so it's safe to apply unconditionally.
// `cycle` is the club's cycle lengths (settings → memberships.cycleDays);
// they go into the SQL as whole numbers, never as text.
export function projectedPeriodEndSql(dateExpr: string, cycle: Record<MembershipTier, number> = MEMBERSHIP_CYCLE_DAYS): string {
  const monthly = Math.trunc(Number(cycle.monthly));
  const quarterly = Math.trunc(Number(cycle.quarterly));
  if (!(monthly > 0) || !(quarterly > 0)) throw new Error("membership cycle lengths must be positive whole days");
  return `(
    period_end + (
      CASE plan WHEN 'quarterly' THEN ${quarterly} ELSE ${monthly} END
      * GREATEST(
          0,
          CEIL(
            (${dateExpr}::date - period_end)::numeric
            / CASE plan WHEN 'quarterly' THEN ${quarterly} ELSE ${monthly} END
          )::int
        )
    )
  )`;
}

// Adds an exact number of days to a YYYY-MM-DD date string. Unlike calendar-
// month arithmetic (setUTCMonth), this has no rollover ambiguity — used to
// compute membership period_end as an exact 28-day/84-day span.
export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function ensureSession(date: string) {
  const cfg = await getClubConfig(sql);
  await sql`
    INSERT INTO sessions (date, max_spots, booked_spots, courts)
    VALUES (${date}, ${cfg.playDays.sessionCapacity}, 0, ${defaultCourtsForDate(date)})
    ON CONFLICT (tenant_id, date) DO NOTHING;
  `;
}

// Casual spots remaining for a session = that play day's court-derived max
// players, minus current active members (monthly/quarterly — they can show
// up any Friday), minus casual spots already booked for that date.
//
// This deliberately ignores the sessions.max_spots column (see courts
// instead): max_spots is set once when a session row is first created and
// never updated afterwards (the Google Calendar sync's upsert only touches
// the calendar-derived columns), so it drifts from reality. `courts` is only
// ever written by setCourtsForDate, so it stays trustworthy.
//
// A play day with registration locked by an admin reports 0 spots, unless
// ignoreLock is set (admin-side adds, which bypass the lock on purpose).
export async function getAvailableSpots(
  date: string,
  { ignoreLock = false }: { ignoreLock?: boolean } = {},
): Promise<number> {
  const cfg = await getClubConfig(sql);
  await ensureSession(date);
  const { rows } = await sql`
    SELECT booked_spots, courts, registration_locked, mini_game FROM sessions WHERE date = ${date};
  `;
  const row = rows[0] as
    | { booked_spots: number; courts: number; registration_locked: boolean; mini_game: boolean }
    | undefined;
  if (row?.registration_locked && !ignoreLock) return 0;
  const booked = row?.booked_spots ?? 0;
  const maxPlayers = sessionCapacityFor(cfg, row?.courts ?? defaultCourtsForDate(date), row?.mini_game);
  const activeMembers = await getActiveMemberCountForDate(date);
  return Math.max(0, maxPlayers - activeMembers - booked);
}

// Batched variant of getAvailableSpots + getSessionHeadcount for the
// multi-date "Next Session" widget: instead of 3 sequential round trips per
// date, this does 1 upsert + 2 queries (in parallel) for the whole batch.
export async function getSpotsAndHeadcountForDates(dates: string[]): Promise<{
  spots: Record<string, number>;
  signedUp: Record<string, number>;
  locked: Record<string, boolean>;
  // Mini game days: locked to casual sign-ups, but members are always in.
  miniGame: Record<string, boolean>;
}> {
  const cfg = await getClubConfig(sql);
  if (dates.length === 0) return { spots: {}, signedUp: {}, locked: {}, miniGame: {} };

  // Each date may default to a different court count (membership day vs.
  // not), so the per-date default is computed in JS and zipped with the
  // dates array via a paired unnest — a flat $2 like max_spots below can't
  // vary per row.
  const courtsDefaults = dates.map(defaultCourtsForDate);
  // Each date's membership day (or null for casual-only), zipped with dates
  // the same way, so the member-count query below only counts members whose
  // day matches that specific date.
  const membershipDays = dates.map(getMembershipDayForDate);

  // The `sql` tagged template only types params as Primitive (no arrays), so
  // array binding goes through the underlying pool's `.query()` instead —
  // still parameterized, just not via the template tag.
  await sql.query(
    `INSERT INTO sessions (date, max_spots, booked_spots, courts)
     SELECT t.d, $2, 0, t.c
     FROM unnest($1::date[], $3::int[]) AS t(d, c)
     ON CONFLICT (tenant_id, date) DO NOTHING;`,
    [dates, cfg.playDays.sessionCapacity, courtsDefaults],
  );

  const [{ rows }, { rows: memberRows }] = await Promise.all([
    sql.query(
      `SELECT date::text AS date, booked_spots, courts, registration_locked, mini_game FROM sessions WHERE date = ANY($1::date[]);`,
      [dates],
    ),
    // Each date gets its own correctly-scoped member count (a member only
    // counts toward dates within their period_start..period_end AND whose
    // day matches that date's membership day — a NULL day for a casual-only
    // date never matches m.day, so it naturally counts zero), rather than
    // one global count applied uniformly to every date in the batch.
    // date::text avoids handing back a JS Date — @vercel/postgres's tagged-
    // template and .query() paths parse DATE columns inconsistently across
    // process timezones otherwise (verified: shifts a day under
    // Pacific/Auckland), so every date column in this file is cast to text
    // at the SQL level rather than relying on driver-side type parsing.
    sql.query(
      `SELECT t.d::text AS date, COUNT(m.id)::int AS active_members
       FROM unnest($1::date[], $2::text[]) AS t(d, day)
       LEFT JOIN memberships m
         ON m.status = 'active' AND m.day = t.day AND ${membershipCoversDateSql("t.d", "m")}
           AND ${memberCountsSql("t.d", "m")}
       GROUP BY t.d;`,
      [dates, membershipDays],
    ),
  ]);

  const bookedByDate = new Map<string, number>();
  const courtsByDate = new Map<string, number>();
  const lockedDates = new Set<string>();
  const miniGameDates = new Set<string>();
  for (const row of rows) {
    const r = row as {
      date: string;
      booked_spots: number;
      courts: number;
      registration_locked: boolean;
      mini_game: boolean;
    };
    bookedByDate.set(r.date, r.booked_spots);
    courtsByDate.set(r.date, r.courts);
    if (r.registration_locked) lockedDates.add(r.date);
    if (r.mini_game) miniGameDates.add(r.date);
  }
  const membersByDate = new Map<string, number>();
  for (const row of memberRows) {
    const r = row as { date: string; active_members: number };
    membersByDate.set(r.date, r.active_members);
  }

  const spots: Record<string, number> = {};
  const signedUp: Record<string, number> = {};
  const locked: Record<string, boolean> = {};
  const miniGame: Record<string, boolean> = {};
  for (const date of dates) {
    const booked = bookedByDate.get(date) ?? 0;
    // Already scoped to the right membership day (or zero for casual-only
    // dates) by the day-matched join above — see getActiveMemberCountForDate
    // for the equivalent single-date query.
    const activeMembers = membersByDate.get(date) ?? 0;
    const maxPlayers = sessionCapacityFor(
        cfg,
      courtsByDate.get(date) ?? defaultCourtsForDate(date),
      miniGameDates.has(date),
    );
    locked[date] = lockedDates.has(date);
    miniGame[date] = miniGameDates.has(date);
    spots[date] = locked[date] ? 0 : Math.max(0, maxPlayers - activeMembers - booked);
    signedUp[date] = booked + activeMembers;
  }
  return { spots, signedUp, locked, miniGame };
}

export type BookingSlotResult =
  /** The spot is theirs: the booking was written and the play day's count went up by one. */
  | "reserved"
  /** This payment already has a booking (a replayed or repeated event): nothing was changed. */
  | "already"
  /** No spot left: nothing was changed. */
  | "full";

type BookingSlotInput = {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  paymentIntentId: string;
};

/** A connection inside a transaction (or the pool itself, for a single statement). */
type SpotDb = { query: (text: string, params?: unknown[]) => Promise<{ rowCount?: number | null }> };

/**
 * Takes one place on a play day if there is one, in one statement. True when
 * the place was taken. Call it inside the transaction that writes whatever
 * holds the place (an adult's casual booking; a junior's booking, Phase 3b),
 * after that row is written, so a full day rolls the row back with it.
 *
 * Casual capacity is that play day's court-derived max minus current
 * active members whose period covers this date AND whose day matches this
 * date's membership day, so the atomic guard must account for both to
 * avoid overselling the court. The courts → players table is the club's
 * setting, passed in as JSON ($4), so the query and sessionCapacityFor
 * can't disagree (it used to be a second copy typed into the SQL). See
 * getAvailableSpots for why
 * this reads sessions.courts rather than the stale sessions.max_spots
 * column. The day CASE mirrors MEMBERSHIP_DAY_TO_DOW; a NULL result (a
 * casual-only day) never matches memberships.day, so the subquery counts
 * zero on those days without needing a separate ELSE 0 branch.
 *
 * A membership that is being paid for right now counts too: a 'pending' row
 * inside the club's hold (memberships.pendingHoldMinutes, the same window
 * assignAndReserveMembershipAccessStart holds a place for). Without it a
 * casual player could take the place a member's payment is about to land on.
 */
export async function claimSessionSpot(client: SpotDb, date: string, cfg?: Awaited<ReturnType<typeof getClubConfig>>): Promise<boolean> {
  const c = cfg ?? (await getClubConfig(sql));
  const slot = await client.query(
    `UPDATE sessions
     SET booked_spots = booked_spots + 1
     WHERE date = $1
     AND booked_spots < (
       CASE
         WHEN mini_game THEN $3
         ELSE COALESCE(($4::jsonb ->> courts::text)::int, $2)
       END
     ) - (
       SELECT COUNT(*)::int FROM memberships
       WHERE (
           status = 'active'
           OR (status = 'pending' AND created_at > NOW() - ($5 * INTERVAL '1 minute'))
         )
         AND day = ${membershipDayOfDateSql("sessions.date")}
         AND ${membershipCoversDateSql("$1")}
         AND ${memberCountsSql("$1::date")}
     );`,
    [date, c.playDays.sessionCapacity, c.roundRobin.miniGameMaxPlayers, JSON.stringify(c.playDays.courtsToMaxPlayers), c.memberships.pendingHoldMinutes],
  );
  return Boolean(slot.rowCount);
}

/** Gives one place on a play day back (never below zero). The other half of claimSessionSpot. */
export async function releaseSessionSpot(client: SpotDb, date: string): Promise<void> {
  await client.query(`UPDATE sessions SET booked_spots = GREATEST(booked_spots - 1, 0) WHERE date = $1;`, [date]);
}

/**
 * Books a casual spot for a payment, once (audit H3).
 *
 * The booking row goes in FIRST and the play day's count only goes up when
 * that row was new, both in one transaction. A payment that already has a
 * booking changes nothing, so a replayed Stripe event (Stripe delivers at
 * least once) can't count the same person twice, and can't find the day
 * "full" and refund someone who has their spot. Two deliveries at the same
 * moment take turns on the unique payment_intent_id.
 */
export async function reserveBookingSlotOnce(date: string, booking: BookingSlotInput): Promise<BookingSlotResult> {
  const cfg = await getClubConfig(sql);
  await ensureSession(date);
  const client = await sql.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO bookings (session_date, first_name, last_name, email, phone, payment_intent_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'confirmed')
       ON CONFLICT (payment_intent_id) DO NOTHING
       RETURNING id;`,
      [date, booking.firstName, booking.lastName, booking.email, booking.phone ?? null, booking.paymentIntentId],
    );
    if (!inserted.rowCount) {
      await client.query("ROLLBACK");
      return "already";
    }
    const claimed = await claimSessionSpot(client, date, cfg);
    if (!claimed) {
      // Full: the booking row written above goes with the rollback.
      await client.query("ROLLBACK");
      return "full";
    }
    await client.query("COMMIT");
    return "reserved";
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** True when the person has their spot: booked now, or already booked by this same payment. */
export async function reserveBookingSlot(date: string, booking: BookingSlotInput): Promise<boolean> {
  return (await reserveBookingSlotOnce(date, booking)) !== "full";
}

export async function removeBooking(
  bookingId: number,
  date: string,
): Promise<void> {
  const { rowCount } = await sql`
    DELETE FROM bookings WHERE id = ${bookingId} AND session_date = ${date};
  `;
  if (rowCount) await releaseSessionSpot(sql, date);
}

export type MembershipAssignment =
  | {
      blocked: false;
      membershipId: number;
      periodStart: string;
      periodEnd: string;
    }
  | { blocked: true; reason: "sessions_full" | "already_member" | "invalid_date" };

// Finds the nearest upcoming play day for the given membership day (Friday
// or Wednesday — every other day is casual-bookings-only) that still has
// room, and atomically reserves a 'pending' membership row starting there,
// so the member's access window never overlaps a day that's already full.
// Locks each candidate session row in turn (FOR UPDATE) so two concurrent
// signups can't both claim the same last-open spot — see
// PENDING_MEMBERSHIP_HOLD_MINUTES for why an abandoned checkout doesn't
// block a spot forever. Returns `{ blocked: true, reason: "sessions_full" }`
// if no known upcoming play day (within MEMBERSHIP_START_SEARCH_DAYS)
// currently has room, or `{ blocked: true, reason: "already_member" }` if
// this email already has an active (or recently-pending) membership for the
// same day — a member can hold one Friday AND one Wednesday membership at
// once, just not two of the same day.
export async function assignAndReserveMembershipAccessStart(
  plan: MembershipTier,
  day: MembershipDay,
  member: {
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    recurring: boolean;
  },
  // Admin-chosen start date (cash member signup), overriding the default
  // nearest-available search below. Re-validated here regardless of
  // whatever the client sent — must be an actual synced play day matching
  // this membership day, not already in the past per the same cutoff rule
  // the search uses — so a stale or tampered value can't target a bogus
  // date. `blocked: true, reason: "invalid_date"` if it doesn't hold up.
  preferredDate?: string,
  // Renewing a one-time membership: that membership doesn't count as a
  // conflict, and the new one starts on the first play day with room after
  // it ends (or the usual nearest day, if it has already ended).
  renewalOf?: { membershipId: number; periodEnd: string },
): Promise<MembershipAssignment> {
  // The club's settings (Phase 3 step 4): how far ahead to look for a start
  // day, and how long an unpaid checkout holds a spot. Read before the lock
  // is taken, so the locked section makes no extra round trip.
  const cfg = await getClubConfig(sql);
  const { startSearchDays, pendingHoldMinutes } = cfg.memberships;
  const { dateKey: clubToday, cutoffPassed } = getClubToday(new Date(), await clubClock());
  const earliestStart = (() => {
    const fromToday = addDays(clubToday, cutoffPassed ? 1 : 0);
    if (!renewalOf) return fromToday;
    const afterCurrent = addDays(renewalOf.periodEnd, 1);
    return afterCurrent > fromToday ? afterCurrent : fromToday;
  })();
  const dow = MEMBERSHIP_DAY_TO_DOW[day];
  const lockKey = `${member.email.toLowerCase()}:${day}`;

  const client = await db.connect();
  // One transaction for the whole function, with a transaction-level
  // advisory lock, so the duplicate-membership check and the capacity search
  // + insert that follows it are serialized against any other concurrent
  // signup for the same email+day. Without the lock, two requests racing
  // each other could both pass the check below before either has committed
  // a row.
  //
  // It was a session-level lock (pg_advisory_lock … pg_advisory_unlock)
  // around one small transaction per candidate. Through a transaction pooler
  // (Neon's pooled host, PgBouncer) each statement outside a transaction can
  // land on a different server connection, so the unlock could miss the
  // connection holding the lock: the lock leaked, and later sign-ups for the
  // same email and day hung. A transaction-level lock is released by the
  // server at COMMIT or ROLLBACK, whatever happens to this process. Each
  // candidate day is tried inside a savepoint, so a full day's row lock is
  // let go before the next day is tried, as before.
  let open = false;
  try {
    await client.query("BEGIN");
    open = true;
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1));`, [lockKey]);

    // A lapsed one-time membership is only marked 'expired' by the daily
    // status upkeep (lib/membership-status.ts), so between its end date and
    // that run it can still read 'active' — require period_end >= today
    // rather than trusting status alone, so a member whose old plan already
    // ended can always sign up again for the same day.
    const { rows: conflictRows } = await client.query(
      `SELECT id FROM memberships
       WHERE lower(email) = lower($1) AND day = $2
         AND id <> $5
         AND (
           (status IN ('active', 'trialing', 'past_due') AND (period_end IS NULL OR period_end >= $3))
           OR (status = 'pending' AND created_at > NOW() - ($4 * INTERVAL '1 minute'))
         )
       LIMIT 1;`,
      [
        member.email,
        day,
        clubToday,
        pendingHoldMinutes,
        renewalOf?.membershipId ?? 0,
      ],
    );
    if (conflictRows.length > 0) {
      return { blocked: true, reason: "already_member" };
    }

    const { rows: candidates } = preferredDate
      ? await client.query(
          `SELECT date::text AS date FROM sessions
           WHERE date = $1 AND google_event_id IS NOT NULL AND EXTRACT(DOW FROM date) = $2
             AND date >= $3::date;`,
          [preferredDate, dow, earliestStart],
        )
      : await client.query(
          // A play day an admin has locked never becomes a new member's
          // first day; the admin-chosen preferredDate above bypasses this.
          // A mini game day is the exception: its lock is for casual sign-ups
          // only, members are always included (see isMemberStartCandidate).
          `SELECT date::text AS date FROM sessions
           WHERE google_event_id IS NOT NULL
             AND (NOT registration_locked OR mini_game)
             AND EXTRACT(DOW FROM date) = $2
             AND date >= $1::date
             AND date <= ($1::date + $3::int)
           ORDER BY date;`,
          [earliestStart, dow, startSearchDays],
        );

    if (preferredDate && candidates.length === 0) {
      return { blocked: true, reason: "invalid_date" };
    }

    for (const row of candidates) {
      const date = (row as { date: string }).date;

      await client.query("SAVEPOINT candidate");
      {
        const { rows: sessionRows } = await client.query(
          `SELECT booked_spots, courts, mini_game FROM sessions WHERE date = $1 FOR UPDATE;`,
          [date],
        );
        const session = sessionRows[0] as
          | { booked_spots: number; courts: number; mini_game: boolean }
          | undefined;
        const maxPlayers = sessionCapacityFor(
        cfg,
          session?.courts ?? defaultCourtsForDate(date),
          session?.mini_game,
        );
        const booked = session?.booked_spots ?? 0;

        const { rows: memberCountRows } = await client.query(
          `SELECT COUNT(*)::int AS count FROM memberships
           WHERE day = $3 AND ${membershipCoversDateSql("$1")}
             AND (
               status = 'active'
               OR (status = 'pending' AND created_at > NOW() - ($2 * INTERVAL '1 minute'))
             )
             AND ${memberCountsSql("$1::date")};`,
          [date, pendingHoldMinutes, day],
        );
        const activeMembers = (memberCountRows[0] as { count: number }).count;

        if (
          memberHasRoom({
            miniGame: Boolean(session?.mini_game),
            maxPlayers,
            activeMembers,
            booked,
          })
        ) {
          // End-inclusive: one less than the club's cycle length.
          const periodEnd = addDays(date, cfg.memberships.cycleDays[plan] - 1);
          const { rows: inserted } = await client.query(
            `INSERT INTO memberships
               (email, plan, day, first_name, last_name, phone, period_start, period_end, recurring, status, renewal_of)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10)
             RETURNING id;`,
            [
              member.email,
              plan,
              day,
              member.firstName,
              member.lastName,
              member.phone,
              date,
              periodEnd,
              member.recurring,
              renewalOf?.membershipId ?? null,
            ],
          );
          await client.query("COMMIT");
          open = false;
          return {
            blocked: false,
            membershipId: (inserted[0] as { id: number }).id,
            periodStart: date,
            periodEnd,
          };
        }
        // No room: let go of this day's row lock before trying the next.
        await client.query("ROLLBACK TO SAVEPOINT candidate");
      }
    }

    return { blocked: true, reason: "sessions_full" };
  } finally {
    // Nothing was written unless the COMMIT above ran. Ending the
    // transaction releases the advisory lock; if the ROLLBACK can't be sent,
    // the connection is destroyed, not reused with a transaction open (the
    // server then rolls back and releases the lock by itself).
    let broken: Error | undefined;
    if (open) await client.query("ROLLBACK").catch((e) => { broken = e instanceof Error ? e : new Error(String(e)); });
    client.release(broken);
  }
}

/**
 * Gives back the place a membership reserved (assignAndReserveMembershipAccessStart)
 * when the payment behind it could not be recorded. Only a row that is still
 * 'pending' and has no payment attached goes: an active or paid membership is
 * never touched. Without this the unpaid row holds a play-day place (and blocks
 * a retry for the same email) until the club's hold time runs out, while the
 * admin lists show nothing for it.
 */
export async function releasePendingMembership(membershipId: number): Promise<void> {
  await sql`
    DELETE FROM memberships
    WHERE id = ${membershipId}
      AND status = 'pending'
      AND stripe_payment_intent_id IS NULL
      AND stripe_subscription_id IS NULL;
  `;
}

// Attaches a Stripe subscription/PaymentIntent id to a membership row created
// by assignAndReserveMembershipAccessStart, once the corresponding Stripe
// object has been created.
export async function attachStripeIdToMembership(
  membershipId: number,
  ids: { stripeSubscriptionId?: string; stripePaymentIntentId?: string },
): Promise<void> {
  if (ids.stripeSubscriptionId) {
    await sql`
      UPDATE memberships SET stripe_subscription_id = ${ids.stripeSubscriptionId}
      WHERE id = ${membershipId};
    `;
  }
  if (ids.stripePaymentIntentId) {
    await sql`
      UPDATE memberships SET stripe_payment_intent_id = ${ids.stripePaymentIntentId}
      WHERE id = ${membershipId};
    `;
  }
}

export async function upsertSessionFromCalendar(
  date: string,
  event: {
    id: string;
    summary?: string;
    start: string;
    end?: string;
    location?: string;
  },
): Promise<void> {
  const cfg = await getClubConfig(sql);
  // courts is set only on insert (never in the DO UPDATE SET below) so a
  // recurring calendar resync never clobbers an admin's manual court
  // override for a date that's already been synced once.
  await sql`
    INSERT INTO sessions (date, max_spots, booked_spots, courts, google_event_id, calendar_summary, event_start_time, event_end_time, event_location, synced_at)
    VALUES (${date}, ${cfg.playDays.sessionCapacity}, 0, ${defaultCourtsForDate(date)}, ${event.id}, ${event.summary ?? null}, ${event.start}, ${event.end ?? null}, ${event.location ?? null}, NOW())
    ON CONFLICT (tenant_id, date) DO UPDATE SET
      google_event_id = EXCLUDED.google_event_id,
      calendar_summary = EXCLUDED.calendar_summary,
      event_start_time = EXCLUDED.event_start_time,
      event_end_time = EXCLUDED.event_end_time,
      event_location = EXCLUDED.event_location,
      synced_at = NOW();
  `;
}

export async function sessionExists(date: string): Promise<boolean> {
  const { rows } = await sql`
    SELECT 1 FROM sessions WHERE date = ${date} AND google_event_id IS NOT NULL;
  `;
  return rows.length > 0;
}

export async function listSessionsInRange(
  from: string,
  to: string,
): Promise<
  {
    date: string;
    maxSpots: number;
    bookedSpots: number;
    eventStartTime: string | null;
    eventEndTime: string | null;
    eventLocation: string | null;
  }[]
> {
  const cfg = await getClubConfig(sql);
  const { rows } = await sql`
    SELECT date::text AS date, courts, mini_game, booked_spots, event_start_time, event_end_time, event_location
    FROM sessions
    WHERE date >= ${from} AND date <= ${to} AND google_event_id IS NOT NULL
    ORDER BY date;
  `;
  return rows.map((row) => {
    const r = row as {
      date: string;
      courts: number;
      mini_game: boolean;
      booked_spots: number;
      event_start_time: Date | null;
      event_end_time: Date | null;
      event_location: string | null;
    };
    return {
      date: r.date,
      maxSpots: sessionCapacityFor(cfg, r.courts, r.mini_game),
      bookedSpots: r.booked_spots,
      eventStartTime: r.event_start_time
        ? r.event_start_time.toISOString()
        : null,
      eventEndTime: r.event_end_time ? r.event_end_time.toISOString() : null,
      eventLocation: r.event_location,
    };
  });
}

// Mini game play days on a membership's weekday within its period. Members
// are always included in a mini game, so their confirmation email names
// these days (and points to "Can't make it" in the app).
export async function listMemberMiniGameDates(
  day: MembershipDay,
  from: string,
  to: string,
): Promise<string[]> {
  const { rows } = await sql`
    SELECT date::text AS date FROM sessions
    WHERE mini_game AND google_event_id IS NOT NULL
      AND date >= ${from} AND date <= ${to}
      AND EXTRACT(DOW FROM date) = ${MEMBERSHIP_DAY_TO_DOW[day]}
    ORDER BY date;
  `;
  return rows.map((r) => (r as { date: string }).date);
}

// Postgres CURRENT_DATE is UTC-based, which disagrees with the club's
// Pacific/Auckland "today" for roughly half of every NZ calendar day —
// exactly the same class of bug documented on getClubToday. Bind the club-
// local date explicitly instead of relying on the database's own clock, so
// this agrees with every other "today" computation in the app (e.g. the
// membership access-start search in assignAndReserveMembershipAccessStart).
export async function getUpcomingSessionDates(
  withinDays: number,
): Promise<string[]> {
  const { dateKey: clubToday } = getClubToday(new Date(), await clubClock());
  const { rows } = await sql`
    SELECT date::text AS date FROM sessions
    WHERE date >= ${clubToday}::date AND date <= ${clubToday}::date + ${withinDays}::int
      AND google_event_id IS NOT NULL
    ORDER BY date;
  `;
  return rows.map((row) => (row as { date: string }).date);
}

export async function listAllSessionDates(): Promise<string[]> {
  const { rows } = await sql`
    SELECT date::text AS date FROM sessions
    WHERE google_event_id IS NOT NULL
    ORDER BY date;
  `;
  return rows.map((row) => (row as { date: string }).date);
}

// Members with access to this specific date (see membershipCoversDateSql,
// which counts an auto-renewing subscription past its current cycle) AND
// whose day matches this date's membership day — the correct scoping for any
// per-play-day capacity calculation. Mirrors getRosterForDate's predicate. A
// casual-only day (no membership day) never has members occupying capacity.
export async function getActiveMemberCountForDate(
  date: string,
): Promise<number> {
  const day = getMembershipDayForDate(date);
  if (!day) return 0;
  const { rows } = await sql.query(
    `SELECT COUNT(*)::int AS count FROM memberships
     WHERE status = 'active' AND day = $2 AND ${membershipCoversDateSql("$1")}
       AND ${memberCountsSql("$1::date")};`,
    [date, day],
  );
  return (rows[0] as { count: number })?.count ?? 0;
}

// Global active-member headcount, ignoring date range — only meaningful for
// an overall "N active members" summary stat, never for per-session capacity
// (use getActiveMemberCountForDate for that).
export async function getTotalActiveMemberCount(): Promise<number> {
  const { rows } = await sql.query(
    `SELECT COUNT(*)::int AS count FROM memberships WHERE status = 'active' AND ${memberIsRealSql()};`,
  );
  return (rows[0] as { count: number })?.count ?? 0;
}

/** Memberships whose last payment failed (admin menu badge, Today page). */
export async function countFailedMemberPayments(): Promise<number> {
  const { rows } = await sql`
    SELECT COUNT(*)::int AS count FROM memberships WHERE status IN ('past_due', 'unpaid');
  `;
  return (rows[0] as { count: number })?.count ?? 0;
}

export async function getSessionHeadcount(
  date: string,
): Promise<{ casual: number; members: number; total: number }> {
  const { rows } = await sql`
    SELECT booked_spots FROM sessions WHERE date = ${date};
  `;
  const casual =
    (rows[0] as { booked_spots: number } | undefined)?.booked_spots ?? 0;
  const members = await getActiveMemberCountForDate(date);
  return { casual, members, total: casual + members };
}

export async function isRegistrationLocked(date: string): Promise<boolean> {
  const { rows } = await sql`
    SELECT registration_locked FROM sessions WHERE date = ${date};
  `;
  return Boolean((rows[0] as { registration_locked: boolean } | undefined)?.registration_locked);
}

export async function setRegistrationLocked(date: string, locked: boolean): Promise<void> {
  await ensureSession(date);
  await sql`
    UPDATE sessions SET registration_locked = ${locked} WHERE date = ${date};
  `;
}

export async function isMiniGameDay(date: string): Promise<boolean> {
  const { rows } = await sql`
    SELECT mini_game FROM sessions WHERE date = ${date};
  `;
  return Boolean((rows[0] as { mini_game: boolean } | undefined)?.mini_game);
}

// Turns a play day into a mini game day (or back). On: capacity becomes
// the mini-game field (a club setting) whatever the courts, and registration is locked so
// only admins add players. Refused when more players than that are already
// signed up — same rule as shrinking the courts. Off: back to court-based
// capacity, and registration reopens.
export async function setMiniGameDay(
  date: string,
  on: boolean,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const cfg = await getClubConfig(sql);
  await ensureSession(date);
  if (on) {
    const { total } = await getSessionHeadcount(date);
    if (total > cfg.roundRobin.miniGameMaxPlayers) {
      return {
        ok: false,
        reason: `Can't make this a mini game day (max ${cfg.roundRobin.miniGameMaxPlayers} players) — ${total} players are already signed up.`,
      };
    }
  }
  await sql`
    UPDATE sessions SET mini_game = ${on}, registration_locked = ${on} WHERE date = ${date};
  `;
  return { ok: true };
}

export async function getCourtsForDate(date: string): Promise<number> {
  await ensureSession(date);
  const { rows } = await sql`
    SELECT courts FROM sessions WHERE date = ${date};
  `;
  return (
    (rows[0] as { courts: number } | undefined)?.courts ??
    defaultCourtsForDate(date)
  );
}

// Updates how many courts are booked for a play day. Refuses to shrink
// capacity below the number of players already signed up (casual bookings +
// active members), so an admin can't accidentally strand booked players.
export async function setCourtsForDate(
  date: string,
  courts: number,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const cfg = await getClubConfig(sql);
  await ensureSession(date);
  const { rows } = await sql`
    SELECT booked_spots, mini_game FROM sessions WHERE date = ${date};
  `;
  const row = rows[0] as { booked_spots: number; mini_game: boolean } | undefined;
  const booked = row?.booked_spots ?? 0;
  // On a mini game day the field size, not the courts, sets capacity.
  const maxPlayers = sessionCapacityFor(cfg, courts, row?.mini_game);
  const activeMembers = await getActiveMemberCountForDate(date);
  const totalSignedUp = booked + activeMembers;

  if (totalSignedUp > maxPlayers) {
    return {
      ok: false,
      reason: `Can't set ${courts} court${courts === 1 ? "" : "s"} (max ${maxPlayers} players) — ${totalSignedUp} players are already signed up for this play day.`,
    };
  }

  await sql`
    UPDATE sessions SET courts = ${courts} WHERE date = ${date};
  `;
  return { ok: true };
}

export async function getSessionAlertState(
  date: string,
): Promise<{ state: string; headcount: number }> {
  const { rows } = await sql`
    SELECT state, headcount FROM session_alert_state WHERE session_date = ${date};
  `;
  const row = rows[0] as { state: string; headcount: number } | undefined;
  return row ?? { state: "ok", headcount: 0 };
}

export async function upsertSessionAlertState(
  date: string,
  state: string,
  headcount: number,
): Promise<void> {
  await sql`
    INSERT INTO session_alert_state (session_date, state, headcount, updated_at)
    VALUES (${date}, ${state}, ${headcount}, NOW())
    ON CONFLICT (tenant_id, session_date) DO UPDATE SET
      state = EXCLUDED.state,
      headcount = EXCLUDED.headcount,
      updated_at = NOW();
  `;
}

export type WaitlistEntry = {
  id: number;
  name: string;
  email: string;
  createdAt: string;
  notifiedAt: string | null;
};

function mapWaitlistRow(r: {
  id: number;
  name: string;
  email: string;
  created_at: Date;
  notified_at: Date | null;
}): WaitlistEntry {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    createdAt: r.created_at.toISOString(),
    notifiedAt: r.notified_at ? r.notified_at.toISOString() : null,
  };
}

export async function getWaitlistForDate(
  date: string,
): Promise<WaitlistEntry[]> {
  const { rows } = await sql`
    SELECT id, name, email, created_at, notified_at
    FROM waitlist
    WHERE session_date = ${date}
    ORDER BY created_at ASC;
  `;
  return rows.map((r) => mapWaitlistRow(r as Parameters<typeof mapWaitlistRow>[0]));
}

// Oldest-first (first on the list is first emailed), capped at `limit` — used by notifyWaitlistIfSpotOpened so a
// capacity increase of N spots only notifies (up to) N people at a time.
export async function getUnnotifiedWaitlistForDate(
  date: string,
  limit: number,
): Promise<WaitlistEntry[]> {
  if (limit <= 0) return [];
  const { rows } = await sql`
    SELECT id, name, email, created_at, notified_at
    FROM waitlist
    WHERE session_date = ${date} AND notified_at IS NULL
      -- Already booked for that day: they have a spot, so don't tell them one opened.
      AND NOT EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.session_date = ${date} AND b.status = 'confirmed'
          AND lower(trim(b.email)) = lower(trim(waitlist.email))
      )
    ORDER BY created_at ASC, id ASC
    LIMIT ${limit};
  `;
  return rows.map((r) => mapWaitlistRow(r as Parameters<typeof mapWaitlistRow>[0]));
}

export async function markWaitlistNotified(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await sql.query(
    `UPDATE waitlist SET notified_at = NOW() WHERE id = ANY($1::int[]);`,
    [ids],
  );
}

export async function deleteWaitlistEntry(id: number): Promise<void> {
  await sql`DELETE FROM waitlist WHERE id = ${id};`;
}

export type RosterFillIn = {
  id: number;
  name: string;
  /** As entered at sign-up, so two-word given names stay whole. */
  firstName: string;
  email: string;
  phone: string | null;
};

export type RosterEntry = {
  bookingId: number | null;
  membershipId: number | null;
  name: string;
  /** As entered at sign-up, so two-word given names stay whole. */
  firstName: string;
  email: string;
  phone: string | null;
  type: "casual" | "monthly" | "quarterly";
  method: PaymentMethod;
  /** Booking / membership payment reference (offline payments: see lib/offline-payment.ts). */
  paymentRef: string | null;
  /** Members only: the membership window that puts them on this roster. */
  periodStart?: string | null;
  periodEnd?: string | null;
  /** Members only: auto-renews (so the end date keeps moving on). */
  autoRenews?: boolean;
  // Set when someone is standing in for this player on this date. The
  // original entry is kept (they paid for the spot) — callers render them
  // as replaced rather than dropping them, and headcount is unaffected
  // because a fill-in occupies the spot that was already counted.
  fillIn: RosterFillIn | null;
};

export async function getRosterForDate(date: string): Promise<RosterEntry[]> {
  const { rows: bookingRows } = await sql`
    SELECT id, first_name, last_name, email, phone, payment_intent_id
    FROM bookings
    WHERE session_date = ${date} AND status = 'confirmed'
    ORDER BY created_at ASC;
  `;
  const { rows: fillInRows } = await sql`
    SELECT id, membership_id, booking_id, first_name, last_name, email, phone
    FROM session_fill_ins
    WHERE session_date = ${date};
  `;
  const fillInByBooking = new Map<number, RosterFillIn>();
  const fillInByMembership = new Map<number, RosterFillIn>();
  for (const row of fillInRows) {
    const r = row as {
      id: number;
      membership_id: number | null;
      booking_id: number | null;
      first_name: string;
      last_name: string;
      email: string;
      phone: string | null;
    };
    const entry: RosterFillIn = {
      id: r.id,
      name: `${r.first_name} ${r.last_name}`.trim(),
      firstName: (r.first_name ?? "").trim(),
      email: r.email,
      phone: r.phone,
    };
    if (r.booking_id !== null) fillInByBooking.set(r.booking_id, entry);
    if (r.membership_id !== null) fillInByMembership.set(r.membership_id, entry);
  }
  // Membership access only applies on a membership day — see
  // getActiveMemberCountForDate.
  //
  // 'expired' counts too: auditMembershipStatuses flips a one-time membership
  // to 'expired' the day after period_end, and the roster for a play day that
  // member attended must not lose them afterwards. The date window below
  // still bounds them to the dates they actually covered, and expiry only
  // ever applies to non-recurring rows, so they can't reach future dates.
  const rosterDay = getMembershipDayForDate(date);
  const { rows: memberRows } = rosterDay
    ? await sql.query(
        `SELECT id, first_name, last_name, email, phone, plan,
                period_start::text AS period_start, period_end::text AS period_end,
                recurring, cancel_at_period_end, stripe_payment_intent_id
         FROM memberships
         WHERE status IN ('active', 'expired') AND day = $2 AND ${membershipCoversDateSql("$1")}
           AND ${memberCountsSql("$1::date")}
         ORDER BY created_at ASC;`,
        [date, rosterDay],
      )
    : { rows: [] };

  // The review account never shows on a roster (see memberIsRealSql).
  const casual: RosterEntry[] = bookingRows.filter((r) => !isReviewAccountEmail(r.email as string | null)).map((r) => ({
    bookingId: r.id as number,
    membershipId: null,
    name: `${r.first_name} ${r.last_name}`.trim(),
    firstName: String(r.first_name ?? "").trim(),
    email: r.email as string,
    phone: (r.phone as string | null) ?? null,
    type: "casual",
    method: paymentMethodFromRef(r.payment_intent_id as string | null),
    paymentRef: (r.payment_intent_id as string | null) ?? null,
    fillIn: fillInByBooking.get(r.id as number) ?? null,
  }));

  const members: RosterEntry[] = memberRows.map((r) => ({
    bookingId: null,
    membershipId: r.id as number,
    name:
      `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() ||
      (r.email as string),
    firstName: String(r.first_name ?? "").trim(),
    email: r.email as string,
    phone: (r.phone as string | null) ?? null,
    type: r.plan === "quarterly" ? "quarterly" : "monthly",
    method: paymentMethodFromRef(r.stripe_payment_intent_id as string | null),
    paymentRef: (r.stripe_payment_intent_id as string | null) ?? null,
    periodStart: (r.period_start as string | null) ?? null,
    periodEnd: (r.period_end as string | null) ?? null,
    autoRenews: Boolean(r.recurring) && !r.cancel_at_period_end,
    fillIn: fillInByMembership.get(r.id as number) ?? null,
  }));

  return [...casual, ...members];
}

/** A member who has given up one play day (see player_absences). */
export type AbsentMember = { membershipId: number; name: string; email: string };

/**
 * Members who would be on this play day's roster but said they can't make it.
 * They're left off the roster and headcount (see memberNotAbsentSql), so the
 * admin page lists them separately, to undo a mistake. Same predicate as
 * getRosterForDate, with the absence test flipped.
 */
export async function listAbsentMembersForDate(date: string): Promise<AbsentMember[]> {
  const day = getMembershipDayForDate(date);
  if (!day) return [];
  const { rows } = await sql.query(
    `SELECT id, first_name, last_name, email
     FROM memberships
     WHERE status IN ('active', 'expired') AND day = $2 AND ${membershipCoversDateSql("$1")}
       AND NOT (${memberNotAbsentSql("$1::date")}) AND ${memberIsRealSql()}
     ORDER BY created_at ASC;`,
    [date, day],
  );
  return rows.map((r) => ({
    membershipId: r.id as number,
    name: `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || (r.email as string),
    email: r.email as string,
  }));
}

export type FillInTarget =
  | { membershipId: number; bookingId?: undefined }
  | { bookingId: number; membershipId?: undefined };

export type FillInInput = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
};

// Records (or replaces) the stand-in for one player on one date. Upsert
// rather than insert so the admin "Edit" flow reuses the same call — the
// partial unique indexes on session_fill_ins make the conflict target a
// single (date, player) pair.
export async function saveSessionFillIn(
  date: string,
  target: FillInTarget,
  input: FillInInput,
): Promise<void> {
  const membershipId = target.membershipId ?? null;
  const bookingId = target.bookingId ?? null;
  const conflict =
    membershipId !== null
      ? "(session_date, membership_id) WHERE membership_id IS NOT NULL"
      : "(session_date, booking_id) WHERE booking_id IS NOT NULL";
  await sql.query(
    `INSERT INTO session_fill_ins
       (session_date, membership_id, booking_id, first_name, last_name, email, phone)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT ${conflict}
     DO UPDATE SET
       first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name,
       email = EXCLUDED.email,
       phone = EXCLUDED.phone;`,
    [
      date,
      membershipId,
      bookingId,
      input.firstName,
      input.lastName,
      input.email,
      input.phone,
    ],
  );
}

// Clears the stand-in — the original player is back on the roster as normal.
export async function removeSessionFillIn(
  date: string,
  target: FillInTarget,
): Promise<void> {
  if (target.membershipId !== undefined) {
    await sql`
      DELETE FROM session_fill_ins
      WHERE session_date = ${date} AND membership_id = ${target.membershipId};
    `;
    return;
  }
  await sql`
    DELETE FROM session_fill_ins
    WHERE session_date = ${date} AND booking_id = ${target.bookingId!};
  `;
}

export type MembershipRow = {
  id: number;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  plan: MembershipTier;
  day: MembershipDay;
  periodStart: string | null;
  periodEnd: string | null;
  status: string;
  cancelAtPeriodEnd: boolean;
  recurring: boolean;
  stripeSubscriptionId: string | null;
  method: PaymentMethod;
  /** When the one-time renewal reminder went out (only selected by listMemberships). */
  renewalReminderSentAt?: string | null;
  /** Free days given by an admin (only selected by listMemberships). */
  freeDaysGranted?: number;
  stripePaymentIntentId?: string | null;
  createdAt?: string | null;
};

function mapMembershipRow(r: {
  id: number;
  email: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  plan: string;
  day: string | null;
  period_start: string | null;
  period_end: string | null;
  status: string;
  cancel_at_period_end: boolean;
  recurring: boolean;
  stripe_subscription_id: string | null;
  stripe_payment_intent_id: string | null;
  renewal_reminder_sent_at?: Date | null;
  free_days_granted?: number;
  created_at?: Date | null;
}): MembershipRow {
  return {
    id: r.id,
    name: `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || r.email,
    firstName: r.first_name ?? "",
    lastName: r.last_name ?? "",
    email: r.email,
    phone: r.phone,
    plan: r.plan === "quarterly" ? "quarterly" : "monthly",
    day: parseMembershipDay(r.day),
    periodStart: r.period_start,
    periodEnd: r.period_end,
    status: r.status,
    cancelAtPeriodEnd: r.cancel_at_period_end,
    recurring: r.recurring,
    stripeSubscriptionId: r.stripe_subscription_id,
    method: paymentMethodFromRef(r.stripe_payment_intent_id),
    renewalReminderSentAt: r.renewal_reminder_sent_at
      ? r.renewal_reminder_sent_at.toISOString()
      : null,
    freeDaysGranted: r.free_days_granted ?? 0,
    stripePaymentIntentId: r.stripe_payment_intent_id ?? null,
    createdAt: r.created_at ? r.created_at.toISOString() : null,
  };
}

// Memberships still worth showing to the admin roster: active subscriptions
// and any already scheduled to lapse (so a pending cancellation stays visible
// until Stripe's period-end webhook flips the status).
export async function listMemberships(): Promise<MembershipRow[]> {
  const { rows } = await sql`
    SELECT id, email, first_name, last_name, phone, plan, day, period_start::text AS period_start, period_end::text AS period_end, status, cancel_at_period_end, recurring, stripe_subscription_id, stripe_payment_intent_id, renewal_reminder_sent_at, free_days_granted
    FROM memberships
    WHERE status IN ('active', 'trialing', 'past_due', 'unpaid', 'incomplete')
    ORDER BY plan, created_at DESC;
  `;
  return rows
    .map((r) => mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]))
    .filter((m) => !isReviewAccountEmail(m.email));
}

export async function getMembershipById(
  id: number,
): Promise<MembershipRow | null> {
  const { rows } = await sql`
    SELECT id, email, first_name, last_name, phone, plan, day, period_start::text AS period_start, period_end::text AS period_end, status, cancel_at_period_end, recurring, stripe_subscription_id, stripe_payment_intent_id
    FROM memberships
    WHERE id = ${id};
  `;
  const row = rows[0];
  return row
    ? mapMembershipRow(row as Parameters<typeof mapMembershipRow>[0])
    : null;
}

export async function listActiveMembershipsByEmail(
  email: string,
): Promise<MembershipRow[]> {
  const { rows } = await sql`
    SELECT id, email, first_name, last_name, phone, plan, day, period_start::text AS period_start, period_end::text AS period_end, status, cancel_at_period_end, recurring, stripe_subscription_id, stripe_payment_intent_id
    FROM memberships
    WHERE status IN ('active', 'trialing', 'past_due')
      AND lower(email) = lower(${email})
      AND cancel_at_period_end = FALSE
      AND recurring = TRUE
    ORDER BY created_at DESC;
  `;
  return rows.map((r) =>
    mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]),
  );
}

export async function setMembershipCancelAtPeriodEnd(
  id: number,
): Promise<void> {
  await sql`
    UPDATE memberships SET cancel_at_period_end = TRUE WHERE id = ${id};
  `;
}

// Immediately deactivates a membership rather than waiting for period end —
// used for cash (non-recurring) members, which have no Stripe subscription
// to schedule a cancellation against, so "remove" means "stop counting
// toward capacity and drop off the roster right now" instead of the
// cancel-at-period-end flow recurring members get.
export async function cancelMembershipImmediately(id: number): Promise<void> {
  await sql`
    UPDATE memberships SET status = 'canceled' WHERE id = ${id};
  `;
}

// Advances a recurring membership's access window by one billing cycle on
// renewal. Additive (rolls forward from whatever's stored, rather than
// resetting from Stripe's absolute period fields) so a delayed access-start
// offset set at signup is preserved indefinitely. Stripe delivers webhooks
// at-least-once, and this update is NOT naturally idempotent like the rest of
// this file's absolute-value writes — the last_renewal_invoice_id guard is
// required, or a duplicate delivery would silently grant an extra cycle.
export async function applyMembershipRenewal(
  subscriptionId: string,
  invoiceId: string,
): Promise<void> {
  const { cycleDays } = (await getClubConfig(sql)).memberships;
  await sql`
    UPDATE memberships
    SET
      period_end = period_end + (
        CASE plan WHEN 'monthly' THEN ${cycleDays.monthly} WHEN 'quarterly' THEN ${cycleDays.quarterly} ELSE 0 END
      ),
      last_renewal_invoice_id = ${invoiceId}
    WHERE stripe_subscription_id = ${subscriptionId}
      AND last_renewal_invoice_id IS DISTINCT FROM ${invoiceId};
  `;
}

// Activates a one-time-payment membership and, in the same statement, tells
// the caller whether this call is the one that actually flipped it — Stripe
// delivers webhooks at-least-once, so a plain unconditional UPDATE would
// have re-sent the "membership confirmed" email on every redelivery. A
// non-null return means "activate + email"; null means "already active,
// skip" (either a genuine duplicate delivery, or the row doesn't exist).
// An 'expired' or 'canceled' row is never revived by a late redelivery.
export async function activateMembershipByPaymentIntentId(
  paymentIntentId: string,
): Promise<MembershipRow | null> {
  const { rows } = await sql`
    UPDATE memberships SET status = 'active'
    WHERE stripe_payment_intent_id = ${paymentIntentId}
      AND status NOT IN ('active', 'expired', 'canceled')
    RETURNING id, email, first_name, last_name, phone, plan, day, period_start::text AS period_start, period_end::text AS period_end, status, cancel_at_period_end, recurring, stripe_subscription_id;
  `;
  const row = rows[0];
  return row
    ? mapMembershipRow(row as Parameters<typeof mapMembershipRow>[0])
    : null;
}

// Same guard as activateMembershipByPaymentIntentId, for the recurring-
// subscription signup path (invoice.payment_succeeded, initial invoice).
export async function activateMembershipBySubscriptionId(
  subscriptionId: string,
): Promise<MembershipRow | null> {
  const { rows } = await sql`
    UPDATE memberships SET status = 'active'
    WHERE stripe_subscription_id = ${subscriptionId} AND status != 'active'
    RETURNING id, email, first_name, last_name, phone, plan, day, period_start::text AS period_start, period_end::text AS period_end, status, cancel_at_period_end, recurring, stripe_subscription_id;
  `;
  const row = rows[0];
  return row
    ? mapMembershipRow(row as Parameters<typeof mapMembershipRow>[0])
    : null;
}

/**
 * For a membership that was paid AFTER its checkout hold had lapsed: its play
 * days, today onward, that now have more people than places.
 *
 * The hold (memberships.pendingHoldMinutes) keeps the place while the member
 * pays. Once it lapses the place can go to someone else, and a payment that
 * still arrives later activates the membership anyway (they paid). Nothing
 * re-checks capacity at that point, so the caller asks here and tells the
 * admins. Empty for a membership paid inside its hold (its place was kept),
 * and for one that doesn't exist. A mini game day always has room for members.
 */
export async function overbookedDaysForLateMembership(membershipId: number): Promise<string[]> {
  const cfg = await getClubConfig(sql);
  const { dateKey: clubToday } = getClubToday(new Date(), await clubClock());
  const { rows } = await sql.query(
    `SELECT s.date::text AS date, s.booked_spots, s.courts, s.mini_game,
       (
         SELECT COUNT(*)::int FROM memberships o
         WHERE o.status = 'active' AND o.day = m.day
           AND ${membershipCoversDateSql("s.date", "o")}
           AND ${memberCountsSql("s.date", "o")}
       ) AS members
     FROM memberships m
     JOIN sessions s
       ON s.date >= m.period_start AND s.date <= m.period_end AND s.date >= $3::date
      AND m.day = ${membershipDayOfDateSql("s.date")}
     WHERE m.id = $1 AND m.created_at <= NOW() - ($2 * INTERVAL '1 minute')
     ORDER BY s.date;`,
    [membershipId, cfg.memberships.pendingHoldMinutes, clubToday],
  );
  return (rows as { date: string; booked_spots: number; courts: number; mini_game: boolean; members: number }[])
    .filter((r) => !r.mini_game && r.members + r.booked_spots > sessionCapacityFor(cfg, r.courts, r.mini_game))
    .map((r) => r.date);
}

export type MembershipReminderTarget = {
  membershipId: number;
  email: string;
  firstName: string;
  plan: MembershipTier;
  day: MembershipDay;
  periodEnd: string;
};

// Active members with access to `date` (auto-renewing subscriptions included
// past their current cycle — see membershipCoversDateSql) — the pool eligible
// for the day-before reminder cron (app/api/cron/membership-reminders).
export async function getMembersWithPlayDayTomorrow(
  date: string,
): Promise<MembershipReminderTarget[]> {
  const membershipDay = getMembershipDayForDate(date);
  if (!membershipDay) return [];
  const cfg = await getClubConfig(sql);
  // period_end is reported as the projected one so the reminder email's
  // "remaining sessions in your membership" list still spans a real cycle for
  // a member whose renewal hasn't billed yet.
  const { rows } = await sql.query(
    `SELECT id, email, first_name, plan, day,
            ${projectedPeriodEndSql("$1", cfg.memberships.cycleDays)}::text AS period_end
     FROM memberships
     WHERE status = 'active' AND day = $2 AND ${membershipCoversDateSql("$1")}
       AND ${memberCountsSql("$1::date")};`,
    [date, membershipDay],
  );
  return rows.map((r) => {
    const row = r as {
      id: number;
      email: string;
      first_name: string | null;
      plan: string;
      day: string;
      period_end: string;
    };
    return {
      membershipId: row.id,
      email: row.email,
      firstName: row.first_name ?? "",
      plan: row.plan === "quarterly" ? "quarterly" : "monthly",
      day: parseMembershipDay(row.day),
      periodEnd: row.period_end,
    };
  });
}

// Every synced play day for the given membership day, from `fromDate`
// through `periodEnd` (inclusive) — the "remaining sessions in their
// membership period" list for the reminder email. Only synced
// (google_event_id set) dates are included, matching every other
// bookable-date computation in the app.
export async function getRemainingSessionDatesInPeriod(
  fromDate: string,
  periodEnd: string,
  day: MembershipDay,
): Promise<string[]> {
  const dow = MEMBERSHIP_DAY_TO_DOW[day];
  const { rows } = await sql`
    SELECT date::text AS date FROM sessions
    WHERE date >= ${fromDate} AND date <= ${periodEnd} AND google_event_id IS NOT NULL
      AND EXTRACT(DOW FROM date) = ${dow}
    ORDER BY date;
  `;
  return rows.map((row) => (row as { date: string }).date);
}

// Atomic dedup claim for the reminder cron: returns true only for the call
// that actually inserted the row, so a retried or double-triggered cron run
// never sends the same member two reminders for the same play day.
export async function claimMembershipReminder(
  membershipId: number,
  sessionDate: string,
): Promise<boolean> {
  const { rowCount } = await sql`
    INSERT INTO membership_reminders_sent (membership_id, session_date)
    VALUES (${membershipId}, ${sessionDate})
    ON CONFLICT (membership_id, session_date) DO NOTHING;
  `;
  return (rowCount ?? 0) > 0;
}

export type CasualReminderTarget = {
  bookingId: number;
  email: string;
  firstName: string;
};

// Confirmed casual bookings for `date` — the pool eligible for the
// day-before reminder cron (app/api/cron/membership-reminders), alongside
// active members.
export async function getCasualBookingsForDate(
  date: string,
): Promise<CasualReminderTarget[]> {
  const { rows } = await sql`
    SELECT id, email, first_name
    FROM bookings
    WHERE session_date = ${date} AND status = 'confirmed';
  `;
  return rows.map((r) => {
    const row = r as { id: number; email: string; first_name: string | null };
    return {
      bookingId: row.id,
      email: row.email,
      firstName: row.first_name ?? "",
    };
  });
}

// Atomic dedup claim mirroring claimMembershipReminder, for casual bookings.
export async function claimBookingReminder(bookingId: number): Promise<boolean> {
  const { rowCount } = await sql`
    UPDATE bookings SET reminder_sent_at = NOW()
    WHERE id = ${bookingId} AND reminder_sent_at IS NULL;
  `;
  return (rowCount ?? 0) > 0;
}

// Columns shared by the renewal lookups below — same shape mapMembershipRow
// expects.
const MEMBERSHIP_COLUMNS = `id, email, first_name, last_name, phone, plan, day,
  period_start::text AS period_start, period_end::text AS period_end, status,
  cancel_at_period_end, recurring, stripe_subscription_id,
  stripe_payment_intent_id, renewal_reminder_sent_at, free_days_granted, created_at`;

// Active one-time (non-recurring) memberships ending between `from` and
// `through` (inclusive) that haven't had a renewal reminder yet and haven't
// already been continued by another membership for the same email + day.
export async function getOneTimeMembershipsDueForRenewalReminder(
  from: string,
  through: string,
): Promise<MembershipRow[]> {
  const { rows } = await sql.query(
    `SELECT ${MEMBERSHIP_COLUMNS}
     FROM memberships m
     WHERE m.status = 'active'
       AND m.recurring = FALSE
       AND m.renewal_reminder_sent_at IS NULL
       AND m.period_end BETWEEN $1::date AND $2::date
       AND NOT EXISTS (
         SELECT 1 FROM memberships n
         WHERE n.id <> m.id
           AND lower(n.email) = lower(m.email)
           AND n.day = m.day
           AND n.status IN ('active', 'trialing', 'past_due')
           AND (n.period_end IS NULL OR n.period_end > m.period_end)
       )
     ORDER BY m.period_end;`,
    [from, through],
  );
  return rows.map((r) =>
    mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]),
  );
}

// Marks the reminder as sent and stores the renewal token in one step, so a
// retried or overlapping cron run can't email the same member twice. Returns
// false if another run already claimed it.
export async function claimRenewalReminder(
  membershipId: number,
  token: string,
): Promise<boolean> {
  const { rowCount } = await sql`
    UPDATE memberships
    SET renewal_reminder_sent_at = NOW(), renewal_token = ${token}
    WHERE id = ${membershipId} AND renewal_reminder_sent_at IS NULL;
  `;
  return (rowCount ?? 0) > 0;
}

// Undoes claimRenewalReminder when the email didn't actually send, so the
// next cron run tries again.
export async function releaseRenewalReminder(membershipId: number): Promise<void> {
  await sql`
    UPDATE memberships
    SET renewal_reminder_sent_at = NULL, renewal_token = NULL
    WHERE id = ${membershipId};
  `;
}

export async function getMembershipByRenewalToken(
  token: string,
): Promise<MembershipRow | null> {
  const { rows } = await sql.query(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships WHERE renewal_token = $1;`,
    [token],
  );
  const row = rows[0];
  return row ? mapMembershipRow(row as Parameters<typeof mapMembershipRow>[0]) : null;
}

// The paid renewal continuing this membership, if there is one.
export async function getActiveRenewalOf(
  membershipId: number,
): Promise<MembershipRow | null> {
  const { rows } = await sql.query(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships
     WHERE renewal_of = $1 AND status = 'active'
     ORDER BY created_at DESC LIMIT 1;`,
    [membershipId],
  );
  const row = rows[0];
  return row ? mapMembershipRow(row as Parameters<typeof mapMembershipRow>[0]) : null;
}

// Another active membership for the same person and day that starts after
// this one ends — i.e. it has already been renewed or re-joined, so
// extending this one would overlap it.
export async function hasLaterMembership(m: MembershipRow): Promise<boolean> {
  if (!m.periodEnd) return false;
  const { rows } = await sql`
    SELECT 1 FROM memberships
    WHERE id <> ${m.id}
      AND lower(email) = lower(${m.email})
      AND day = ${m.day}
      AND status = 'active'
      AND period_start > ${m.periodEnd}
    LIMIT 1;
  `;
  return rows.length > 0;
}

// Records a free-days grant. `extendPeriodEnd` also moves the access window's
// end date (one-time memberships, and quarterly subscriptions whose next
// charge was pushed back); a one-time membership's renewal reminder is reset
// so it goes out again 5 days before the new end date.
export async function recordFreeDays(
  membershipId: number,
  days: number,
  extendPeriodEnd: boolean,
): Promise<string | null> {
  const { rows } = await sql`
    UPDATE memberships
    SET
      period_end = CASE WHEN ${extendPeriodEnd} THEN period_end + ${days}::int ELSE period_end END,
      renewal_reminder_sent_at = CASE
        WHEN ${extendPeriodEnd} AND recurring = FALSE THEN NULL
        ELSE renewal_reminder_sent_at
      END,
      free_days_granted = free_days_granted + ${days}::int
    WHERE id = ${membershipId}
    RETURNING period_end::text AS period_end;
  `;
  return (rows[0]?.period_end as string | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Closing a play day (the venue is shut). The session keeps its row (casual
// bookings and junior records point at it) but loses its calendar link, which
// every "is this a play day" query already requires; the calendar sync only
// re-adds a date whose event still exists.

/** The play-day session on `date`, or null when it isn't one (any more). */
export async function getPlayDaySession(date: string): Promise<{ date: string } | null> {
  const { rows } = await sql`
    SELECT date::text AS date FROM sessions WHERE date = ${date} AND google_event_id IS NOT NULL;
  `;
  return (rows[0] as { date: string } | undefined) ?? null;
}

/** Active memberships on `day` whose access covers `date`: the people who lose a play day. */
export async function listMembershipsAffectedByClosure(date: string, day: string): Promise<MembershipRow[]> {
  const { rows } = await sql.query(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships
     WHERE status = 'active' AND day = $2 AND ${membershipCoversDateSql("$1::date")}
     ORDER BY id;`,
    [date, day],
  );
  return rows.map((r) => mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]));
}

/** Casual bookings (not cancelled) on `date`, which someone must refund by hand. */
export async function countLiveBookingsOnDate(date: string): Promise<number> {
  const { rows } = await sql`
    SELECT count(*)::int AS n FROM bookings WHERE session_date = ${date} AND status <> 'cancelled';
  `;
  return Number((rows[0] as { n: number }).n);
}

/** Turns the play day off. Returns whether a play day was closed. */
export async function closePlayDaySession(date: string): Promise<boolean> {
  const { rows } = await sql`
    UPDATE sessions SET google_event_id = NULL, registration_locked = TRUE
    WHERE date = ${date} AND google_event_id IS NOT NULL
    RETURNING 1;
  `;
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Membership status upkeep (see lib/membership-status.ts). Run daily by the
// reminders cron and on every load of the admin Members page.

// One-time memberships have no Stripe subscription to tell us they ended, so
// they're marked 'expired' here once the club-local day after period_end
// begins. Returns the rows it changed.
export async function expireLapsedOneTimeMemberships(
  today: string,
): Promise<MembershipRow[]> {
  const { rows } = await sql.query(
    `UPDATE memberships
     SET status = 'expired'
     WHERE status IN ('active', 'trialing', 'past_due')
       AND recurring = FALSE
       AND period_end IS NOT NULL
       AND period_end < $1::date
     RETURNING ${MEMBERSHIP_COLUMNS};`,
    [today],
  );
  return rows.map((r) =>
    mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]),
  );
}

// Recurring memberships still marked live whose stored access window ended
// before `before` — normally a renewal webhook would have moved period_end
// on (or a cancellation webhook ended it), so these need checking against
// Stripe.
export async function getStaleRecurringMemberships(
  before: string,
): Promise<MembershipRow[]> {
  const { rows } = await sql.query(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships
     WHERE status IN ('active', 'trialing', 'past_due')
       AND recurring = TRUE
       AND stripe_subscription_id IS NOT NULL
       AND period_end IS NOT NULL
       AND period_end < $1::date;`,
    [before],
  );
  return rows.map((r) =>
    mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]),
  );
}

// Brings a recurring membership in line with its Stripe subscription. When
// Stripe says it's still renewing, period_end is rolled forward by whole
// billing cycles to cover `today` (the same projection access checks
// already use), so it isn't flagged as stale again tomorrow.
export async function syncRecurringMembership(
  membershipId: number,
  status: string,
  cancelAtPeriodEnd: boolean,
  today: string,
): Promise<void> {
  const cfg = await getClubConfig(sql);
  await sql.query(
    `UPDATE memberships
     SET status = $2,
         cancel_at_period_end = $3,
         period_end = CASE
           WHEN $2 = 'active' AND NOT $3 THEN ${projectedPeriodEndSql("$4", cfg.memberships.cycleDays)}
           ELSE period_end
         END
     WHERE id = $1;`,
    [membershipId, status, cancelAtPeriodEnd, today],
  );
}

// Memberships that ended recently, for the admin Members page.
export async function listRecentlyEndedMemberships(
  since: string,
): Promise<MembershipRow[]> {
  const { rows } = await sql.query(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships
     WHERE status IN ('expired', 'canceled')
       AND period_end IS NOT NULL
       AND period_end >= $1::date
     ORDER BY period_end DESC;`,
    [since],
  );
  return rows.map((r) =>
    mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]),
  );
}

// ---------------------------------------------------------------------------
// Stripe sync (see lib/stripe-sync.ts).

// Every membership the Stripe sync should look at: everything that has been
// live at some point, plus pending rows linked to a Stripe payment (a missed
// webhook leaves a paid membership stuck there).
export async function listMembershipsForStripeSync(): Promise<MembershipRow[]> {
  const { rows } = await sql.query(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships
     WHERE status <> 'pending'
        OR stripe_payment_intent_id IS NOT NULL
        OR stripe_subscription_id IS NOT NULL
     ORDER BY id;`,
  );
  return rows.map((r) =>
    mapMembershipRow(r as Parameters<typeof mapMembershipRow>[0]),
  );
}

export async function updateMembershipFromStripe(
  id: number,
  patch: {
    status?: string;
    plan?: MembershipTier;
    periodStart?: string;
    periodEnd?: string;
    cancelAtPeriodEnd?: boolean;
  },
): Promise<void> {
  await sql.query(
    `UPDATE memberships SET
       status = COALESCE($2, status),
       plan = COALESCE($3, plan),
       period_start = COALESCE($4::date, period_start),
       period_end = COALESCE($5::date, period_end),
       cancel_at_period_end = COALESCE($6, cancel_at_period_end)
     WHERE id = $1;`,
    [
      id,
      patch.status ?? null,
      patch.plan ?? null,
      patch.periodStart ?? null,
      patch.periodEnd ?? null,
      patch.cancelAtPeriodEnd ?? null,
    ],
  );
}

// A membership paid in Stripe that has no row here (a lost signup).
export async function insertMembershipFromStripe(input: {
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  plan: MembershipTier;
  day: MembershipDay;
  periodStart: string;
  periodEnd: string;
  recurring: boolean;
  status: string;
  stripePaymentIntentId?: string;
  stripeSubscriptionId?: string;
}): Promise<number> {
  const { rows } = await sql.query(
    `INSERT INTO memberships
       (email, first_name, last_name, phone, plan, day, period_start, period_end,
        recurring, status, stripe_payment_intent_id, stripe_subscription_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING id;`,
    [
      input.email,
      input.firstName,
      input.lastName,
      input.phone,
      input.plan,
      input.day,
      input.periodStart,
      input.periodEnd,
      input.recurring,
      input.status,
      input.stripePaymentIntentId ?? null,
      input.stripeSubscriptionId ?? null,
    ],
  );
  return (rows[0] as { id: number }).id;
}

// The first play day for `day` on or after `fromDate` — a synced session if
// there is one, otherwise the next date that falls on that weekday.
export async function firstMembershipDayOnOrAfter(
  fromDate: string,
  day: MembershipDay,
): Promise<string> {
  const dow = MEMBERSHIP_DAY_TO_DOW[day];
  const { rows } = await sql.query(
    `SELECT MIN(date)::text AS date FROM sessions
     WHERE google_event_id IS NOT NULL
       AND EXTRACT(DOW FROM date) = $2
       AND date >= $1::date
       AND date < ($1::date + 7);`,
    [fromDate, dow],
  );
  const found = (rows[0] as { date: string | null } | undefined)?.date;
  if (found) return found;
  const start = new Date(`${fromDate}T00:00:00Z`);
  const offset = (dow - start.getUTCDay() + 7) % 7;
  return addDays(fromDate, offset);
}
