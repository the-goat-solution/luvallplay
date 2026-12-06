// The club's weekly recap (build sheet item 2.5), a normal card at the top of the
// club's Community page: the week's games, the biggest rating gains, the biggest
// climb on the board, the upsets and, when one is open, the link to next week's
// poll. Read only, in-app only (no push). Fetched and drawn only here, in its
// own chunk (LazyRecapCard.tsx), so the first screen carries none of it. Names
// come from the server already filtered for this person (blocks, deleted and
// suspended people are dropped there), never ids.
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { recap as recapWords, type RecapKey } from "@luvallplay/i18n/recap";
import type { ResponseOf } from "@luvallplay/api/contract";
import { api } from "../../app.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { useWho } from "../../hooks.tsx";
import { dayLabel } from "../../lib/format.ts";
import { useNs } from "../../lib/ns-words.ts";
import { useSocialT } from "./words.ts";
import "../../styles/social-recap.css";

type Recap = NonNullable<ResponseOf<"social.clubRecap">["recap"]>;
type Person = { name: string; you: boolean };

const statusOf = (err: unknown) => (err as { status?: number } | null)?.status ?? 0;

export default function RecapCard({ clubId, slug }: { clubId: number; slug: string }) {
  const who = useWho();
  const { locale } = useSocialT();
  const w = useNs("recap", recapWords);
  const query = useQuery({
    queryKey: ["social", who, "recap", clubId],
    queryFn: ({ signal }) => api.social.clubRecap({ clubId }, { signal }),
    staleTime: 5 * 60_000,
    retry: (count, err) => ![403, 404].includes(statusOf(err)) && count < 2,
  });
  // Social is gone or paused for this person: nothing, as the rest of the page says.
  if (query.isError && [403, 404].includes(statusOf(query.error))) return null;
  if (query.isError && !query.data) return <LoadError compact onRetry={() => void query.refetch()} />;
  const recap = query.data?.recap;
  // Nothing is held in its place while it loads: most weeks of most clubs have none, and a gap that closes would jump the page.
  if (!recap) return null;
  const list = new Intl.ListFormat(locale, { style: "long", type: "conjunction" });
  const names = (people: Person[]) => list.format(people.map((p) => (p.you ? w("you") : p.name)));
  return <Body recap={recap} slug={slug} w={w} names={names} locale={locale} />;
}

function Body({ recap, slug, w, names, locale }: { recap: Recap; slug: string; w: (key: RecapKey, vars?: Record<string, string | number>) => string; names: (people: Person[]) => string; locale: string }) {
  return (
    <section className="card stack recap-card" aria-labelledby="recap-title" data-screen="club_recap">
      <div className="recap-head">
        <h2 id="recap-title">{w("title")}</h2>
        <p className="muted recap-period">{w("period", { from: dayLabel(recap.weekStart, locale), to: dayLabel(recap.weekEnd, locale) })}</p>
      </div>
      <p>{recap.matches === 1 ? w("matches_one") : w("matches", { n: recap.matches })}</p>
      {recap.movers.length > 0 && (
        <div className="recap-block">
          <h3>{w("movers_title")}</h3>
          <ol className="recap-list">
            {recap.movers.map((m, i) => (
              <li key={i} className={m.you ? "recap-you" : undefined}>
                {w("mover_line", { name: m.you ? w("you") : m.name, before: m.before, after: m.after, change: m.change })}
              </li>
            ))}
          </ol>
        </div>
      )}
      {recap.climb && (
        <div className="recap-block">
          <h3>{w("climb_title")}</h3>
          <p className={recap.climb.you ? "recap-you" : undefined}>
            {w(recap.climb.places === 1 ? "climb_line_one" : "climb_line", { name: recap.climb.you ? w("you") : recap.climb.name, places: recap.climb.places, from: recap.climb.from, to: recap.climb.to })}
          </p>
        </div>
      )}
      {recap.notable.length > 0 && (
        <div className="recap-block">
          <h3>{w("notable_title")}</h3>
          <ul className="recap-list">
            {recap.notable.map((n, i) => (
              <li key={i}>
                {w("notable_line", { winners: names(n.winners), losers: names(n.losers) })}
                <span className="muted"> {w("notable_chance", { chance: n.chance })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {recap.poll && (
        <div className="recap-block">
          <h3>{w("poll_title")}</h3>
          <Link to="/c/$club/polls/$id" params={{ club: slug, id: String(recap.poll.id) }} className="button button-small recap-poll">
            {w("poll_link", { title: recap.poll.title })}
          </Link>
        </div>
      )}
      <p className="muted recap-hint">{w("more_hint")}</p>
    </section>
  );
}
