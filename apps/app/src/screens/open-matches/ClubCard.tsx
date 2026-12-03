// The "Open matches" card on a club's Play page and on the polls page (module
// `polls`, build sheet item 1.6): the next few games that still have a free
// slot, each a row to its own page, and "See all". A chunk of its own (React.lazy
// where it is shown), so neither the first screen nor a club without the module
// carries it. Nothing is asked of the server while the module is off.
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { usePollsApi } from "../polls/data.ts";
import { useOpenMatches, useOpenT } from "./data.ts";
import { MatchRow } from "./parts.tsx";
import "../../styles/open-matches.css";

const SHOWN = 3;

export default function OpenMatchesCard() {
  const { on } = usePollsApi();
  const t = useOpenT();
  const list = useOpenMatches();
  if (!on) return null;
  const open = (list.data?.matches ?? []).filter((m) => m.state === "open");
  return (
    <section className="card stack" aria-labelledby="club-open-matches" aria-busy={list.isPending} data-section="open-matches">
      <div className="card-head">
        <h2 id="club-open-matches">{t("title")}</h2>
        <Link to="/open-matches" className="button button-quiet button-small">
          {t("see_all")}
          <Icon name="chevronRight" size={18} />
        </Link>
      </div>
      <p className="muted">{t("card_lead")}</p>
      {list.isPending ? (
        <p className="muted">{t("loading")}</p>
      ) : list.isError && !list.data ? (
        <LoadError compact onRetry={() => void list.refetch()} />
      ) : open.length === 0 ? (
        <p className="muted">{t("empty_title")}</p>
      ) : (
        <ul className="rows">
          {open.slice(0, SHOWN).map((m) => <MatchRow key={m.id} m={m} t={t} />)}
        </ul>
      )}
    </section>
  );
}
