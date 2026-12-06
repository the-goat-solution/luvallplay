// Writing a post: words, a photo, or both. With Social in several clubs, the
// person chooses which club's space it goes in. "Who can see": My club (the
// default, every time) or Everyone on Luvallplay with Community; the post
// stays in its club's space either way (its moderators, its reports).
// Its box is #write: Home's
// "Write the first post", the feed's empty state and My photos' "Post a photo"
// bring the person here.
//
// A photo is prepared on the device and uploaded straight to the photo store
// (data.ts uploadPostPhoto), checked, and only then posted. Where the club has
// a Gallery, the same photo can go there too (screens/me/photos-data.ts), with
// the Gallery's own consent. Every photo shows up in My photos.
//
// Lengths are counted as the server counts them (logic.ts textLength: code
// points after spaces are tidied), so no maxLength on the box (it counts
// UTF-16 units): past the limit the count says how many too many, and Post
// waits.
//
// A link (C8c): once the person stops typing, the first https link in the words
// gets a preview card under the box (the server fetches the page; data.ts
// useLinkPreview). While it comes the card says so; a link with no preview says
// that in one quiet line. The card's × removes the preview before posting (the
// link stays in the words as text), and "Show preview" brings it back.
import { useEffect, useId, useRef, useState, type FormEvent, type Ref } from "react";
import { Link } from "@tanstack/react-router";
import { firstLink, normaliseLink, toTokens, type Picked } from "@luvallplay/core/social";
import { useQueryClient } from "@tanstack/react-query";
import { Icon } from "../../components/Icon.tsx";
import { useClubConfigs, useClubs, useSession, useT } from "../../hooks.tsx";
import { sharePhotoTo, useGalleryOf } from "../me/photos-data.ts";
import { codeOf, uploadPostPhoto, useLinkPreview, useSocialActions } from "./data.ts";
import { LinkCard, LinkCardWaiting } from "./LinkCard.tsx";
import { errorKey, tagErrorKey, textLength, type PostVisibility, type SocialMe } from "./logic.ts";
import { LazyTagBox } from "./LazyTagBox.tsx";
import { useSocialT, useTagsT } from "./words.ts";

export const COMPOSER_ID = "write";

/** How long the words must rest before their link is previewed. */
const LINK_PAUSE_MS = 700;

/** `value`, once it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

type Stage = "idle" | "photo" | "post";

/**
 * `startClub`: the slug of the club the post starts in (a club's group page); with `lockClub` it stays there.
 * `onClose`: it was opened by "Share something" (ShareBlock.tsx) and can be put away again.
 */
