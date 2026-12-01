// "Send a test crash", Settings → About, in a test-crash build only
// (VITE_TEST_CRASH=1; lib/crash/test-crash.ts says what it does). Plain English
// on purpose: it exists for the owner's one check and is never in a store build.
import { useState } from "react";
import { isNative } from "../../lib/native/platform.ts";
import { sendTestCrash } from "../../lib/crash/test-crash.ts";

export default function TestCrash() {
  const [sent, setSent] = useState<"no" | "js" | "native">("no");
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  return (
    <li data-test-crash={sent}>
      <button
        type="button"
        className="button"
        disabled={!dsn || sent !== "no"}
        onClick={() => {
          const { native } = sendTestCrash({ nativeCrash: isNative() ? () => import("../../lib/crash/sentry.ts").then((m) => m.nativeTestCrash()) : undefined });
          setSent(native ? "native" : "js");
        }}
      >
        Send a test crash
      </button>
      <p className="muted small" role="status">
        {!dsn
          ? "Crash reports are off in this build (no Sentry DSN), so nothing would be sent."
          : sent === "no"
            ? "TEST CRASH BUILD, never for the store. Throws a JavaScript error, then on a phone closes the app with a native crash. Open the app again afterwards: the native report is sent then."
            : sent === "js"
              ? "JavaScript error thrown. Look for it in Sentry (project luvallplay-app)."
              : "JavaScript error thrown. The app closes in a few seconds; open it again to send the native crash report."}
      </p>
    </li>
  );
}
