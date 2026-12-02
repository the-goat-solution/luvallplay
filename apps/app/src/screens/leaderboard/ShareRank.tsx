// "Share" on the person's own rank (their card on the Leaderboard, the rank on
// the Player tab): the card as a picture made to be shared (lib/rank-picture.ts),
// in the share sheet an achievement's "Share" uses too (social/SharePicture.tsx):
// a caption that is theirs to change ("{rank} at {club}." to start with),
// "Post to the club feed", "Share image…".
//
// Loaded only when someone opens it (LazyShareRank below), so neither the
// drawing nor Social's code is in the Leaderboard's or the Player tab's chunk.
import { useEffect, useMemo, useState } from "react";
import { LADDER } from "@luvallplay/core/ranks";
import { artSetOf, rankArt } from "@luvallplay/core/rank-art";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { useArenaT } from "../arena/words.ts";
import { usePlayerCard, type Card } from "./data.ts";
import { drawRankPicture } from "../../lib/rank-picture.ts";
import { SharePicture, type Picture } from "../social/SharePicture.tsx";

function usePicture(c: Card | undefined) {
  const { config } = useCurrentClub();
  const app = useT(config);
  const { t, rank } = useArenaT();
  const [picture, setPicture] = useState<Picture | null>(null);
  const [failed, setFailed] = useState(false);
  const club = config?.club.name ?? "";
  const set = artSetOf(config?.theme.artSet);
  const input = useMemo(() => {
    if (!c) return null;
    const index = Math.max(0, Math.min(LADDER.length - 1, c.rankIndex));
    return {
      name: c.name,
      initials: c.initials,
      avatarUrl: c.avatarUrl ?? null,
      rank: rank(c.rankIndex),
      rankArt: rankArt(index, "lg", "share", set),
      seat: c.seat ? app(c.seat === "alpha" ? "lb_alpha" : "lb_silver") : null,
      stats: [
        { value: String(c.wpTotal), label: t("card_wp_total", { n: "" }).trim() },
        { value: String(c.wp90), label: t("card_wp_90", { n: "" }).trim() },
      ],
      form: c.form.slice(-5) as ("W" | "L")[],
      formLabel: t("card_form"),
      club,
      footer: `${club} · ${app("brand")}`,
    };
  }, [c, rank, set, app, t, club]);
  useEffect(() => {
    if (!input) return;
    let live = true;
    let url: string | null = null;
    setFailed(false);
    drawRankPicture(input).then(
      (blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setPicture({ blob, url });
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [input]);
  return { picture, failed, input };
}

export function ShareRank({ id, onClose }: { id: number; onClose: () => void }) {
  const { config } = useCurrentClub();
  const app = useT(config);
  const card = usePlayerCard(id);
  const c = card.data?.card;
  const { picture, failed, input } = usePicture(c);
  return (
    <SharePicture
      title={app("share_title")}
      picture={picture && input ? picture : null}
      failed={failed || card.isError}
      alt={input ? app("share_alt", { rank: input.rank, points: input.stats[0].value + " " + input.stats[0].label }) : ""}
      fileName={`${(c?.name ?? "rank").replace(/\s+/g, "-").toLowerCase()}-rank.jpg`}
      caption={input ? app("share_post_body", { rank: input.rank, club: input.club }) : ""}
      onClose={onClose}
    />
  );
}
