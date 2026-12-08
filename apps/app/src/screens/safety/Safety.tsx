// Report and block outside Social (store launch U7, Apple 1.2): the "···"
// on an Arena card, a pair or a player's card, and the sheets it opens. The
// report sheet is Social's own (components/ReportSheet.tsx: the reason, then
// Send), loaded only when it is opened, so a club without Social downloads
// it only if someone reports. Blocking says plainly what it does, then is
// done; the boards are fetched again so what was hidden goes at once.
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { apiForClub } from "../../app.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { OverflowMenu } from "../../components/OverflowMenu.tsx";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { cardItems, challengeItems, pairItems, type SafetyAsk, type SafetyItem } from "./logic.ts";

const ReportSheet = lazy(() => import("../../components/ReportSheet.tsx").then((m) => ({ default: m.ReportSheet })));

type Person = Extract<SafetyAsk, { kind: "block" }>;

type Ask = (ask: SafetyAsk) => void;

/** One "···" with these items, in a row of its own; nothing when there are none. */
function SafetyMenu({ items, onAsk, label }: { items: SafetyItem[]; onAsk: Ask; label: string }) {
  if (!items.length) return null;
  return (
    <div className="card-more">
      <OverflowMenu label={label} items={items.map((i) => ({ label: i.label, danger: i.danger, onSelect: () => onAsk(i.ask) }))} />
    </div>
  );
}

type Challenge = Parameters<typeof challengeItems>[0];
type Pair = Parameters<typeof pairItems>[0];
type Card = Parameters<typeof cardItems>[0];

/** The "···" of an Arena challenge (its note, its pairs' names, its players). */
export function ChallengeMore({ c, meId, onAsk }: { c: Challenge; meId: number | null; onAsk?: Ask }) {
  const t = useT(useCurrentClub().config);
  return onAsk ? <SafetyMenu label={t("sf_more")} items={challengeItems(c, meId, t)} onAsk={onAsk} /> : null;
}

/** The "···" of one pair (the crown, a result in the feed). */
export function PairMore({ pairs, meId, onAsk }: { pairs: Pair[]; meId: number | null; onAsk?: Ask }) {
  const t = useT(useCurrentClub().config);
  const items = pairs.flatMap((p) => pairItems(p, meId, t));
  return onAsk ? <SafetyMenu label={t("sf_more")} items={[...items.filter((i) => i.ask.kind === "report"), ...items.filter((i) => i.ask.kind !== "report")]} onAsk={onAsk} /> : null;
}

/** The "···" of a player's card (their photo; block or unblock). */
export function CardMore({ card, onAsk }: { card: Card; onAsk: Ask }) {
  const t = useT(useCurrentClub().config);
  return <SafetyMenu label={t("sf_more")} items={cardItems(card, t)} onAsk={onAsk} />;
}

/** The sheets and the line that says what happened, for one screen. `ask` opens one. */
export function useSafety(): { ask: (a: SafetyAsk) => void; element: ReactNode } {
  const { current, slug, config } = useCurrentClub();
  const t = useT(config);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const api = apiForClub(current?.apiBase);
  const club = slug as string;
  const [report, setReport] = useState<Extract<SafetyAsk, { kind: "report" }> | null>(null);
  const [block, setBlock] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef(0);
  const say = (ok: boolean, text: string) => {
    setMessage({ ok, text });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), 5000);
  };
  // What a block hides is left out by the server: the boards and cards are asked again.
  const refresh = () =>
    Promise.all(["arena", "leaderboard", "player-card", "open-matches", "open-match"].map((k) => queryClient.invalidateQueries({ queryKey: [k, club] })));

  const change = async (who: { playerId: number; name: string }, on: boolean) => {
    setBusy(true);
    try {
      if (on) await api.safety.block({ club, id: who.playerId });
      else await api.safety.unblock({ club, id: who.playerId });
      setBlock(null);
      say(true, t(on ? "sf_blocked_done" : "sf_unblocked_done", { name: who.name }));
      await refresh();
    } catch {
      setBlock(null);
      say(false, t("sf_failed"));
    } finally {
      setBusy(false);
    }
  };

  const ask = (a: SafetyAsk) => {
    if (a.kind === "report") setReport(a);
    else if (a.kind === "block") setBlock(a);
    // A club-feed block is lifted in Social's part of Settings (its "Blocked people").
    else if (a.kind === "social") void navigate({ to: "/profile", hash: "blocked-people" });
    else void change(a, false);
  };

  const element = (
    <>
      <div aria-live="polite" className="toast-area">
        {message && <p className={`notice${message.ok ? "" : " notice-error"}`} role={message.ok ? "status" : "alert"}>{message.text}</p>}
      </div>
      {report && (
        <Suspense fallback={null}>
          <ReportSheet
            title={report.title}
            onClose={() => setReport(null)}
            send={(reason, details) => api.safety.report({ club }, { targetType: report.type, targetId: report.id, reason, details })}
            block={report.block ? { name: report.block.name, run: () => setBlock({ kind: "block", ...report.block! }) } : undefined}
          />
        </Suspense>
      )}
      {block && (
        <Dialog label={t("sf_block_title", { name: block.name })} onClose={() => setBlock(null)}>
          <h2>{t("sf_block_title", { name: block.name })}</h2>
          <p>{t("sf_block_body")}</p>
          <div className="actions">
            <button type="button" className="button button-danger" disabled={busy} onClick={() => void change(block, true)}>{t("sf_block_confirm")}</button>
            <button type="button" className="button" onClick={() => setBlock(null)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
    </>
  );
  return { ask, element };
}
