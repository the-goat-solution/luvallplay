// Writing a post: words, a photo, or both. With Social in several clubs, the
// person chooses which club's space it goes in. "Who can see": My club (the
// default, every time) or Everyone on Luvallplay with Community; the post
// stays in its club's space either way (its moderators, its reports).
// Its box is #write: Home's
// "Write the first post", the feed's empty state and My photos' "Post a photo"
// bring the person here.
//
// Photos, up to me.limits.photos (6): each is prepared on the device, uploaded
// straight to the photo store (data.ts uploadPostPhoto) and checked as it is
// chosen, so Post only sends their ids. One that stalls stops after
// UPLOAD_LIMIT_MS or at its Stop, and a failed one can be tried again; Post
// waits until none is on its way or failed. They can be put in order (the
// first shows first) and removed (ComposerPhotos.tsx). Where the club has a
// Gallery, the first photo can go there too (screens/me/photos-data.ts), with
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
import { ComposerPhotos } from "./ComposerPhotos.tsx";
import { photoCap, photoFields, photosToAdd, postPhotoIdsOf, type ComposerPhoto } from "./post-photos.ts";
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
/** How long one photo may take to prepare, upload and be checked before it is stopped (and can be tried again). */
export const UPLOAD_LIMIT_MS = 90_000;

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
  const [done, setDone] = useState<{ id: number; state: "visible" | "held"; gallery: boolean; waiting?: number } | null>(null);
  const [photos, setPhotos] = useState<ComposerPhoto[]>([]);
  // The files on their way or that failed (for Try again, and the first for the Gallery), and each upload's Stop, by the photo's key.
  const files = useRef(new Map<string, File>());
  const stops = useRef(new Map<string, AbortController>());
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [toGallery, setToGallery] = useState(false);
  const [posting, setPosting] = useState(false);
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
  const cap = photoCap(me.limits.photos);
  const first = photos[0] ?? null;

  // The chosen club as the app knows it (its API host and modules), for its Gallery.
  const clubs = useClubs().data?.clubs ?? null;
  const configs = useClubConfigs(clubs);
  const slug = me.clubs.find((c) => c.id === clubId)?.slug ?? null;
  const index = clubs?.findIndex((c) => c.slug === slug) ?? -1;
  const club = index >= 0 && clubs ? clubs[index] : null;
  const galleryOn = !!club && !!configs[index]?.modules.includes("gallery");
  const gallery = useGalleryOf(club ? { slug: club.slug, apiBase: club.apiBase } : null, galleryOn && photos.length > 0);
  const canGallery = galleryOn && !!gallery.data?.uploadMode;

  // Who may be tagged depends on the club and on who can see the post: a new choice starts the tags again.
  useEffect(() => setPicks([]), [clubId, visibility]);

  // Leaving the composer stops what is still uploading and lets the previews go.
  const shown = useRef(photos);
  shown.current = photos;
  useEffect(() => () => {
    stops.current.forEach((c) => c.abort());
    shown.current.forEach((p) => URL.revokeObjectURL(p.preview));
  }, []);

  const setPhoto = (k: string, patch: Partial<ComposerPhoto>) => setPhotos((list) => list.map((p) => (p.key === k ? { ...p, ...patch } : p)));

  /** One photo up (again): stopped by its Stop, by leaving, or after UPLOAD_LIMIT_MS; a failure keeps the file for Try again. */
  const run = async (k: string, file: File, index: number) => {
    if (clubId === null || playerId === null || !photoMode) return;
    const stop = new AbortController();
    stops.current.set(k, stop);
    const timer = window.setTimeout(() => stop.abort(), UPLOAD_LIMIT_MS);
    setPhoto(k, { state: "uploading", progress: undefined, limit: undefined });
    try {
      const r = await uploadPostPhoto(clubId, playerId, file, photoMode, { signal: stop.signal, index, onProgress: (progress) => setPhoto(k, { progress }) });
      if (stop.signal.aborted) throw new Error("stopped");
      setPhoto(k, { id: r.id, state: r.status, progress: undefined });
    } catch (err) {
      // Removed while on its way: nothing to show.
      if (stops.current.get(k) === stop) setPhoto(k, { state: "failed", progress: undefined, limit: codeOf(err) === "rate_limited" });
    } finally {
      window.clearTimeout(timer);
      if (stops.current.get(k) === stop) stops.current.delete(k);
    }
  };

  const choose = (input: HTMLInputElement) => {
    const picked = Array.from(input.files ?? []).filter((f) => f.type.startsWith("image/"));
    input.value = "";
    if (picked.length === 0) return;
    // A refused photo makes way for the new ones; with one photo a post (an older server), the new one takes its place.
    const going = cap === 1 ? photos : photos.filter((p) => p.state === "rejected");
    for (const p of going) {
      stops.current.get(p.key)?.abort();
      stops.current.delete(p.key);
      files.current.delete(p.key);
      URL.revokeObjectURL(p.preview);
    }
    const kept = photos.filter((p) => !going.includes(p));
    const { add, skipped } = photosToAdd(picked, kept, cap);
    setPhotoNote(skipped ? (add.length === 0 ? t("compose_photos_full", { n: cap }) : t("compose_photos_skipped", { n: add.length })) : null);
    setDone(null);
    setError(null);
    const stamp = Date.now();
    const jobs = add.map((file, i) => ({ file, photo: { key: `${stamp}-${i}`, preview: URL.createObjectURL(file), state: "uploading" as const, id: null } satisfies ComposerPhoto }));
    for (const job of jobs) files.current.set(job.photo.key, job.file);
    setPhotos([...kept, ...jobs.map((j) => j.photo)]);
    // One after another: a phone's data goes to one photo at a time, and each shows as it is done.
    void (async () => {
      for (const [i, job] of jobs.entries()) await run(job.photo.key, job.file, kept.length + i);
    })();
  };

  const retry = (p: ComposerPhoto, index: number) => {
    const file = files.current.get(p.key);
    setError(null);
    if (file) void run(p.key, file, index);
  };

  const remove = (p: ComposerPhoto) => {
    stops.current.get(p.key)?.abort();
    stops.current.delete(p.key);
    files.current.delete(p.key);
    URL.revokeObjectURL(p.preview);
    setPhotoNote(null);
    setError(null);
    setPhotos((list) => list.filter((x) => x.key !== p.key));
    if (p.key === first?.key) setToGallery(false);
  };

  const clear = () => {
    stops.current.forEach((c) => c.abort());
    stops.current.clear();
    files.current.clear();
    photos.forEach((p) => URL.revokeObjectURL(p.preview));
    setPhotos([]);
    setPhotoNote(null);
    setToGallery(false);
  };

  const photoIds = postPhotoIdsOf(photos);
  const busy = posting;
  // "Wait for the photos…" goes once they are all in: an old reason must not stay next to a Post that now works.
  const waitSaid = t("compose_photos_wait");
  const photosWait = photoIds === "wait";
  useEffect(() => {
    if (!photosWait) setError((e) => (e === waitSaid ? null : e));
  }, [photosWait, waitSaid]);
  const text = body.trim();
  const clubName = me.clubs.find((c) => c.id === clubId)?.name ?? "";
  const whoHint =
    visibility === "everyone"
      ? t("compose_who_everyone_hint")
      : t(me.profile?.visibility === "everyone" ? "compose_who_club_hint_followers" : "compose_who_club_hint", { club: clubName });
  const hasPhotos = Array.isArray(photoIds) && photoIds.length > 0;
  const ready = (!!text || hasPhotos) && photoIds !== "wait" && clubId !== null && left >= 0 && !busy;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Post is pressed while a photo is on its way or failed: say why it waits.
    if (photoIds === "wait") {
      setError(t("compose_photos_wait"));
      return;
    }
    if (!ready || clubId === null) return;
    setDone(null);
    setError(null);
    setPosting(true);
    try {
      const r = await post.mutateAsync({ clubId, body: toTokens(text, picks).body || null, ...photoFields(photoIds), visibility, ...(linkRemoved ? { linkPreview: false as const } : {}) });
      const waiting = photos.filter((p) => p.state === "needs_review").length;
      // The Gallery too, when asked: the first photo, its own upload and check, after the post is safely in.
      const firstFile = first ? (files.current.get(first.key) ?? null) : null;
      const shareToGallery = !!firstFile && toGallery && canGallery && !!club && playerId !== null;
      if (shareToGallery) {
        await sharePhotoTo({ slug: club.slug, apiBase: club.apiBase }, firstFile, { playerId, index: 0, caption: text.slice(0, 140), presigned: gallery.data?.uploadMode === "presigned" }).catch(() => undefined);
      }
      void queryClient.invalidateQueries({ queryKey: ["photos"] });
      setBody("");
      setPicks([]);
      clear();
      setLinkOff(null);
      setVisibility("club");
      setDone({ id: r.post.id, state: r.post.state, gallery: shareToGallery, waiting: r.post.state === "visible" ? waiting : 0 });
    } catch (err) {
      const code = codeOf(err);
      const tagKey = tagErrorKey(code);
      setError(code === "photo_not_found" ? t("compose_photo_rejected") : tagKey ? tt(tagKey) : t(errorKey(code)));
    } finally {
      setPosting(false);
    }
  };

  if (me.clubs.length === 0) return null;
  return (
    <form className="card stack social-composer" onSubmit={(e) => void submit(e)}>
      {onClose && (
        <button type="button" className="icon-button social-composer-close" aria-label={app("close")} onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      )}
      <label className="field">
        <span>{t("compose_label")}</span>
        <LazyTagBox id={COMPOSER_ID} inputRef={inputRef} value={body} onChange={(v) => { setBody(v); setDone(null); }} picks={picks} onPicks={setPicks} scope={{ clubId: clubId ?? 0, visibility }} placeholder={t("compose_placeholder")} rows={3} aria-invalid={left < 0 || undefined} aria-describedby={`${COMPOSER_ID}-left`} />
        <span className={`field-hint small ${left < 0 ? "social-over" : "muted"}`} id={`${COMPOSER_ID}-left`} aria-live="polite">
          {left < 0 ? t("compose_over", { n: -left }) : left <= 50 ? t("compose_left", { n: left }) : ""}
        </span>
      </label>
      {(photos.length > 0 || photoNote) && (
        <ComposerPhotos photos={photos} cap={cap} disabled={busy} note={photoNote} onMove={setPhotos} onRetry={retry} onRemove={remove} />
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
      {first && canGallery && files.current.has(first.key) && (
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
            <input ref={picker} type="file" accept="image/*" multiple={cap > 1} hidden onChange={(e) => choose(e.target)} data-testid="compose-photo" />
            <button
              type="button"
              className="button button-quiet"
              disabled={busy || (cap > 1 && photos.filter((p) => p.state !== "rejected").length >= cap)}
              onClick={() => picker.current?.click()}
              data-testid="compose-photo-add"
            >
              {cap > 1 ? t("compose_photos_add") : t(photos.length > 0 ? "compose_photo_change" : "compose_photo_add")}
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
        <button type="submit" className="button button-primary" disabled={!ready && photoIds !== "wait"} aria-busy={busy || undefined}>
          {busy ? t("compose_posting") : t("compose_post")}
        </button>
      </div>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {done && (
        <p className={done.state === "held" ? "notice" : "muted small"} role="status">
          {t(done.state === "held" ? "compose_held" : "compose_done")}
          {done.waiting ? ` ${done.waiting === 1 ? t("photos_waiting_one") : t("photos_waiting_n", { n: done.waiting })}` : ""}
          {done.gallery ? ` ${t("compose_gallery_done")}` : ""}{" "}
          <Link to="/community/posts/$id" params={{ id: String(done.id) }}>{t("compose_see")}</Link>
        </p>
      )}
    </form>
  );
}
