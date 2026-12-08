import { sql } from "./database";
import { BOARD_STATUSES_FOR_EVERYONE, BOARD_STATUSES_FOR_PLAYERS } from "./arena-board-rules";
import { buildFeeds } from "./arena-feeds";
import { playerWord } from "./club-terms";
import {
  ARENA_SANDBOX,
  MIN_GAME_MINUTES,
  T,
  acceptBlocker,
  achievementsOf,
  historyFor,
  avgRank,
  bonusesOnOffer,
  headToHead,
  loadWorld,
  loadWorldCached,
  packLeader,
  pairRecord,
  seasonChampion,
  syncPlayerRank,
  type ChallengeRow,
  type PlayerRank,
  type World,
} from "./arena-db";
import { achievementProgressFrom, type AchievementKey, type AchievementProgress, type Seat } from "./ranks";

// One JSON snapshot of the Arena for a viewer (signed in or not). The page
// renders it on the server, then polls /api/arena for fresh copies.

export type PlayerChip = { id: number; name: string; initials: string; avatarUrl: string | null; rank: number; seat: Seat | null; tarnishing: boolean };
export type PairView = { id: number; name: string | null; players: [PlayerChip, PlayerChip]; avgRank: number };
export type ChallengeView = {
  id: number;
  status: ChallengeRow["status"];
  /** Doubles (pair against pair) or singles (one against one: each side's two chips are the same player). */
  format: ChallengeRow["format"];
  /** Who a singles challenge was sent to (they accept or decline it); null in doubles. */
  invited: PlayerChip | null;
  posting: PairView;
  accepting: PairView | null;
  note: string | null;
  availableUntil: string;
  postedAt: string;
  acceptedAt: string | null;
  checkedInAt: string | null;
  scorePosting: number | null;
  scoreAccepting: number | null;
  retiredBy: "posting" | "accepting" | null;
  enteredByMySide: boolean | null;
  mySide: "posting" | "accepting" | null;
  blocker: string | null;
  h2h: { won: number; lost: number } | null;
  offer: { giantKiller: boolean; newRival: boolean; crown: boolean } | null;
  crownMatch: boolean;
  /** Match Analyzer stats were saved for this game. */
  hasStats: boolean;
  /** A phone is tracking this game with Wolf Vision right now (only games where one was set up). */
  tracking: { rallies: number; hits: number; quality: number } | null;
};
export type FeedItem =
  | { kind: "result"; id: number; at: string; format: ChallengeRow["format"]; winners: PairView; losers: PairView; scoreW: number | null; scoreL: number | null; retired: boolean; stickers: string[]; hasStats: boolean }
  | { kind: "rankup"; at: string; player: PlayerChip; rank: number };
export type AfterGame = {
  challengeId: number;
  /** Singles: no pair to keep or put back up (the card asks nothing). */
  format: ChallengeRow["format"];
  won: boolean;
  total: number;
  base: number;
  giantKiller: number;
  newRival: number;
  hotStreak: number;
  crownBounty: number;
  scoreFor: number | null;
  scoreAgainst: number | null;
  retired: boolean;
  opponents: PairView;
  partner: PlayerChip;
};
export type MeView = {
  id: number;
  name: string;
  initials: string;
  avatarUrl: string | null;
  rank: PlayerRank;
  rankUp: { from: number; to: number } | null;
  pair: (PairView & { record: { won: number; lost: number; streak: number } }) | null;
  incomingRequest: PlayerChip | null;
  outgoingRequest: PlayerChip | null;
  achievements: Partial<Record<AchievementKey, string>>;
  /** Counted-up achievements: how far on (3 of 10 pairs). */
  progress: Partial<Record<AchievementKey, AchievementProgress>>;
  after: AfterGame[];
};
export type ArenaState = {
  now: string;
  signedIn: boolean;
  sandbox: boolean;
  minGameMinutes: number;
  me: MeView | null;
  counts: { up: number; live: number; week: number };
  crown: { pair: PairView; since: string; defences: number } | null;
  packLeader: { player: PlayerChip; games: number } | null;
  champion: { player: PlayerChip; wp: number; key: string } | null;
  hot: { player: PlayerChip; streak: number } | null;
  live: ChallengeView[];
  open: ChallengeView[];
  mine: ChallengeView[];
  feed: FeedItem[];
  /** Your own games and rank-ups, newest first (the Arena's "Mine" filter); empty when signed out. */
  myFeed: FeedItem[];
};

