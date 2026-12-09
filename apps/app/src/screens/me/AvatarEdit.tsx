// Me's picture, with its edit button: a small pencil at the picture's lower right opens a short menu, Change (or Add)
// and Remove. It is the same account call as Settings' picture card (settings/data.ts usePhoto): the photo is cropped
// square on the device (lib/photo.ts) and sent; Remove deletes it. The result is told in a line under the name (Head,
// screens/Profile.tsx) through `onNote`.
import { useRef } from "react";
import { OverflowMenu, type MenuItem } from "../../components/OverflowMenu.tsx";
import { useT } from "../../hooks.tsx";
import { squarePhoto } from "../../lib/photo.ts";
import { usePhoto } from "../settings/data.ts";
import "../../styles/me.css";
import { Picture } from "../../components/Picture.tsx";

export type AvatarNote = { ok: boolean; text: string };

export function AvatarEdit({ url, initials, onNote }: { url: string | null; initials: string; onNote: (note: AvatarNote | null) => void }) {
  const t = useT();
  const { save, remove } = usePhoto();
  const input = useRef<HTMLInputElement>(null);
  const busy = save.isPending || remove.isPending;
  const choose = async (file: File | undefined) => {
    if (!file) return;
    onNote(null);
    let image: string;
    try {
      image = await squarePhoto(file);
    } catch {
      onNote({ ok: false, text: t("av_bad_photo") });
      return;
    }
    save.mutate(image, {
      onSuccess: () => onNote({ ok: true, text: t("av_saved") }),
      onError: (err) => onNote({ ok: false, text: (err as { code?: string }).code === "not_configured" ? t("av_not_configured") : t("av_failed") }),
    });
  };
  // While one is going, the items do nothing (the button stays, marked busy).
  const items: MenuItem[] = [
    { label: url ? t("av_change") : t("av_add"), onSelect: () => !busy && input.current?.click() },
    ...(url
      ? [{ label: t("av_remove"), danger: true, onSelect: () => { if (busy) return; onNote(null); remove.mutate(undefined, { onSuccess: () => onNote({ ok: true, text: t("av_removed") }), onError: () => onNote({ ok: false, text: t("av_failed") }) }); } }]
      : []),
  ];
  return (
    <div className="avatar-edit" data-busy={busy || undefined}>
      <Picture as="div" className="avatar avatar-large" src={url} initials={initials} />
      <OverflowMenu label={t("av_edit")} items={items} icon="pencil" className="avatar-edit-menu" buttonClass="avatar-edit-button" busy={busy} align="start" />
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => void choose(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
    </div>
  );
}
