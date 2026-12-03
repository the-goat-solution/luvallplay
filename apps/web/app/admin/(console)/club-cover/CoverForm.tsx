"use client";

// Admin → Club cover: choose a picture, crop it to 3:1 with the safe area drawn on it, describe it, save; or remove
// the cover. The crop is made here (a canvas), so what is uploaded is the cleaned 3:1 picture at COVER_OUTPUT, with
// no camera data in it; the server still checks everything again (lib/club-cover.ts), whatever this page sends.
// Nothing here is in the players' app: it only shows the cover.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { COVER_ALT_MAX, COVER_ALT_MIN, COVER_MAX_BYTES, COVER_OUTPUT, COVER_SAFE_AREA_PERCENT } from "@luvallplay/core/club-cover";
import type { AdminKey } from "@luvallplay/i18n/admin";
import { useAdminText } from "@/components/admin/AdminLang";
import { Field, Notice, kit } from "@/components/admin/kit";
import s from "./club-cover.module.css";

const ERRORS: Record<string, AdminKey> = {
  too_big: "cvr_err_too_big",
  bad_type: "cvr_err_bad_type",
  unreadable: "cvr_err_unreadable",
  animated: "cvr_err_animated",
  bad_size: "cvr_err_bad_size",
  bad_shape: "cvr_err_unreadable",
  bad_alt: "cvr_err_bad_alt",
  rejected: "cvr_err_rejected",
  not_checked: "cvr_err_not_checked",
  rate_limited: "cvr_err_rate",
  forbidden: "cvr_err_forbidden",
  storage_off: "cvr_err_storage_off",
};

type Crop = { zoom: number; x: number; y: number };

/** The source rectangle a crop shows, in source pixels. */
function sourceRect(w: number, h: number, c: Crop) {
  const base = Math.max(COVER_OUTPUT.width / w, COVER_OUTPUT.height / h);
  const scale = base * c.zoom;
  const sw = COVER_OUTPUT.width / scale;
  const sh = COVER_OUTPUT.height / scale;
  return { sx: (w - sw) * c.x, sy: (h - sh) * c.y, sw, sh };
}

async function encode(canvas: HTMLCanvasElement): Promise<Blob | null> {
  // WebP where the browser can make it, else JPEG (never PNG: a photo would not fit the size limit).
  for (const [type, quality] of [["image/webp", 0.85], ["image/webp", 0.7], ["image/jpeg", 0.85], ["image/jpeg", 0.7], ["image/jpeg", 0.55]] as const) {
    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    if (blob && blob.type === type && blob.size <= COVER_MAX_BYTES) return blob;
  }
  return null;
}

