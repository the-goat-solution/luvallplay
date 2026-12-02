import { appRoute, fail } from "@/lib/app-api";
import { getPlayerById, toE164, updatePlayerPhone } from "@/lib/player-db";

// The mobile number, as the website's details form (/api/profile/details)
// saves it: any number that can be a real mobile, or none. Like the website,
// it isn't confirmed by text here (the sunset plan's D3: members change their
// own number in the app); a changed number loses its confirmation.
const route = appRoute("account.phone", async ({ player, body }) => {
  const phone = body.phone?.trim() || null;
  if (phone && !toE164(phone)) return fail(400, "invalid_number");
  await updatePlayerPhone(player.id, phone);
  const now = await getPlayerById(player.id);
  return { ok: true as const, phone: now?.phone ?? null, phoneVerified: now?.phoneVerified ?? false };
});

export const POST = route.handle;
export const OPTIONS = route.preflight;
