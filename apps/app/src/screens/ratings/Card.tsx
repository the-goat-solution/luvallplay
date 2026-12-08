// The "Skill ratings" card (module `ratings`, build sheet item 2.2): the way in
// to the club's rating board and your own profile, from the club's Play page,
// the Compete board and My stats. A chunk of its own (React.lazy where it is
// shown), so neither the first screen nor a club without the module carries
// it; with the module off it draws nothing and asks the server nothing.
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { useRatingsApi, useRatingsT } from "./data.ts";
import "../../styles/ratings.css";

export default function RatingsCard() {
  const { on } = useRatingsApi();
  const t = useRatingsT();
  if (!on) return null;
  return (
    <section className="card stack" aria-labelledby="club-ratings" data-section="ratings">
      <div className="card-head">
        <h2 id="club-ratings">{t("title")}</h2>
        <Link to="/ratings" className="button button-quiet button-small">
          {t("see_all")}
          <Icon name="chevronRight" size={18} />
        </Link>
      </div>
      <p className="muted">{t("card_lead")}</p>
    </section>
  );
}
