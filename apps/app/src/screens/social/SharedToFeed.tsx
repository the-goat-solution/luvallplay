// The Arena's line under a confirmed game: "Shared to your club feed", with
// the way there. Only for someone whose game was posted: they have a
// profile under the current rules and this club has Social (lib/social's
// automatic posts ask the same). It links to the feed, where the post is
// newest: the Arena's answer doesn't carry the post's number.
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { useCurrentClub } from "../../hooks.tsx";
import { useSocialMe } from "./data.ts";
import { useSocialT } from "./words.ts";

export function SharedToFeed() {
  const { t } = useSocialT();
  const { slug } = useCurrentClub();
  const me = useSocialMe();
  if (me.state !== "on" || !me.data?.clubs.some((c) => c.slug === slug)) return null;
  return (
    <p className="small">
      <Link to="/community" className="icon-line">
        <Icon name="check" size={16} />
        {t("arena_shared")}
      </Link>
    </p>
  );
}
