import { alphaName, pointsName, silverName } from "@/lib/club-terms";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import adminStyles from "@/components/admin/admin.module.css";
import { formatNz } from "@/components/admin/ui";
import { SubmitButton } from "@/components/admin/SubmitButton";
import { Badge, EmptyState, InfoDisclosure, Notice, PageHeader, Section, Tabs, kit, type BadgeTone } from "@/components/admin/kit";
import { ARENA_SANDBOX, adminResolve, loadWorld, type AdminOutcome, type ChallengeRow, type World } from "@/lib/arena-db";
import { LADDER, LEAGUES, rankName } from "@/lib/ranks";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";

type T = Awaited<ReturnType<typeof adminText>>["t"];

export const dynamic = "force-dynamic";

async function resolve(id: number, outcome: AdminOutcome, tab: string, formData: FormData) {
  "use server";
  await adminResolve(id, outcome, String(formData.get("reason") ?? ""));
  revalidatePath("/admin/challenges");
  const { t } = await adminText();
  const label = t(
    outcome === "void" ? "ch_done_void" : outcome === "as_entered" ? "ch_done_as_entered" : outcome === "swap" ? "ch_done_swap" : "ch_done_winner",
  );
  redirect(`/admin/challenges?${tab === "disputes" ? "" : `tab=${tab}&`}toast=${encodeURIComponent(label)}`);
}

const STATUS: Record<string, { label: AdminKey; tone: BadgeTone }> = {
  completed: { label: "ch_st_completed", tone: "good" },
  disputed: { label: "ch_st_disputed", tone: "bad" },
  live: { label: "ch_st_live", tone: "warn" },
  awaiting: { label: "ch_st_awaiting", tone: "warn" },
  accepted: { label: "ch_st_accepted", tone: "default" },
  open: { label: "ch_st_open", tone: "default" },
  void: { label: "ch_st_void", tone: "default" },
};

function names(world: World, ids: readonly number[] | null): string {
  if (!ids) return "—";
  return ids.map((id) => world.players.get(id)?.name ?? `#${id}`).join(" & ");
}

function score(world: World, c: ChallengeRow, t: T): string {
  if (c.retiredBy) return t("ch_retired", { names: names(world, c.retiredBy === "posting" ? c.postingPlayers : c.acceptingPlayers) });
  if (c.scorePosting === null || c.scoreAccepting === null) return "—";
  return `${c.scorePosting}–${c.scoreAccepting}`;
}

/** The score the other way round, winners first, for the swap confirmation. */
function swapped(world: World, c: ChallengeRow, t: T): string {
  const winners = c.scorePosting! < c.scoreAccepting! ? c.postingPlayers : c.acceptingPlayers;
  return t("ch_swapped", { names: names(world, winners), hi: Math.max(c.scorePosting!, c.scoreAccepting!), lo: Math.min(c.scorePosting!, c.scoreAccepting!) });
}

const canSwap = (c: ChallengeRow) => !c.retiredBy && c.scorePosting !== null && c.scoreAccepting !== null;

type Tab = "disputes" | "results" | "ladder";

