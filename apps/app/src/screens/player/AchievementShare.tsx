// "Share" on an achievement the person has: the card as a picture made to be
// shared (lib/achievement-picture.ts), in the share sheet the rank card's
// "Share" uses too (social/SharePicture.tsx): a caption that is theirs to
// change, "Post to the club feed", "Share image…". Loaded only when "Share" is
// tapped (AchievementSheet.tsx).
import { useEffect, useMemo, useState } from "react";
import { achievementArt, artSetOf } from "@luvallplay/core/rank-art";
import type { AchievementKey } from "@luvallplay/core/ranks";
import { useCurrentClub, useT } from "../../hooks.tsx";
import { pictureFileName } from "../../lib/achievement-share.ts";
import { drawAchievementPicture } from "../../lib/achievement-picture.ts";
import { SharePicture, type Picture } from "../social/SharePicture.tsx";
import { useAchT } from "./useAchT.ts";

export function AchievementShare({ kind, name, how, player, date, onBack, onClose }: {
  kind: AchievementKey;
  name: string;
  how: string;
  player: string;
  date: string;
  onBack: () => void;
  onClose: () => void;
}) {
  const { config } = useCurrentClub();
  const app = useT(config);
  const { t } = useAchT();
  const club = config?.club.name ?? "";
  const set = artSetOf(config?.theme.artSet);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [failed, setFailed] = useState(false);
  const input = useMemo(
    () => ({ club, label: t("picture_label"), name, how, art: achievementArt(kind, "lg", "share", set), player, date, footer: `${club} · ${app("brand")}` }),
    [club, t, name, how, kind, set, player, date, app],
  );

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

  return (
    <SharePicture
      title={t("share_title")}
      picture={picture}
      failed={failed}
      alt={t("picture_alt", { name, player, date })}
      fileName={pictureFileName(name)}
      caption={t("caption_text", { name })}
      onBack={onBack}
      backLabel={t("back")}
      onClose={onClose}
    />
  );
}
