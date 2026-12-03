import { appRoute, fail } from "@/lib/app-api";
import { notifyChannelsOf, setNotifyChannelsOf } from "@/lib/app-push";

// How the person is notified: email and messages in the app's Inbox
// (push has its own endpoints). Account-wide; both are on until changed.
const read = appRoute("account.notifyChannels", ({ player }) => notifyChannelsOf(player.id));
const write = appRoute("account.setNotifyChannels", async ({ player, body }) => {
  const result = await setNotifyChannelsOf(player.id, body);
  return result.ok ? result.channels : fail(400, "bad_request");
});

export const GET = read.handle;
export const POST = write.handle;
export const OPTIONS = read.preflight;
