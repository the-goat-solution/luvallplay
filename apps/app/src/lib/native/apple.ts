// Sign in with Apple, the page's side (build plan §4.8, step 12). Only the
// store app on iPhone and iPad has it: its shell registers the
// `SignInWithApple` plugin (apps/native/ios/App/App/SignInWithApple.swift).
// A browser and the Android app never see the button, and never load this.
//
// Each sign-in gets a fresh random nonce: Apple is given its SHA-256 and
// puts that in the identity token; the server is given the value itself and
// checks the two match, so a token can't be lifted from another sign-in.
import { platform, plugin } from "./platform.ts";

type AppleAnswer = { identityToken: string; authorizationCode?: string; givenName?: string; familyName?: string };
export type ApplePlugin = { authorize(options: { nonce: string }): Promise<AppleAnswer> };

/** The plugin, in the iOS store app only. */
export function applePlugin(): ApplePlugin | undefined {
  return platform() === "ios" ? plugin<ApplePlugin>("SignInWithApple") : undefined;
}

/** 32 random bytes, base64url (43 characters). */
export function newNonce(cryptoImpl: Pick<Crypto, "getRandomValues"> = crypto): string {
  const bytes = cryptoImpl.getRandomValues(new Uint8Array(32));
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What the server's `auth.apple` takes. */
export type AppleSignInBody = { identityToken: string; authorizationCode: string | null; nonce: string; givenName: string | null; familyName: string | null };
export type AppleOutcome = { ok: true; body: AppleSignInBody } | { ok: false; canceled: boolean };

const isCanceled = (err: unknown) => (err as { code?: unknown } | null)?.code === "canceled";

/** Opens Apple's sheet. Closing it is `canceled`, not an error to show. */
export async function askApple(apple: ApplePlugin | undefined = applePlugin()): Promise<AppleOutcome> {
  if (!apple) return { ok: false, canceled: false };
  const nonce = newNonce();
  try {
    const answer = await apple.authorize({ nonce: await sha256Hex(nonce) });
    if (!answer?.identityToken) return { ok: false, canceled: false };
    return {
      ok: true,
      body: {
        identityToken: answer.identityToken,
        authorizationCode: answer.authorizationCode ?? null,
        nonce,
        givenName: answer.givenName?.trim() || null,
        familyName: answer.familyName?.trim() || null,
      },
    };
  } catch (err) {
    return { ok: false, canceled: isCanceled(err) };
  }
}