export default async function ChallengesAdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: tabParam } = await searchParams;
  const { t, lang } = await adminText();
  const tab: Tab = tabParam === "results" || tabParam === "ladder" ? tabParam : "disputes";
  if (!process.env.POSTGRES_URL) {
    return (
      <div className={adminStyles.page}>
        <PageHeader title={t("nav_arena")} />
        <EmptyState>{t("ch_no_db")}</EmptyState>
      </div>
    );
  }
  const world = await loadWorld();
  const disputes = world.challenges.filter((c) => c.status === "disputed");
  const recent = [...world.challenges].filter((c) => !["open", "expired", "cancelled"].includes(c.status)).reverse().slice(0, 60);

  // Where every player with points lands on the ladder today.
  const counts = new Map<number, number>();
  const withPoints = [...world.ranks.entries()].filter(([, r]) => r.wpTotal > 0);
  for (const [, r] of withPoints) counts.set(r.earned, (counts.get(r.earned) ?? 0) + 1);
  const top = withPoints.sort((a, b) => b[1].wpTotal - a[1].wpTotal).slice(0, 25);
  const tabHref = (k: Tab) => (k === "disputes" ? "/admin/challenges" : `/admin/challenges?tab=${k}`);
  const points = pointsName(lang);
  const alpha = alphaName(lang);
  const silver = silverName(lang);

  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={t("nav_arena")}
        subtitle={
          <>
            {t("ch_subtitle_a")}
            <a href="/profile/arena">{t("ch_profile_arena")}</a>
            {t("ch_subtitle_b")}
          </>
        }
      />
      {ARENA_SANDBOX && (
        <Notice>
          <strong>{t("ch_sandbox_title")}</strong> {t("ch_sandbox_body")}
        </Notice>
      )}

      <Tabs
        label={t("nav_arena")}
        current={tab}
        items={[
          { key: "disputes", label: t("ch_tab_disputes"), href: tabHref("disputes"), count: disputes.length },
          { key: "results", label: t("ch_tab_results"), href: tabHref("results") },
          { key: "ladder", label: t("ch_tab_ladder"), href: tabHref("ladder") },
        ]}
      />

      {tab === "disputes" &&
        (disputes.length === 0 ? (
          <EmptyState>{t("ch_none_disputes")}</EmptyState>
        ) : (
          disputes.map((c) => {
            const a = names(world, c.postingPlayers);
            const b = names(world, c.acceptingPlayers);
            const hasScore = c.scorePosting !== null || Boolean(c.retiredBy);
            return (
              <Section key={c.id} title={t("ch_a_vs_b", { a, b })}>
                <p style={{ margin: "0 0 4px", fontSize: 14 }}>
                  {t("ch_score_entered")} <strong>{score(world, c, t)}</strong> {t("ch_entered_by", { name: world.players.get(c.enteredBy ?? 0)?.name ?? t("ch_someone") })}
                  {c.playedOn ? t("ch_played_on", { date: formatNz(c.playedOn) }) : ""}.
                </p>
                <p style={{ margin: "0 0 10px", fontSize: 14 }}>
                  {t("ch_disputed_by", { name: world.players.get(c.disputedBy ?? 0)?.name ?? t("ch_someone") })}
                  {c.disputeNote ? (
                    <>
                      : <em>“{c.disputeNote}”</em>
                    </>
                  ) : (
                    "."
                  )}
                </p>
                <div className={kit.rowActions}>
                  {hasScore && (
                    <form action={resolve.bind(null, c.id, "as_entered", "disputes")}>
                      <SubmitButton className={kit.btn} loadingText={t("common_saving")} confirmMessage={t("ch_keep_confirm", { score: score(world, c, t) })}>
                        {t("ch_keep")}
                      </SubmitButton>
                    </form>
                  )}
                  {canSwap(c) && (
                    <form action={resolve.bind(null, c.id, "swap", "disputes")}>
                      <SubmitButton className={kit.btnSecondary} loadingText={t("ch_swapping")} confirmMessage={t("ch_swap_confirm", { what: swapped(world, c, t) })}>
                        {t("ch_swap")}
                      </SubmitButton>
                    </form>
                  )}
                  <form action={resolve.bind(null, c.id, "posting", "disputes")}>
                    <SubmitButton className={kit.btnSecondary} loadingText={t("common_saving")} confirmMessage={t("ch_make_winners", { name: a })}>
                      {t("ch_won", { name: a })}
                    </SubmitButton>
                  </form>
                  <form action={resolve.bind(null, c.id, "accepting", "disputes")}>
                    <SubmitButton className={kit.btnSecondary} loadingText={t("common_saving")} confirmMessage={t("ch_make_winners", { name: b })}>
                      {t("ch_won", { name: b })}
                    </SubmitButton>
                  </form>
                </div>
                <form action={resolve.bind(null, c.id, "void", "disputes")} className={kit.toolbar} style={{ marginTop: 12, marginBottom: 0 }}>
                  <label className={kit.field} style={{ flex: "1 1 260px" }}>
                    {t("ch_void_why")}
                    <input name="reason" required placeholder={t("ch_void_ph")} className={kit.input} />
                  </label>
                  <SubmitButton className={kit.btnDanger} loadingText={t("ch_voiding")} confirmMessage={t("ch_void_match_confirm")}>
                    {t("ch_void_match")}
                  </SubmitButton>
                </form>
              </Section>
            );
          })
        ))}

      {tab === "results" &&
        (recent.length === 0 ? (
          <EmptyState>{t("ch_none_results")}</EmptyState>
        ) : (
          <div className={kit.tableWrap}>
            <table className={kit.table}>
              <caption className={kit.srOnly}>{t("ch_recent")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("ch_col_posted")}</th>
                  <th scope="col">{t("ch_col_pairs")}</th>
                  <th scope="col">{t("ch_col_score")}</th>
                  <th scope="col">{t("ch_col_status")}</th>
                  <th scope="col">
                    <span className={kit.srOnly}>{t("fin_col_actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {recent.map((c) => {
                  const st = STATUS[c.status] ? { label: t(STATUS[c.status].label), tone: STATUS[c.status].tone } : { label: c.status, tone: "default" as BadgeTone };
                  return (
                    <tr key={c.id}>
                      <td data-label={t("ch_col_posted")} style={{ whiteSpace: "nowrap" }}>
                        {formatNz(c.postedAt, true)}
                      </td>
                      <td data-label={t("ch_col_pairs")}>
                        {names(world, c.postingPlayers)} <span className={kit.muted}>{t("ch_vs")}</span> {names(world, c.acceptingPlayers)}
                      </td>
                      <td data-label={t("ch_col_score")}>
                        {score(world, c, t)}
                        {c.autoConfirmed ? <span className={kit.sub}>{t("ch_auto")}</span> : null}
                      </td>
                      <td data-label={t("ch_col_status")}>
                        <div>
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {c.voidReason ? <span className={kit.sub}>{c.voidReason}</span> : null}
                        </div>
                      </td>
                      <td data-label="">
                        {c.status === "completed" && (
                          <div className={kit.rowActions}>
                            {canSwap(c) && (
                              <form action={resolve.bind(null, c.id, "swap", "results")}>
                                <SubmitButton
                                  className={kit.btnSecondary}
                                  loadingText={t("ch_swapping")}
                                  confirmMessage={t("ch_swap_confirm2", { what: swapped(world, c, t) })}
                                >
                                  {t("ch_swap_short")}
                                </SubmitButton>
                              </form>
                            )}
                            <form action={resolve.bind(null, c.id, "void", "results")}>
                              <input type="hidden" name="reason" value="Voided by an admin" />
                              <SubmitButton className={kit.btnDanger} loadingText={t("ch_voiding")} confirmMessage={t("ch_void_result_confirm")}>
                                {t("ch_void")}
                              </SubmitButton>
                            </form>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}

      {tab === "ladder" && (
        <>
          <InfoDisclosure summary={t("ch_how", { points })}>
            <p>{t("ch_how_1", { points })}</p>
            <p>{t("ch_how_2", { points, alpha, silver })}</p>
            <p>{t("ch_how_3")}</p>
          </InfoDisclosure>
          <Section title={t("ch_per_rank", { n: withPoints.length })}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 6, fontSize: 13 }}>
              {LADDER.map((r) => (
                <div
                  key={r.index}
                  style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "6px 10px", borderRadius: 8, background: counts.get(r.index) ? "#eef4f8" : "#fafafa" }}
                >
                  <span>
                    <span className={kit.muted}>{LEAGUES[r.league][lang]} · </span>
                    {rankName(r, lang)} <span className={kit.muted}>({r.wp} WP)</span>
                  </span>
                  <strong>{counts.get(r.index) ?? 0}</strong>
                </div>
              ))}
            </div>
          </Section>
          <Section title={t("ch_top", { points })}>
            {top.length === 0 ? (
              <EmptyState>{t("ch_nobody", { points })}</EmptyState>
            ) : (
              <ol style={{ fontSize: 14, margin: 0, paddingLeft: 22, lineHeight: 1.7 }}>
                {top.map(([id, r]) => (
                  <li key={id}>
                    {world.players.get(id)?.name}: <strong>{r.wpTotal} WP</strong>, {rankName(LADDER[r.earned], lang)}
                    {r.seat ? ` · ${r.seat === "alpha" ? alpha : silver}` : ""}
                    {r.tarnishing ? ` · ${t("ch_tarnishing")}` : ""}
                    <span className={kit.sub}>
                      {t("ch_split", { a: r.wpPlayDays, b: r.wpRoundRobin, c: r.wpChallenges + r.wpBonuses })}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
