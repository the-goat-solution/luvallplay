// "Share" on the person's own rank (their card on the Leaderboard, the rank on
// the Player tab): the card as a picture made to be shared (lib/rank-picture.ts),
// then "Post to the club feed" (where the club has Social and they have a
// profile: the picture goes up like any post's photo, with its check) or "More
// options", the phone's share sheet with the picture as a JPEG.
//
// Loaded only when someone opens it (LazyShareRank below), so neither the
// drawing nor Social's code is in the Leaderboard's or the Player tab's chunk.
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LADDER } from "@luvallplay/core/ranks";
import { artSetOf, rankArt } from "@luvallplay/core/rank-art";
import { useCurrentClub, useSession, useT } from "../../hooks.tsx";
import { useArenaT } from "../arena/words.ts";
import { usePlayerCard, type Card } from "./data.ts";
import { drawRankPicture } from "../../lib/rank-picture.ts";
import { shareImage } from "../../lib/native/files.ts";
import { uploadPostPhoto, useSocialActions, useSocialMe } from "../social/data.ts";
import { Icon } from "../../components/Icon.tsx";

type Status = { kind: "idle" } | { kind: "busy"; key: "share_posting" } | { kind: "done"; key: "share_posted" | "share_held" } | { kind: "error" };

function usePicture(c: Card | undefined) {
  const { config } = useCurrentClub();
  const app = useT(config);
  const { t, rank } = useArenaT();
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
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
  const { slug, config } = useCurrentClub();
  const app = useT(config);
  const { t: arena } = useArenaT();
  const card = usePlayerCard(id);
  const c = card.data?.card;
  const { picture, failed, input } = usePicture(c);
  const social = useSocialMe();
  const { post } = useSocialActions();
  const queryClient = useQueryClient();
  const playerId = useSession().data?.player.id ?? null;
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const space = social.state === "on" ? social.data?.clubs.find((s) => s.slug === slug) ?? null : null;
  const mode = social.data?.photoUpload ?? null;
  const canPost = !!space && !!mode && playerId !== null;
  const busy = status.kind === "busy";
  const fileName = `${(c?.name ?? "rank").replace(/\s+/g, "-").toLowerCase()}-rank.jpg`;

  const toFeed = async () => {
    if (!picture || !space || !mode || playerId === null || !input) return;
    setStatus({ kind: "busy", key: "share_posting" });
    try {
      const photo = await uploadPostPhoto(space.id, playerId, new File([picture.blob], fileName, { type: "image/jpeg" }), mode);
      if (photo.status === "rejected") throw new Error("rejected");
      const r = await post.mutateAsync({ clubId: space.id, body: app("share_post_body", { rank: input.rank, club: input.club }), photoId: photo.id });
      void queryClient.invalidateQueries({ queryKey: ["photos"] });
      setStatus({ kind: "done", key: r.post.state === "held" ? "share_held" : "share_posted" });
    } catch {
      setStatus({ kind: "error" });
    }
  };
  const more = async () => {
    if (!picture) return;
    try {
      await shareImage(fileName, picture.blob);
    } catch {
      setStatus({ kind: "error" });
    }
  };

  return (
    <div className="stack share-rank">
      <h2>{app("share_title")}</h2>
      <figure className="share-rank-preview">
        {picture && input ? (
          <img src={picture.url} width={1080} height={1350} alt={app("share_alt", { rank: input.rank, points: input.stats[0].value + " " + input.stats[0].label })} />
        ) : failed || card.isError ? (
          <p className="notice notice-error" role="alert">{app("share_failed")}</p>
        ) : (
          <div className="share-rank-wait" aria-busy="true"><span className="muted small">{app("share_making")}</span></div>
        )}
      </figure>
      <div className="share-rank-actions">
        {canPost && status.kind !== "done" && (
          <button type="button" className="button button-accent" disabled={!picture || busy} onClick={() => void toFeed()}>
            <Icon name="comment" size={20} />
            {busy ? app(status.key) : app("share_feed")}
          </button>
        )}
        <button type="button" className="button" disabled={!picture || busy} onClick={() => void more()}>
          <Icon name="share" size={20} />
          {app("share_more")}
        </button>
      </div>
      <p className="small" role="status" aria-live="polite">
        {status.kind === "done" ? (
          <span className="icon-line"><Icon name="check" size={16} />{app(status.key)}</span>
        ) : status.kind === "error" ? (
          <span className="social-over">{app("share_failed")}</span>
        ) : null}
      </p>
      <div><button type="button" className="button button-quiet" onClick={onClose}>{arena("card_close")}</button></div>
    </div>
  );
}
