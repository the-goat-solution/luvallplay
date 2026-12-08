// History (opened from Me's "View all"): every play day of the person in this club, newest first, a month at a time.
// The same stats as Me's latest few (usePlayerStats), the same rows.
import { useCurrentClub, useLang, useUiLang, useT } from "../../hooks.tsx";
import { localeOf, ordinalKey } from "../../lib/format.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { failed } from "../../lib/load-state.ts";
import { usePlayerStats } from "./data.ts";
import { HistoryRows } from "./HistoryRows.tsx";
import { byMonth, playHistory } from "./history.ts";

export default function HistoryScreen() {
  const { config } = useCurrentClub();
  const t = useT(config);
  const lang = useLang();
  const dateLang = useUiLang();
  const locale = localeOf(dateLang, config?.club.country ?? "");
  const stats = usePlayerStats();
  const s = stats.data;
  const ord = (n: number) => t(ordinalKey(n), { n });
  const date = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", month: "long", year: "numeric" });
  const entries = s ? playHistory(s) : [];
  return (
    <div className="screen stack" data-screen="history" data-state={s ? "ready" : failed(stats) ? "error" : "loading"}>
      <h1 className="page-title">{t("pl_history_title")}</h1>
      {!s ? (
        failed(stats) ? <LoadError onRetry={() => void stats.refetch()} /> : <Bones spec="P.small C120 C120 C120" />
      ) : entries.length === 0 ? (
        <p className="muted">{t("pl_history_empty")}</p>
      ) : (
        <>
          <p className="muted small">{t("pl_history_count", { n: entries.length })}</p>
          {byMonth(entries).map((g) => (
            <section key={g.month} className="card stack" aria-labelledby={`history-${g.month}`}>
              <h2 id={`history-${g.month}`}>{monthName(g.month)}</h2>
              <HistoryRows entries={g.entries} t={t} ord={ord} date={date} />
            </section>
          ))}
        </>
      )}
    </div>
  );
}
