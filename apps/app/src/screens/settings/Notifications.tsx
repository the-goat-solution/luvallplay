// Settings → How you're notified. In a browser and in the store app: Email
// and messages in the Inbox (both on until changed; account-wide). In the
// store app, with push available, also Push on this phone: off until the
// person turns it on here (only then is the phone asked for permission), and
// each kind of notification is its own switch.
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ResponseOf } from "@luvallplay/api/contract";
import { api, storage, store } from "../../app.ts";
import { ownerOf } from "../../lib/offline.ts";
import { useWho, type useT } from "../../hooks.tsx";
import { disablePush, enablePush, rememberedPushToken, type PushDeps } from "../../lib/native/push-device.ts";
import { InfoTip } from "../../components/InfoTip.tsx";
import { pushPlugin, type PushState } from "../../lib/native/push.ts";

type T = ReturnType<typeof useT>;
type Push = ResponseOf<"account.push">;
type Kind = keyof Push["kinds"];
type Channels = ResponseOf<"account.notifyChannels">;

const KINDS: readonly [Kind, Parameters<T>[0]][] = [
  ["challenge", "push_kind_challenge"],
  ["result", "push_kind_result"],
  ["message", "push_kind_message"],
  ["reminder", "push_kind_reminder"],
  ["roster", "push_kind_roster"],
  ["payment", "push_kind_payment"],
  ["social", "push_kind_social"],
];

// `owner`: the address is kept with whose sign-in registered it (lib/native/push-device.ts).
const deps = (): PushDeps => ({ storage, owner: ((token) => (token ? ownerOf(token) : null))(store.get().token), server: { register: (v) => api.account.pushDevice(v), remove: (v) => api.account.pushRemoveDevice(v) } });

export function NotificationsCard({ t }: { t: T }) {
  const native = pushPlugin();
  const who = useWho();
  const id = useId();
  const queryClient = useQueryClient();
  const key = ["push", who];
  const push = useQuery({ queryKey: key, queryFn: ({ signal }) => api.account.push({ signal }), enabled: !!native && !!who });
  const [here, setHere] = useState(() => rememberedPushToken(storage) !== null);
  const [state, setState] = useState<PushState | null>(null);

  const channelsKey = ["notify-channels", who];
  const channels = useQuery({ queryKey: channelsKey, queryFn: ({ signal }) => api.account.notifyChannels({ signal }), enabled: !!who });
  const setChannels = useMutation({
    mutationFn: (changes: Partial<Channels>) => api.account.setNotifyChannels(changes),
    onMutate: (changes) => {
      const before = queryClient.getQueryData<Channels>(channelsKey);
      if (before) queryClient.setQueryData<Channels>(channelsKey, { ...before, ...changes });
      return before;
    },
    onError: (_e, _v, before) => queryClient.setQueryData(channelsKey, before),
    onSuccess: (r) => queryClient.setQueryData<Channels>(channelsKey, r),
  });

  const setKinds = useMutation({
    mutationFn: (kinds: Partial<Push["kinds"]>) => api.account.pushKinds(kinds),
    onMutate: (kinds) => {
      const before = queryClient.getQueryData<Push>(key);
      if (before) queryClient.setQueryData<Push>(key, { ...before, kinds: { ...before.kinds, ...kinds } });
      return before;
    },
    onError: (_e, _v, before) => queryClient.setQueryData(key, before),
    onSuccess: (r) => queryClient.setQueryData<Push>(key, (old) => (old ? { ...old, kinds: r.kinds } : old)),
  });
  const toggle = useMutation({
    mutationFn: async (on: boolean) => {
      if (!on) {
        await disablePush(deps());
        return "off" as const;
      }
      const result = await enablePush(deps());
      // Just turned on with nothing chosen yet: every kind starts on, and each can be switched off below.
      if (result === "on" && push.data && !Object.values(push.data.kinds).some(Boolean)) {
        await setKinds.mutateAsync({ challenge: true, result: true, message: true, reminder: true, roster: true, payment: true, social: true });
      }
      return result;
    },
    onSuccess: (result) => setState(result === "off" ? null : result),
    // Whatever happened, the switch shows what this phone now holds.
    onSettled: () => {
      setHere(rememberedPushToken(storage) !== null);
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  // Push is only offered in a store build that has it, on a server that can keep a phone's address.
  const pushOn = !!native && !!push.data?.available;
  return (
    <section className="card stack" aria-labelledby={`${id}-title`} data-card="notifications">
      <h2 id={`${id}-title`}>{t("notify_title")}<InfoTip label={t("info_label")}>{t("notify_hint")}{pushOn && push.data ? ` ${t("push_hint")}` : ""}</InfoTip></h2>
      {channels.isError && <p className="notice notice-error" role="alert">{t("error_generic")}</p>}
      <label className="choice">
        <input type="checkbox" checked={channels.data?.email ?? true} disabled={!channels.data} onChange={(e) => setChannels.mutate({ email: e.target.checked })} />
        <span>{t("notify_email")}</span>
      </label>
      <label className="choice">
        <input type="checkbox" checked={channels.data?.inapp ?? true} disabled={!channels.data} onChange={(e) => setChannels.mutate({ inapp: e.target.checked })} />
        <span>{t("notify_inapp")}</span>
      </label>
      {setChannels.isError && <p className="notice notice-error" role="alert">{t("error_generic")}</p>}
      {pushOn && push.data && (
        <>
          <label className="choice">
            <input type="checkbox" checked={here} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
            <span>{t("notify_push")}</span>
          </label>
          {state === "blocked" && <p className="notice" role="status">{t("push_blocked")}</p>}
          {(toggle.isError || setKinds.isError) && <p className="notice notice-error" role="alert">{t("error_generic")}</p>}
          {here && (
            <fieldset className="stack">
              <legend>{t("push_kinds")}</legend>
              {KINDS.map(([kind, label]) => (
                <label className="choice" key={kind}>
                  <input type="checkbox" checked={push.data.kinds[kind]} onChange={(e) => setKinds.mutate({ [kind]: e.target.checked })} />
                  <span>{t(label)}</span>
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
    </section>
  );
}
