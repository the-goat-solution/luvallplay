import { appRoute } from "@/lib/app-api";
import { versionPolicyResponse } from "@/lib/app-version-policy";

// The oldest and newest store app version, per store (lib/app-version-policy.ts). Public: the app asks before sign-in.
const route = appRoute("auth.appVersions", async () => versionPolicyResponse());

export const GET = route.handle;
export const OPTIONS = route.preflight;
