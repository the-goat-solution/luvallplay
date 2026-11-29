import { appRoute } from "@/lib/app-api";
import { appleSignInAvailable } from "@/lib/app-apple";

// Which ways of signing in this server offers beyond the email code. The
// store app on iPhone and iPad asks before it shows the Apple button.
const route = appRoute("auth.methods", async () => ({ apple: await appleSignInAvailable() }));

export const GET = route.handle;
export const OPTIONS = route.preflight;