export async function buildArenaState(viewer: { id: number } | null, opts: { maxAgeMs?: number } = {}): Promise<ArenaState> {
  const world = opts.maxAgeMs ? await loadWorldCached(opts.maxAgeMs) : await loadWorld();
  // What the club calls a player ("Wolf"), for someone who keeps their name hidden.
  const anonymous = playerWord();
  const chip = (id: number): PlayerChip => {
    const p = world.players.get(id);
    const r = world.ranks.get(id);
    const hidden = !viewer && p && !p.visible;
    return {
      id,
      name: hidden || !p ? anonymous : p.name,
      initials: hidden || !p ? anonymous.charAt(0) : p.initials,
      // A photo only for a player who shows themselves (the leaderboard's own rule; you always see your own), never for one kept anonymous.
      avatarUrl: !p || (!p.visible && p.id !== viewer?.id) ? null : p.avatarUrl ?? null,
      rank: r?.shown ?? 0,
      seat: r?.seat ?? null,
      tarnishing: r?.tarnishing ?? false,
    };
  };
  // A side: a pair's two players, or (singles) one player, whose chip is given twice (id 0: no pair) so that
  // every app that reads a side as two players still works; the app shows a singles side as one person.
  const pairView = (pairId: number | null, players: readonly number[]): PairView => ({
    id: pairId ?? 0,
    name: pairId ? (world.pairs.get(pairId)?.name ?? null) : null,
    players: [chip(players[0]), chip(players[1] ?? players[0])],
    avgRank: avgRank(world, players),
  });

  const myPair = viewer ? world.activePairOf.get(viewer.id) ?? null : null;
  const crownPairId = world.crown?.pairId ?? null;

  const view = (c: ChallengeRow): ChallengeView => {
    // The person a singles challenge was sent to is its accepting side already (they answer it).
    const mySide = viewer
      ? c.postingPlayers.includes(viewer.id)
        ? "posting"
        : c.acceptingPlayers?.includes(viewer.id) || c.invitedPlayer === viewer.id
          ? "accepting"
          : null
      : null;
    const enteredSide = c.enteredBy ? (c.postingPlayers.includes(c.enteredBy) ? "posting" : "accepting") : null;
    const singles = c.format === "singles";
    const canCompare = !singles && c.status === "open" && myPair && !mySide;
    const invitedNow = singles && c.status === "open" && viewer?.id === c.invitedPlayer;
    return {
      id: c.id,
      status: c.status,
      format: c.format,
      invited: c.invitedPlayer ? chip(c.invitedPlayer) : null,
      posting: pairView(c.postingPair, c.postingPlayers),
      accepting: c.acceptingPair && c.acceptingPlayers ? pairView(c.acceptingPair, c.acceptingPlayers) : null,
      note: c.note,
      availableUntil: c.availableUntil,
      postedAt: c.postedAt,
      acceptedAt: c.acceptedAt,
      checkedInAt: c.checkedInAt,
      scorePosting: c.scorePosting,
      scoreAccepting: c.scoreAccepting,
      retiredBy: c.retiredBy,
      enteredByMySide: mySide && enteredSide ? enteredSide === mySide : null,
      mySide,
      blocker: viewer && c.status === "open" ? acceptBlocker(world, c, viewer.id) : null,
      h2h: canCompare ? headToHead(world, myPair!.players, c.postingPlayers) : invitedNow ? headToHead(world, [viewer!.id], c.postingPlayers) : null,
      offer: canCompare
        ? { ...bonusesOnOffer(world, myPair!.players, c.postingPlayers), crown: c.postingPair === crownPairId }
        : invitedNow
          ? { ...bonusesOnOffer(world, [viewer!.id], c.postingPlayers), crown: false }
          : null,
      crownMatch: !singles && crownPairId !== null && (c.postingPair === crownPairId || c.acceptingPair === crownPairId),
      hasStats: world.statsFor.has(c.id),
      tracking: world.trackingFor.get(c.id) ?? null,
    };
  };

  // What everyone sees, what each player sees of their own, and the feed: lib/arena-board-rules.ts (blocking reads the same).
  const everyone: readonly string[] = BOARD_STATUSES_FOR_EVERYONE;
  // Singles challenges are sent to one person: never on the board for everyone, only in the two people's own list.
  const open = world.challenges
    .filter((c) => c.status === "open" && c.format === "doubles" && everyone.includes(c.status))
    .sort((a, b) => Number(b.postingPair === crownPairId) - Number(a.postingPair === crownPairId) || b.postedAt.localeCompare(a.postedAt))
    .map(view);
  const live = world.challenges.filter((c) => c.status === "live" && everyone.includes(c.status)).map(view);
  const mine = viewer
    ? world.challenges
        .filter((c) => (BOARD_STATUSES_FOR_PLAYERS as readonly string[]).includes(c.status))
        .filter((c) => c.postingPlayers.includes(viewer.id) || c.acceptingPlayers?.includes(viewer.id) || (c.status === "open" && c.invitedPlayer === viewer.id))
        .map(view)
    : [];

  // Feed: recent results and rank-ups, and the viewer's own (lib/arena-feeds.ts).
  const { feed, myFeed } = buildFeeds(world, viewer, pairView, chip);

  const weekAgo = Date.now() - 7 * 86_400_000;
  const counts = {
    up: open.length,
    live: live.length,
    week: world.challenges.filter((c) => c.status === "completed" && c.completedAt && Date.parse(c.completedAt) > weekAgo).length,
  };

  let hot: ArenaState["hot"] = null;
  for (const [id, streak] of world.streakOf) {
    if (streak >= 3 && (!hot || streak > hot.streak)) hot = { player: chip(id), streak };
  }
  const leader = packLeader(world);
  const champ = seasonChampion(world);
  const crownPair = world.crown;

  return {
    now: new Date().toISOString(),
    signedIn: Boolean(viewer),
    sandbox: ARENA_SANDBOX,
    minGameMinutes: MIN_GAME_MINUTES,
    me: viewer ? await meView(world, viewer.id, pairView, chip) : null,
    counts,
    crown: crownPair ? { pair: pairView(crownPair.pairId, crownPair.players), since: crownPair.since, defences: crownPair.defences } : null,
    packLeader: leader ? { player: chip(leader.playerId), games: leader.games } : null,
    champion: champ ? { player: chip(champ.playerId), wp: champ.wp, key: champ.key } : null,
    hot,
    live,
    open,
    mine,
    feed: feed.slice(0, 14),
    myFeed,
  };
}

