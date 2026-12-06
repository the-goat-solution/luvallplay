// The update nudge and the update gate (lib/app-update.ts decides). Store app only: in a browser the page is
// always the newest, so this renders nothing and asks nothing. Never throws, never waits: with no answer from
// the server or no version from the shell, the app is simply left alone.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, storage } from "../app.ts";
import { appUpdate } from "@luvallplay/i18n/app-update";
import { useNs } from "../lib/ns-words.ts";
import { decide, readSnoozes, snooze } from "../lib/app-update.ts";
import { isNative, platform, plugin } from "../lib/native/platform.ts";
import { openOutside } from "../lib/native/open.ts";
import type { UpdaterPlugin } from "../lib/native/ota.ts";
import { Notice } from "../Frame.tsx";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./Icon.tsx";

/** The store app's own version (the shell's, not the web bundle's), from the updater plugin; null when unknown. */
async function installedVersion(): Promise<string | null> {
  try {
    return (await plugin<UpdaterPlugin>("CapacitorUpdater")?.current())?.native ?? null;
  } catch {
    return null;
  }
}

export default function UpdateNotice() {
  const t = useNs("appUpdate", appUpdate);
  const p = platform();
  const store = isNative() && (p === "ios" || p === "android") ? p : null;
  const native = store !== null;
  const [installed, setInstalled] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState(() => readSnoozes(storage));
  useEffect(() => {
    if (native) void installedVersion().then(setInstalled);
  }, [native]);
  const policy = useQuery({
    queryKey: ["app-versions"],
    queryFn: ({ signal }) => api.auth.appVersions({ signal }),
    enabled: native && installed !== null,
    staleTime: 30 * 60_000,
    retry: 1,
  });
  if (!store) return null;
  const view = decide(installed, policy.data?.[store], snoozed);
  if (view.kind === "none") return null;
  const update = () => view.storeUrl && openOutside(view.storeUrl);

  if (view.kind === "block") {
    return (
      <Dialog label={t("block_title")} onClose={() => {}} dismissOutside={false} className="update-block">
        <div className="stack-tight">
          <h2 className="title">{t("block_title")}</h2>
          <p className="muted">{t("block_body")}</p>
        </div>
        {view.storeUrl ? (
          <button type="button" className="button button-primary" onClick={update}>
            <Icon name="download" size={20} />
            {t("button")}
          </button>
        ) : (
          <p className="muted small">{t("block_store")}</p>
        )}
      </Dialog>
    );
  }
  return (
    <Notice>
      <span className="update-nudge">
        <span>{t("nudge", { version: view.latest ?? "" })}</span>
        <span className="update-nudge-actions">
          {view.storeUrl && (
            <button type="button" className="button button-small" onClick={update}>{t("button")}</button>
          )}
          <button
            type="button"
            className="button button-quiet button-small"
            onClick={() => {
              if (view.latest) snooze(storage, view.latest);
              setSnoozed(readSnoozes(storage));
            }}
          >
            {t("later")}
          </button>
        </span>
      </span>
    </Notice>
  );
}
