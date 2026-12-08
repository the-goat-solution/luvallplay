// The players you blocked in the club (store launch U7, Apple 1.2), each with
// Unblock: the way back for someone whose card can't be opened (they hide
// from the leaderboard, or have no points yet). Shown only when there is
// someone; nothing at all otherwise, so Settings stays as it was for most.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiForClub } from "../../app.ts";
import { useCurrentClub, useLang, useUiLang, useT, useWho } from "../../hooks.tsx";
import { deviceCountry, localeOf } from "../../lib/format.ts";
import { blockedName } from "../safety/logic.ts";

export function ClubBlocksCard() {
  const { current, slug, config } = useCurrentClub();
  const t = useT(config);
  const lang = useLang();
  const dateLang = useUiLang();
  const who = useWho();
  const queryClient = useQueryClient();
  const api = apiForClub(current?.apiBase);
  // Blocks hide notes, pair names and photos in the Arena and on the Leaderboard: only a club with the Arena asks.
  const on = !!who && !!slug && !!current && !!config?.modules.includes("arena");
  const blocks = useQuery({ queryKey: ["club-blocks", slug, who], queryFn: ({ signal }) => api.safety.blocks({ club: slug as string }, { signal }), enabled: on, staleTime: 30_000 });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const list = blocks.data?.blocked ?? [];
  if (!on || (!list.length && !done)) return null;
  const unblock = async (playerId: number, name: string) => {
    setBusy(true);
    try {
      await api.safety.unblock({ club: slug as string, id: playerId });
      setDone(t("sf_unblocked_done", { name }));
    } catch {
      setDone(t("sf_failed"));
    } finally {
      setBusy(false);
      await Promise.all(["club-blocks", "arena", "leaderboard", "player-card"].map((k) => queryClient.invalidateQueries({ queryKey: [k, slug] })));
    }
  };
  const locale = localeOf(dateLang, deviceCountry());
  return (
    <section className="card stack" aria-labelledby="club-blocks-title" id="club-blocks">
      <h2 id="club-blocks-title">{t("sf_settings_title", { club: current.name })}</h2>
      <p className="muted">{t("sf_settings_body")}</p>
      {list.length > 0 && (
        <ul className="rows">
          {list.map((b) => ({ ...b, name: blockedName(b, t) })).map((b) => (
            <li key={b.playerId} className="row">
              <span className="row-text">
                <strong>{b.name}</strong>
                <span className="muted small">{t("sf_blocked_since", { date: new Date(b.blockedAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) })}</span>
              </span>
              <button type="button" className="button button-small" disabled={busy} aria-label={t("sf_unblock", { name: b.name })} onClick={() => void unblock(b.playerId, b.name)}>
                {t("sf_unblock_short")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {done && <p className="muted small" role="status">{done}</p>}
    </section>
  );
}
