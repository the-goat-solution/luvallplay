import { appRoute, fail } from "@/lib/app-api";
import { newAppSession } from "@/lib/app-api-session";
import { appleSignIn } from "@/lib/app-apple";
import { getPlayerById, recordPlayerEvent } from "@/lib/player-db";

// Sign in with Apple (build plan §4.8, step 12): Apple's signed identity
// token, checked here (lib/apple-signin), swapped for the same kind of
// session as an email code gives. It never ends another session.
//
// No bot check of its own, like the code check and the handover: the token
// is Apple's signature over this sign-in, made on the person's device, and
// is used once. The Turnstile check guards what sends an email. Limited per
// address in the shared store, as the other sign-in steps are.
const route = appRoute(
  "auth.apple",
  async ({ body, request }) => {
    const result = await appleSignIn(body);
    if (!result.ok) {
      if (result.code === "not_available") return fail(404, "not_available");
      if (result.code === "apple_other_account") return fail(409, result.code);
      return fail(400, result.code);
    }
    const player = await getPlayerById(result.playerId);
    if (!player) return fail(400, "apple_invalid");
    const session = await newAppSession(player.id, request.headers.get("user-agent"));
    await recordPlayerEvent(player.id, "apple_signin", result.how);
    return { ok: true as const, ...session, needsDetails: !player.firstName.trim(), phoneTaken: false };
  },
  { rateKey: (ip) => `auth-apple:${ip}` },
);

export const POST = route.handle;
export const OPTIONS = route.preflight;
