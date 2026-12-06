// The demo club the store screenshots are taken in: the players' app API
// answered from made-up data, so a screenshot never depends on a server or a
// real person. Used by store-screenshots.mjs (page.route), which checks every
// answer against the API contract before the app sees it.
//
// Rules for the data (docs/store/README.md):
// - one club, "Three Wolves Badminton Club" (the committee agreed to its name
//   and look in store screenshots; the club's own colours come from
//   packages/ui/src/three-wolves.ts);
// - every person is made up, on @review.example (a reserved domain);
// - only what the 1.0 store build offers: Arena, Leaderboard, Vision,
//   Membership and Social. No Marketplace, Juniors, Vision passes or prices
//   for passes.
// - dates run from today, so the calendar never looks stale.

export const CLUB = { slug: "three-wolves", name: "Three Wolves Badminton Club", timezone: "Pacific/Auckland", currency: "NZD" };

const MS_DAY = 86_400_000;

/** "2026-12-02" for a moment, in the club's time zone. */
export function dayKey(ms, timeZone = CLUB.timezone) {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone });
}

/** The instant at `time` ("19:30") on a club day, in the club's time zone, as an ISO string. */
export function atClubTime(date, time, timeZone = CLUB.timezone) {
  const [h, m] = time.split(":").map(Number);
  const guess = Date.parse(`${date}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
  const parts = (ms) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  const p = parts(guess);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return new Date(guess - (asUtc - guess)).toISOString();
}

/** The weekday (0 Sunday … 6 Saturday) of a club day. */
const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** The next `weeks` weeks of Wednesday and Friday play days from `today`, as the contract's playDay. */
function calendar(today, weeks = 5) {
  const days = [];
  for (let i = 0; i < weeks * 7; i++) {
    const date = dayKey(Date.parse(`${today}T12:00:00Z`) + i * MS_DAY);
    const wd = weekdayOf(date);
    if (wd !== 3 && wd !== 5) continue;
    const friday = wd === 5;
    days.push({
      date,
      startTime: atClubTime(date, friday ? "19:00" : "19:30"),
      endTime: atClubTime(date, friday ? "21:30" : "21:30"),
      location: friday ? "Harbour Sports Hall" : "Eastside Badminton Centre",
      spots: friday ? 6 : 9,
      closed: false,
      paused: false,
      bookable: i < 21,
      // The membership is for Fridays; Wednesdays are casual spots.
      included: friday,
      absent: false,
      booked: !friday && days.filter((d) => !d.included).length === 0,
    });
  }
  return days;
}

// -- people ------------------------------------------------------------------

const initialsOf = (name) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const PEOPLE = [
  { id: 1, name: "Mia Hartley" },
  { id: 2, name: "Linh Tran" },
  { id: 3, name: "Minh Nguyen" },
  { id: 4, name: "Hana Park" },
  { id: 5, name: "Tom Wells" },
  { id: 6, name: "Priya Shah" },
  { id: 7, name: "An Le" },
  { id: 8, name: "Jo Ellis" },
  { id: 9, name: "Sam Carter" },
  { id: 10, name: "Kai Mercer" },
];
const person = (id) => PEOPLE.find((p) => p.id === id);
const chip = (id, rank, seat = null, tarnishing = false) => ({ id, name: person(id).name, initials: initialsOf(person(id).name), rank, seat, tarnishing });
const pair = (id, a, b, name = null) => ({ id, name, players: [a, b], avgRank: (a.rank + b.rank) / 2 });

// -- the answers ---------------------------------------------------------------

/**
 * Builds the demo club's answers for one day and language. Returns
 * `answer(method, path, search)`: the JSON for an API call, or null for a call
 * the demo has no answer for (the script stops on those).
 */
export function demoApi({ now, lang, apiBase }) {
  const today = dayKey(now);
  const iso = (ms) => new Date(ms).toISOString();
  const ago = (hours) => iso(now - hours * 3_600_000);
  const vi = lang === "vi";
  const cal = calendar(today);

  const me = { id: 1, email: "mia.hartley@review.example", firstName: "Mia", lastName: "Hartley", displayName: "Mia Hartley" };

  const config = {
    club: {
      slug: CLUB.slug,
      name: CLUB.name,
      country: "NZ",
      region: "oceania",
      timezone: CLUB.timezone,
      currency: CLUB.currency,
      currencyExponent: 2,
      languages: ["en", "vi"],
      paymentMode: "online",
      sports: ["badminton"],
      webUrl: null,
      stripeKey: null,
    },
    apiBase,
    modules: ["arena", "vision", "memberships", "social"],
    theme: null, // filled by the script from packages/ui (the club's colours)
    terms: { pointsName: "Wolf Points", visionName: "Wolf Vision", alphaName: "Alpha", silverName: "Silver", localized: {} },
    settings: {
      playDays: { bookingWindowDays: 21, bookingCutoffHour: 12 },
      memberships: { days: ["friday", "wednesday"] },
      donations: { minAmount: 500, maxAmount: 50000 },
    },
  };

  const meHome = {
    player: { firstName: me.firstName, lastName: me.lastName, displayName: me.displayName, initials: "MH", avatarUrl: null },
    membership: {
      plan: "quarterly",
      day: "friday",
      status: "active",
      periodStart: dayKey(now - 38 * MS_DAY),
      periodEnd: dayKey(now + 52 * MS_DAY),
      autoRenews: true,
      method: "card",
      daysLeft: 8,
      next: null,
    },
    join: null,
    casualPrice: 1200,
    stats: { streak: 6, monthRank: 3 },
    calendar: cal,
    inbox: {
      unread: 1,
      latest: [
        { id: 11, subject: vi ? "Buổi tối thứ Sáu: sân số 3 và 4" : "Friday night: courts 3 and 4", preview: vi ? "Chào mọi người, thứ Sáu này mình dùng sân 3 và 4." : "Hi all, this Friday we have courts 3 and 4.", unread: true, lastMessageAt: ago(5) },
        { id: 10, subject: vi ? "Giải nội bộ tháng này" : "This month's club night", preview: vi ? "Danh sách đã chốt, hẹn gặp các bạn." : "The draw is set, see you there.", unread: false, lastMessageAt: ago(52) },
      ],
    },
    welcome: false,
  };

  // The ladder: Mia is 3rd, in the Alpha seat's reach.
  const rows = [
    [2, 1, "alpha", 412, 160, 140, 112],
    [3, 2, "alpha", 388, 150, 138, 100],
    [1, 3, "silver", 341, 150, 121, 70],
    [4, 4, "silver", 322, 140, 102, 80],
    [5, 5, "silver", 297, 120, 107, 70],
    [6, 6, null, 266, 110, 96, 60],
    [7, 7, null, 241, 100, 81, 60],
    [8, 8, null, 219, 90, 79, 50],
    [9, 9, null, 188, 90, 58, 40],
    [10, 10, null, 160, 80, 50, 30],
  ].map(([id, rank, seat, value, play, rr, challenges]) => ({
    rank, playerId: id, name: person(id).name, initials: initialsOf(person(id).name), avatarUrl: null, value, play, rr, challenges, index: rank, seat, tarnishing: id === 9,
  }));
  const board = {
    source: "all",
    // All time: the board the app opens on (apps/app/src/lib/board-search.ts), shaped as
    // packages/core/src/stats-periods.ts answers it, so the heading matches the pressed button.
    period: "lifetime",
    range: { period: "lifetime", key: "all", start: null, end: null },
    prevKey: null,
    nextKey: null,
    isCurrent: true,
    rows,
    me: { id: 1, visible: true, hiddenRank: null, ladder: { index: 3, wpTotal: 341 } },
  };

  const mia = chip(1, 3, "silver");
  const linh = chip(2, 1, "alpha");
  const minh = chip(3, 2, "alpha");
  const hana = chip(4, 4, "silver");
  const tom = chip(5, 5, "silver");
  const priya = chip(6, 6);
  const an = chip(7, 7);
  const jo = chip(8, 8);
  const myPair = pair(21, mia, hana, vi ? "Sói đôi" : "Net Ninjas");
  const topPair = pair(22, linh, minh, "The Crown");
  const midPair = pair(23, tom, priya);
  const newPair = pair(24, an, jo);
  const challenge = (id, status, posting, accepting, extra = {}) => ({
    id, status, posting, accepting, note: null, availableUntil: iso(now + 3 * MS_DAY), postedAt: ago(20), acceptedAt: accepting ? ago(8) : null, checkedInAt: null,
    scorePosting: null, scoreAccepting: null, retiredBy: null, enteredByMySide: null, mySide: null, blocker: null, h2h: null, offer: null, crownMatch: false, hasStats: false, tracking: null, ...extra,
  });
  const arena = {
    now: iso(now),
    signedIn: true,
    sandbox: false,
    minGameMinutes: 8,
    me: {
      id: 1,
      name: me.displayName,
      initials: "MH",
      rank: { wpTotal: 341, wpPlayDays: 150, wpRoundRobin: 121, wpChallenges: 70, wpBonuses: 0, wp90: 124, wp60: 90, earned: 3, shown: 3, tarnishing: false, daysToSlip: null, progress: 0.62, seat: "silver" },
      rankUp: null,
      pair: { ...myPair, record: { won: 9, lost: 4, streak: 3 } },
      incomingRequest: null,
      outgoingRequest: null,
      achievements: {},
      after: [],
    },
    counts: { up: 2, live: 1, week: 7 },
    crown: { pair: topPair, since: ago(24 * 9), defences: 4 },
    packLeader: { player: chip(3, 2, "alpha"), games: 14 },
    champion: { player: linh, wp: 412, key: today.slice(0, 7) },
    hot: { player: mia, streak: 3 },
    live: [challenge(31, "live", midPair, newPair, { checkedInAt: ago(0.3), tracking: { rallies: 14, hits: 168, quality: 0.91 } })],
    open: [
      challenge(32, "open", topPair, null, { note: vi ? "Tối thứ Sáu, ai dám?" : "Friday night, anyone brave?", crownMatch: true, offer: { giantKiller: false, newRival: false, crown: true }, blocker: null }),
      challenge(33, "open", midPair, null, { offer: { giantKiller: true, newRival: false, crown: false }, h2h: { won: 1, lost: 2 } }),
    ],
    mine: [challenge(34, "open", myPair, null, { mySide: "posting", note: vi ? "Tối thứ Tư, ai nhận?" : "Wednesday night, who is in?" })],
    myFeed: [
      { kind: "result", id: 41, at: ago(2), winners: myPair, losers: newPair, scoreW: 21, scoreL: 15, retired: false, stickers: [], hasStats: true },
    ],
    feed: [
      { kind: "result", id: 41, at: ago(2), winners: myPair, losers: newPair, scoreW: 21, scoreL: 15, retired: false, stickers: [], hasStats: true },
      { kind: "rankup", at: ago(6), player: hana, rank: 4 },
      { kind: "result", id: 40, at: ago(22), winners: topPair, losers: midPair, scoreW: 21, scoreL: 18, retired: false, stickers: [], hasStats: false },
    ],
  };

  const membershipState = {
    membership: {
      plan: "quarterly", day: "friday", status: "active", periodStart: meHome.membership.periodStart, periodEnd: meHome.membership.periodEnd,
      recurring: true, cancelAtPeriodEnd: false, method: "card", manageable: true, continuation: null, daysLeft: 8,
    },
    prices: { monthly: 6800, quarterly: 18000 },
    days: ["friday", "wednesday"],
    pausedDays: [],
    streak: 6,
    monthRank: 3,
  };
  const billing = {
    card: { brand: "visa", last4: "4242", expMonth: 8, expYear: 2029 },
    nextCharge: { date: meHome.membership.periodEnd, amountCents: 18000 },
    pendingChange: null,
    receipts: [
      { date: meHome.membership.periodStart, amountCents: 18000, description: vi ? "Thành viên theo quý" : "Quarterly membership", url: null, refunded: false },
    ],
  };

  const vision = { trial: true, trialEnds: "2027-03-31", pass: null, prices: { live: 0, upload: 0 }, testMode: false };

  const author = (id) => ({ publicId: `pubid${String(id).padStart(7, "0")}`, displayName: person(id).name, avatarUrl: null });
  const club = { slug: CLUB.slug, name: CLUB.name };
  const post = (id, kind, by, hours, extra = {}) => ({
    id, kind, state: "visible", author: author(by), club, body: null, kudos: 0, kudosByMe: false, comments: 0, createdAt: ago(hours), mine: by === 1, ...extra,
  });
  const names = (ids) => ids.map((i) => person(i).name);
  const feed = {
    posts: [
      post(52, "match", 1, 2, {
        body: vi ? "Thắng ba set liên tiếp, cảm ơn Hana!" : "Three straight wins tonight, thanks Hana!",
        match: { partner: "Hana Park", opponents: names([7, 8]), score: "21-15", won: true },
        kudos: 9, kudosByMe: true, comments: 3,
      }),
      post(51, "rank_up", 4, 6, { rankIndex: 4, kudos: 12, comments: 2 }),
      post(50, "text", 3, 20, {
        body: vi ? "Thứ Sáu này có ai muốn tập đôi trước giờ chơi không? Mình đến sớm 30 phút." : "Anyone up for some doubles drills before play on Friday? I'm there 30 minutes early.",
        kudos: 7, comments: 5,
      }),
      post(49, "match", 2, 22, { match: { partner: "Minh Nguyen", opponents: names([5, 6]), score: "21-18", won: true }, kudos: 6, comments: 1 }),
    ],
    next: null,
  };
  const socialMe = {
    access: "on",
    profile: { publicId: author(1).publicId, displayName: me.displayName, bio: null, visibility: "club", avatarUrl: null, joinedAt: ago(24 * 20) },
    rulesVersion: "1",
    rulesCurrent: true,
    clubs: [{ id: 1, slug: CLUB.slug, name: CLUB.name }],
    limits: { displayName: 40, bio: 300, post: 1000, comment: 500, reportDetails: 1000 },
    safetyContact: "safety@luvallplay.com",
  };

  const profile = {
    email: me.email, firstName: me.firstName, lastName: me.lastName, displayName: me.displayName, customDisplayName: false, defaultDisplayName: me.displayName,
    lang, phone: null, phoneVerified: false, avatarUrl: null, leaderboardVisible: true,
  };

  const playerStats = {
    attended: { month: 6, quarter: 21, year: 74, lifetime: 74 },
    ranks: { month: { attendance: 3, rr: 2 }, quarter: { attendance: 2, rr: 3 }, year: { attendance: 4, rr: 3 }, lifetime: { attendance: 4, rr: 3 } },
    streak: { current: 6, best: 11 },
    rr: { days: 12, points: 96, wins: 31, losses: 14, bestPlacing: 1 },
    attendedDates: [],
    clubDates: [],
    rrHistory: [],
  };

  // path (after /api/v1/app) → answer; contract ids are the keys script.mjs validates against.
  return function answer(method, path) {
    const p = path.replace(/\/+$/, "");
    const c = `/clubs/${CLUB.slug}`;
    if (method === "GET") {
      if (p === "/auth/session") return ["auth.session", { player: { id: 1, email: me.email, firstName: me.firstName, lastName: me.lastName, displayName: me.displayName, lang, uiLang: lang, avatarUrl: null, phoneVerified: false }, signedInAt: ago(24) }];
      if (p === "/auth/methods") return ["auth.methods", { apple: true }];
      if (p === "/clubs") return ["clubs.list", { clubs: [{ slug: CLUB.slug, name: CLUB.name, role: "member", status: "active", region: "oceania", apiBase, canOpenAdmin: false }] }];
      if (p === `${c}/config`) return ["clubs.config", config];
      if (p === c + "/me") return ["me.home", meHome];
      if (p === c + "/me/stats") return ["player.stats", playerStats];
      if (p === c + "/arena") return ["arena.state", arena];
      if (p === c + "/leaderboard") return ["leaderboard.board", board];
      if (p === c + "/vision") return ["vision.status", vision];
      if (p === c + "/membership") return ["membership.state", membershipState];
      if (p === c + "/membership/billing") return ["membership.billing", billing];
      if (p === "/social/me") return ["social.me", socialMe];
      if (p === "/social/feed") return ["social.feed", feed];
      if (p === "/account/profile") return ["account.profile", profile];
    }
    return null;
  };
}