export function CoverForm({ current }: { current: { url: string; alt: string } | null }) {
  const { t } = useAdminText();
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0.5, y: 0.5 });
  const [alt, setAlt] = useState(current?.alt ?? "");
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Load the chosen file into an image (an object URL, revoked when it is replaced).
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl); }, [objectUrl]);
  function choose(file: File | undefined) {
    setMessage(null);
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setMessage({ tone: "error", text: t("cvr_err_bad_type") });
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setCrop({ zoom: 1, x: 0.5, y: 0.5 });
      setObjectUrl(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setMessage({ tone: "error", text: t("cvr_err_unreadable") });
    };
    img.src = url;
  }

  // Draw the crop (at the output size; CSS scales the preview to the phone's width).
  useEffect(() => {
    const el = canvas.current;
    if (!el || !image) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const { sx, sy, sw, sh } = sourceRect(image.naturalWidth, image.naturalHeight, crop);
    ctx.clearRect(0, 0, COVER_OUTPUT.width, COVER_OUTPUT.height);
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, COVER_OUTPUT.width, COVER_OUTPUT.height);
  }, [image, crop]);

  const lowRes = useMemo(() => (image ? sourceRect(image.naturalWidth, image.naturalHeight, crop).sw < COVER_OUTPUT.width * 0.6 : false), [image, crop]);
  const altOk = alt.trim().length >= COVER_ALT_MIN && alt.trim().length <= COVER_ALT_MAX;

  async function save() {
    setMessage(null);
    if (!image || !canvas.current) return setMessage({ tone: "error", text: t("cvr_err_no_file") });
    if (!altOk) return setMessage({ tone: "error", text: t("cvr_err_bad_alt") });
    setBusy("save");
    try {
      const blob = await encode(canvas.current);
      if (!blob) return setMessage({ tone: "error", text: t("cvr_err_too_big") });
      const body = new FormData();
      body.set("file", blob, blob.type === "image/webp" ? "cover.webp" : "cover.jpg");
      body.set("alt", alt.trim());
      const res = await fetch("/api/admin/club-cover", { method: "POST", body, credentials: "same-origin" });
      if (res.ok) {
        setMessage({ tone: "ok", text: t("cvr_saved") });
        setImage(null);
        router.refresh();
      } else {
        const code = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "";
        setMessage({ tone: "error", text: t(ERRORS[code] ?? "cvr_err_generic") });
        if (code === "rejected" || code === "not_checked") router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: t("cvr_err_generic") });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm(t("cvr_remove_confirm"))) return;
    setMessage(null);
    setBusy("remove");
    try {
      const res = await fetch("/api/admin/club-cover", { method: "DELETE", credentials: "same-origin" });
      if (res.ok) {
        setMessage({ tone: "ok", text: t("cvr_removed") });
        setAlt("");
        router.refresh();
      } else {
        const code = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "";
        setMessage({ tone: "error", text: t(ERRORS[code] ?? "cvr_err_generic") });
      }
    } catch {
      setMessage({ tone: "error", text: t("cvr_err_generic") });
    } finally {
      setBusy(null);
    }
  }

  const safe = COVER_SAFE_AREA_PERCENT;
  const safeStyle = { left: `${safe.x}%`, top: `${safe.y}%`, width: `${safe.width}%`, height: `${safe.height}%` };

  return (
    <div className={s.layout}>
      <div className={s.controls}>
        <Field label={t("cvr_file")} hint={t("cvr_file_hint")}>
          <input className={kit.input} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => choose(e.target.files?.[0])} disabled={busy !== null} />
        </Field>
        {image && (
          <fieldset className={s.sliders}>
            <label className={kit.field}>
              {t("cvr_zoom")}
              <input type="range" min={1} max={3} step={0.01} value={crop.zoom} onChange={(e) => setCrop({ ...crop, zoom: Number(e.target.value) })} />
            </label>
            <label className={kit.field}>
              {t("cvr_move_x")}
              <input type="range" min={0} max={1} step={0.005} value={crop.x} onChange={(e) => setCrop({ ...crop, x: Number(e.target.value) })} />
            </label>
            <label className={kit.field}>
              {t("cvr_move_y")}
              <input type="range" min={0} max={1} step={0.005} value={crop.y} onChange={(e) => setCrop({ ...crop, y: Number(e.target.value) })} />
            </label>
            {lowRes && <p className={kit.sub} role="status">{t("cvr_low_res")}</p>}
          </fieldset>
        )}
        <Field label={t("cvr_alt")} hint={t("cvr_alt_hint")}>
          <input className={kit.input} type="text" value={alt} maxLength={COVER_ALT_MAX} onChange={(e) => setAlt(e.target.value)} disabled={busy !== null} />
        </Field>
        <p className={kit.sub}>{t("cvr_checked_note")}</p>
        {message && (message.tone === "error" ? <Notice tone="error">{message.text}</Notice> : <p className={s.ok} role="status">{message.text}</p>)}
        <div className={s.actions}>
          <button type="button" className={kit.btn} onClick={save} disabled={busy !== null || !image || !altOk} aria-busy={busy === "save" || undefined}>
            {busy === "save" ? t("cvr_saving") : t("cvr_save")}
          </button>
          {current && (
            <button type="button" className={kit.btnSecondary} onClick={remove} disabled={busy !== null} aria-busy={busy === "remove" || undefined}>
              {busy === "remove" ? t("cvr_removing") : t("cvr_remove")}
            </button>
          )}
        </div>
      </div>

      <div className={s.previewColumn}>
        <p className={kit.sub}>{t("cvr_preview")}</p>
        {/* The cover as the club page draws it at 375 px: 3:1, the crest and name over a scrim at its foot. */}
        <div className={s.phone}>
          <div className={s.frame}>
            {image ? (
              <canvas ref={canvas} className={s.picture} width={COVER_OUTPUT.width} height={COVER_OUTPUT.height} role="img" aria-label={alt || t("cvr_preview")} />
            ) : current ? (
              <img className={s.picture} src={current.url} alt={current.alt} width={COVER_OUTPUT.width} height={COVER_OUTPUT.height} />
            ) : (
              <span className={s.empty}>{t("cvr_none")}</span>
            )}
            {(image || current) && <span className={s.scrim} aria-hidden="true" />}
            {(image || current) && (
              <span className={s.id} aria-hidden="true">
                <span className={s.crest} />
                <span className={s.name}>{t("cvr_preview_name")}</span>
              </span>
            )}
            {image && <span className={s.safe} style={safeStyle} aria-hidden="true" />}
          </div>
        </div>
        {image && <p className={kit.sub}>{t("cvr_safe_hint")}</p>}
      </div>
    </div>
  );
}