export function Composer({ me, inputRef, startClub, lockClub = false, onClose }: { me: SocialMe; inputRef?: Ref<HTMLTextAreaElement>; startClub?: string; lockClub?: boolean; onClose?: () => void }) {
  const { t } = useSocialT();
  const tt = useTagsT();
  const app = useT();
  const { post } = useSocialActions();
  const queryClient = useQueryClient();
  const session = useSession();
  const playerId = session.data?.player.id ?? null;
  const [body, setBody] = useState("");
  // The people picked with "@": who the box's "@Name"s are. The words sent hold their public ids (core toTokens).
  const [picks, setPicks] = useState<Picked[]>([]);
  const [clubId, setClubId] = useState<number | null>(me.clubs.find((c) => c.slug === startClub)?.id ?? me.clubs[0]?.id ?? null);
  // Who can see it: the club unless they choose otherwise, every time (never remembered).
  const [visibility, setVisibility] = useState<PostVisibility>("club");
  const whoId = useId();
  const [done, setDone] = useState<{ id: number; state: "visible" | "held"; gallery: boolean } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [toGallery, setToGallery] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const max = me.limits.post;
  const tokens = toTokens(body, picks).body;
  const left = max - textLength(tokens);
  // The link that would be previewed (the server's own rule, core links.ts), once the words have rested.
  const link = normaliseLink(firstLink(tokens));
  const settledLink = useSettled(link?.url ?? null, LINK_PAUSE_MS);
  // The link whose preview the person removed: it stays removed while that link is the one in the words.
  const [linkOff, setLinkOff] = useState<string | null>(null);
  const linkRemoved = !!link && linkOff === link.url;
  const linkPreview = useLinkPreview(link && settledLink === link.url && !linkRemoved ? link.url : null);
  const photoMode = me.photoUpload ?? null;

  // The chosen club as the app knows it (its API host and modules), for its Gallery.
  const clubs = useClubs().data?.clubs ?? null;
  const configs = useClubConfigs(clubs);
  const slug = me.clubs.find((c) => c.id === clubId)?.slug ?? null;
  const index = clubs?.findIndex((c) => c.slug === slug) ?? -1;
  const club = index >= 0 && clubs ? clubs[index] : null;
  const galleryOn = !!club && !!configs[index]?.modules.includes("gallery");
  const gallery = useGalleryOf(club ? { slug: club.slug, apiBase: club.apiBase } : null, galleryOn && !!file);
  const canGallery = galleryOn && !!gallery.data?.uploadMode;

  // Who may be tagged depends on the club and on who can see the post: a new choice starts the tags again.
  useEffect(() => setPicks([]), [clubId, visibility]);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const choose = (picked: FileList | null) => {
    const f = picked?.[0];
    if (!f || !f.type.startsWith("image/")) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setDone(null);
    setError(null);
  };
  const clear = () => {
    setFile(null);
    setPreview(null);
    setToGallery(false);
    if (picker.current) picker.current.value = "";
  };

  const busy = stage !== "idle";
  const text = body.trim();
  const clubName = me.clubs.find((c) => c.id === clubId)?.name ?? "";
  const whoHint =
    visibility === "everyone"
      ? t("compose_who_everyone_hint")
      : t(me.profile?.visibility === "everyone" ? "compose_who_club_hint_followers" : "compose_who_club_hint", { club: clubName });
  const ready = (!!text || !!file) && clubId !== null && left >= 0 && !busy;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || clubId === null) return;
    setDone(null);
    setError(null);
    let photoId: number | undefined;
    try {
      if (file) {
        if (!photoMode || playerId === null) return;
        setStage("photo");
        const photo = await uploadPostPhoto(clubId, playerId, file, photoMode);
        if (photo.status === "rejected") {
          setError(t("compose_photo_rejected"));
          return;
        }
        photoId = photo.id;
      }
      setStage("post");
      const r = await post.mutateAsync({ clubId, body: toTokens(text, picks).body || null, ...(photoId ? { photoId } : {}), visibility, ...(linkRemoved ? { linkPreview: false as const } : {}) });
      // The Gallery too, when asked: its own upload and check, after the post is safely in.
      const shareToGallery = !!file && toGallery && canGallery && !!club && playerId !== null;
      if (shareToGallery) {
        await sharePhotoTo({ slug: club.slug, apiBase: club.apiBase }, file, { playerId, index: 0, caption: text.slice(0, 140), presigned: gallery.data?.uploadMode === "presigned" }).catch(() => undefined);
      }
      void queryClient.invalidateQueries({ queryKey: ["photos"] });
      setBody("");
      setPicks([]);
      clear();
      setLinkOff(null);
      setVisibility("club");
      setDone({ id: r.post.id, state: r.post.state, gallery: shareToGallery });
    } catch (err) {
      const code = codeOf(err);
      const tagKey = tagErrorKey(code);
      setError(tagKey ? tt(tagKey) : t(errorKey(code)));
    } finally {
      setStage("idle");
    }
  };

  if (me.clubs.length === 0) return null;
  return (
    <form className="card stack social-composer" onSubmit={(e) => void submit(e)}>
      {onClose && (
        <button type="button" className="icon-button social-composer-close" aria-label={app("close")} onClick={onClose}>×</button>
      )}
      <label className="field">
        <span>{t("compose_label")}</span>
        <LazyTagBox id={COMPOSER_ID} inputRef={inputRef} value={body} onChange={(v) => { setBody(v); setDone(null); }} picks={picks} onPicks={setPicks} scope={{ clubId: clubId ?? 0, visibility }} placeholder={t("compose_placeholder")} rows={3} aria-invalid={left < 0 || undefined} aria-describedby={`${COMPOSER_ID}-left`} />
        <span className={`field-hint small ${left < 0 ? "social-over" : "muted"}`} id={`${COMPOSER_ID}-left`} aria-live="polite">
          {left < 0 ? t("compose_over", { n: -left }) : left <= 50 ? t("compose_left", { n: left }) : ""}
        </span>
      </label>
      {preview && (
        <figure className="social-composer-photo">
          <img src={preview} alt={t("compose_photo_alt")} />
          <button type="button" className="icon-button social-composer-photo-remove" aria-label={t("compose_photo_remove")} disabled={busy} onClick={clear}>×</button>
        </figure>
      )}
      {link && (linkRemoved ? (
        <p className="social-link-line small">
          <span className="muted" role="status">{t("link_removed")}</span>
          <button type="button" className="button button-quiet button-small" disabled={busy} onClick={() => setLinkOff(null)}>{t("link_show")}</button>
        </p>
      ) : settledLink !== link.url ? null : linkPreview.data ? (
        <div className="social-link-slot">
          <LinkCard link={linkPreview.data} draft />
          <button type="button" className="icon-button social-link-remove" aria-label={t("link_remove")} title={t("link_remove")} disabled={busy} onClick={() => setLinkOff(link.url)} data-testid="link-remove">
            <Icon name="close" size={20} />
          </button>
        </div>
      ) : linkPreview.isFetching || linkPreview.isPending ? (
        <LinkCardWaiting host={link.host.replace(/^www\./, "")} />
      ) : (
        <p className="muted small" role="status">{t(linkPreview.isError ? "link_failed" : "link_none")}</p>
      ))}
      <fieldset className="social-who" disabled={busy} aria-describedby={whoId}>
        <legend className="small">{t("compose_who")}</legend>
        <div className="segmented social-who-options">
          {(["club", "everyone"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={visibility === v} onClick={() => setVisibility(v)} data-testid={`compose-who-${v}`}>
              <Icon name={v === "club" ? "home" : "globe"} size={16} />
              <span>{t(v === "club" ? "compose_who_club" : "compose_who_everyone")}</span>
            </button>
          ))}
        </div>
        <p className="muted small" id={whoId}>{whoHint}</p>
      </fieldset>
      {file && canGallery && (
        <div className="stack-tight">
          <label className="choice">
            <input type="checkbox" checked={toGallery} disabled={busy} onChange={(e) => setToGallery(e.target.checked)} />
            <span>{t("compose_gallery")}</span>
          </label>
          {toGallery && <p className="muted small">{app("ph_consent")}</p>}
        </div>
      )}
      <div className="actions social-composer-row">
        {photoMode && (
          <>
            <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => choose(e.target.files)} data-testid="compose-photo" />
            <button type="button" className="button button-quiet" disabled={busy} onClick={() => picker.current?.click()}>
              {file ? t("compose_photo_change") : t("compose_photo_add")}
            </button>
          </>
        )}
        {me.clubs.length > 1 && !lockClub && (
          <label className="field social-composer-club">
            <span>{t("compose_club")}</span>
            <select value={clubId ?? ""} disabled={busy} onChange={(e) => { setClubId(Number(e.target.value)); setToGallery(false); }}>
              {me.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className="button button-primary" disabled={!ready} aria-busy={busy || undefined}>
          {stage === "photo" ? t("compose_photo_sending") : stage === "post" ? t("compose_posting") : t("compose_post")}
        </button>
      </div>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {done && (
        <p className={done.state === "held" ? "notice" : "muted small"} role="status">
          {t(done.state === "held" ? "compose_held" : "compose_done")}
          {done.gallery ? ` ${t("compose_gallery_done")}` : ""}{" "}
          <Link to="/community/posts/$id" params={{ id: String(done.id) }}>{t("compose_see")}</Link>
        </p>
      )}
    </form>
  );
}
