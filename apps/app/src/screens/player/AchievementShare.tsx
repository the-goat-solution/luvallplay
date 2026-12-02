// "Share" on an achievement the person has: the card as a picture made to be
// shared (lib/achievement-picture.ts), then "Post to the club feed" (where the
// club has Social and they have joined: the picture goes up like any post's
// photo, with its check, and the caption is theirs to change) or "Share image…"
// (the phone's share sheet with the JPEG; in a browser that can't share files,
// a download). Loaded only when "Share" is tapped (AchievementSheet.tsx).
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { achievementArt, artSetOf } from "@luvallplay/core/rank-art";
import type { AchievementKey } from "@luvallplay/core/ranks";
import { Icon } from "../../components/Icon.tsx";
import { useCurrentClub, useSession, useT } from "../../hooks.tsx";
import { canPostToFeed, pictureFileName } from "../../lib/achievement-share.ts";
import { drawAchievementPicture } from "../../lib/achievement-picture.ts";
import { canShareImage, shareImage } from "../../lib/native/files.ts";
import { uploadPostPhoto, useSocialActions, useSocialMe } from "../social/data.ts";
import { useArenaT } from "../arena/words.ts";
import { useAchT } from "./useAchT.ts";

type Status = { kind: "idle" } | { kind: "busy" } | { kind: "done"; key: "share_posted" | "share_held" } | { kind: "error" };

export function AchievementShare({ kind, name, how, player, date, onBack, onClose }: {
  kind: AchievementKey;
  name: string;
  how: string;
  player: string;
  date: string;
  onBack: () => void;
  onClose: () => void;
}) {
  const { slug, config } = useCurrentClub();
  const app = useT(config);
  const { t } = useAchT();
  const { t: arena } = useArenaT();
  const club = config?.club.name ?? "";
  const set = artSetOf(config?.theme.artSet);
  const social = useSocialMe();
  const { post } = useSocialActions();
  const queryClient = useQueryClient();
  const playerId = useSession().data?.player.id ?? null;
  const space = social.state === "on" ? social.data?.clubs.find((s) => s.slug === slug) ?? null : null;
  const mode = social.data?.photoUpload ?? null;
  const canPost = canPostToFeed({ socialOn: social.state === "on", space, photoMode: mode, playerId });
  const [caption, setCaption] = useState(() => t("caption_text", { name }));
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const busy = status.kind === "busy";
  const fileName = pictureFileName(name);
  const input = useMemo(
    () => ({ club, label: t("picture_label"), name, how, art: achievementArt(kind, "lg", "share", set), player, date, footer: `${club} · ${app("brand")}` }),
    [club, t, name, how, kind, set, player, date, app],
  );

  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    let live = true;
    let url: string | null = null;
    setFailed(false);
    drawAchievementPicture(input).then(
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

  const toFeed = async () => {
    if (!picture || !space || !mode || playerId === null) return;
    setStatus({ kind: "busy" });
    try {
      const photo = await uploadPostPhoto(space.id, playerId, new File([picture.blob], fileName, { type: "image/jpeg" }), mode);
      if (photo.status === "rejected") throw new Error("rejected");
      const r = await post.mutateAsync({ clubId: space.id, body: caption.trim() || null, photoId: photo.id });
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
      // Clear an earlier error only: a "Posted" stays, so the post button can't come back.
      setStatus((s) => (s.kind === "error" ? { kind: "idle" } : s));
    } catch {
      setStatus({ kind: "error" });
    }
  };

  return (
    <div className="stack share-rank ach-share">
      <div className="ach-share-head">
        <button type="button" className="icon-button" aria-label={t("back")} onClick={onBack}><Icon name="chevronLeft" size={22} /></button>
        <h2 ref={heading} tabIndex={-1}>{t("share_title")}</h2>
      </div>
      <figure className="share-rank-preview">
        {picture ? (
          <img src={picture.url} width={1080} height={1350} alt={t("picture_alt", { name, player, date })} />
        ) : failed ? (
          <p className="notice notice-error" role="alert">{app("share_failed")}</p>
        ) : (
          <div className="share-rank-wait" aria-busy="true"><span className="muted small">{app("share_making")}</span></div>
        )}
      </figure>
      {canPost && status.kind !== "done" && (
        <label className="field">
          {t("caption")}
          <textarea value={caption} maxLength={500} rows={2} disabled={busy} onChange={(e) => setCaption(e.target.value)} aria-describedby="ach-caption-hint" />
          <span className="field-hint muted small" id="ach-caption-hint">{t("caption_hint")}</span>
        </label>
      )}
      <div className="share-rank-actions">
        {canPost && status.kind !== "done" && (
          <button type="button" className="button button-accent" disabled={!picture || busy} onClick={() => void toFeed()}>
            <Icon name="comment" size={20} />
            {busy ? app("share_posting") : app("share_feed")}
          </button>
        )}
        <button type="button" className="button" disabled={!picture || busy} onClick={() => void more()}>
          <Icon name="share" size={20} />
          {canShareImage() ? t("share_image") : t("download_image")}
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
