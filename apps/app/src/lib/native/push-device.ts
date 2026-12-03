// This phone and the person's notifications (the store app only): turning
// them on registers the phone's push address with the server, turning them
// off (or signing out) takes it away again.
//
// The address is remembered on the phone only so it can be taken away later
// and compared after a restart (phones replace their address now and then).
import type { KeyValue } from "../storage.ts";
import { platform } from "./platform.ts";
import { pushPlugin, pushState, turnOffPush, turnOnPush, type PushPlugin, type PushState } from "./push.ts";

const KEY = "push.token";
// Whose sign-in registered it (lib/offline.ts ownerOf: not the session token itself), so the next person on this phone
// never inherits the last one's registration.
const OWNER = "push.owner";

export type PushServer = {
  register(input: { token: string; platform: "android" | "ios" }): Promise<unknown>;
  remove(input: { token: string }): Promise<unknown>;
};
/** `owner`: who is signed in now (`ownerOf` their session token); kept beside the address. */
export type PushDeps = { storage: KeyValue; server: PushServer; native?: PushPlugin; platform?: "android" | "ios" | "web"; owner?: string | null };

const nativeOf = (deps: PushDeps) => ("native" in deps ? deps.native : pushPlugin());
const platformOf = (deps: PushDeps) => deps.platform ?? platform();

/** The address this phone registered, or null when notifications are off here. */
export function rememberedPushToken(storage: KeyValue): string | null {
  return storage.get(KEY) || null;
}

/** For signing out: the address to hand to the server, forgotten here at once. */
export function takePushToken(storage: KeyValue): string | null {
  const token = rememberedPushToken(storage);
  storage.remove(KEY);
  storage.remove(OWNER);
  return token;
}

const remember = (deps: PushDeps, token: string) => {
  deps.storage.set(KEY, token);
  if (deps.owner) deps.storage.set(OWNER, deps.owner);
  else deps.storage.remove(OWNER);
};

/**
 * Every way of signing out (a refused session, the start-up error screen, a deleted account, Settings): this phone
 * forgets its address, and the server is told when `remove` can still reach it (best effort: the session may be over).
 * Settings has handed the address over already, so nothing is left to do here then.
 */
export function dropPushOnSignOut(storage: KeyValue, remove?: ((token: string) => Promise<unknown>) | null): void {
  const token = takePushToken(storage);
  if (token && remove) void Promise.resolve().then(() => remove(token)).catch(() => {});
}

/**
 * Turns notifications on for this phone: asks the phone (once), registers
 * the address with the server, remembers it. Returns where things stand;
 * only "on" means the phone is registered.
 */
export async function enablePush(deps: PushDeps): Promise<PushState> {
  const os = platformOf(deps);
  if (os === "web") return "unavailable";
  const { state, token } = await turnOnPush(nativeOf(deps));
  if (state !== "on" || !token) return state;
  await deps.server.register({ token, platform: os });
  remember(deps, token);
  return "on";
}

/** Turns notifications off for this phone. The phone forgets even when the server can't be reached (signing out covers it later). */
export async function disablePush(deps: PushDeps): Promise<void> {
  const token = takePushToken(deps.storage);
  try {
    if (token) await deps.server.remove({ token });
  } finally {
    await turnOffPush(nativeOf(deps)).catch(() => {});
  }
}

/**
 * After a restart, when notifications are on for this phone: the address is
 * read again and, when the phone has replaced it, the new one is registered
 * and the old one taken away. An address kept from someone else's sign-in
 * is registered again for the person signed in now, so the server never
 * keeps sending the last person's notifications to this phone.
 * The phone is never asked for permission here.
 */
export async function refreshPush(deps: PushDeps): Promise<void> {
  const old = rememberedPushToken(deps.storage);
  const os = platformOf(deps);
  const native = nativeOf(deps);
  if (!old || os === "web" || !native) return;
  if ((await pushState(native)) !== "on") return;
  const { token } = await turnOnPush(native);
  const otherPerson = !!deps.owner && deps.storage.get(OWNER) !== deps.owner;
  if (!token || (token === old && !otherPerson)) return;
  await deps.server.register({ token, platform: os });
  remember(deps, token);
  if (token !== old) await deps.server.remove({ token: old }).catch(() => {});
}
