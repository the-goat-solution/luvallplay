import { appRoute, fail } from "@/lib/app-api";
import { listDirectory } from "@/lib/app-club-directory";

// The Clubs tab's "find a club": publicly listed clubs by name or city. No
// person, member list or junior data; the member count is rounded and hidden
// for small clubs (lib/app-club-directory.ts).
const route = appRoute("clubs.directory", async ({ query }) => {
  const page = await listDirectory(query);
  return page ?? fail(400, "bad_request");
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