async function meView(
  world: World,
  id: number,
  pairView: (pairId: number | null, players: readonly number[]) => PairView,
  chip: (id: number) => PlayerChip,
): Promise<MeView | null> {
  const p = world.players.get(id);
  const rank = world.ranks.get(id);
  if (!p || !rank) return null;
  const pair = world.activePairOf.get(id);

  const [{ seen, polishedAt }, incoming, outgoing, answered] = await Promise.all([
    syncPlayerRank(world, id),
    sql.query(
      `SELECT consumed_by FROM ${T.codes} WHERE purpose = 'pair' AND owner_id = $1 AND status = 'requested' AND expires_at > NOW() ORDER BY id DESC LIMIT 1;`,
      [id],
    ),
    sql.query(
      `SELECT owner_id FROM ${T.codes} WHERE purpose = 'pair' AND consumed_by = $1 AND status = 'requested' AND expires_at > NOW() ORDER BY id DESC LIMIT 1;`,
      [id],
    ),
    sql.query(`SELECT challenge_id FROM ${T.after} WHERE player_id = $1;`, [id]),
  ]);
  const answeredIds = new Set(answered.rows.map((r) => r.challenge_id as number));

  const after: AfterGame[] = [];
  const recentCut = Date.now() - 3 * 86_400_000;
  for (const r of world.results.filter((x) => x.playerId === id)) {
    const c = world.challenges.find((x) => x.id === r.challengeId)!;
    if (answeredIds.has(c.id) || !c.completedAt || Date.parse(c.completedAt) < recentCut) continue;
    const posting = c.postingPlayers.includes(id);
    const opp = posting ? pairView(c.acceptingPair, c.acceptingPlayers!) : pairView(c.postingPair, c.postingPlayers);
    const mine = posting ? c.postingPlayers : c.acceptingPlayers!;
    after.push({
      challengeId: c.id,
      format: c.format,
      won: r.won,
      total: r.total,
      base: r.base,
      giantKiller: r.giantKiller,
      newRival: r.newRival,
      hotStreak: r.hotStreak,
      crownBounty: r.crownBounty,
      scoreFor: c.retiredBy ? null : r.pointsFor,
      scoreAgainst: c.retiredBy ? null : r.pointsAgainst,
      retired: Boolean(c.retiredBy),
      opponents: opp,
      partner: chip(mine.find((x) => x !== id) ?? id),
    });
  }

  const history = historyFor(world, id);
  return {
    id,
    name: p.name,
    initials: p.initials,
    avatarUrl: p.avatarUrl ?? null,
    rank,
    rankUp: rank.earned > seen ? { from: seen, to: rank.earned } : null,
    pair: pair ? { ...pairView(pair.id, pair.players), record: pairRecord(world, pair.id) } : null,
    incomingRequest: incoming.rows[0] ? chip(incoming.rows[0].consumed_by) : null,
    outgoingRequest: outgoing.rows[0] ? chip(outgoing.rows[0].owner_id) : null,
    achievements: achievementsOf(world, id, polishedAt, history),
    progress: achievementProgressFrom(history),
    after,
  };
}
