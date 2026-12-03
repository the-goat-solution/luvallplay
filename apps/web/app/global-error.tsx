"use client";

// The last-resort error page: shown when the root layout itself fails.
// It replaces the whole page, so it has its own <html>, and no club, language
// or theme to rely on. Plain words in English and Vietnamese (the visitor's
// language isn't known here). The failure goes to crash reports (lib/crash.ts:
// off without a DSN, no person in what is sent).
import { useEffect } from "react";
import { reportClientCrash } from "@/lib/crash";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    void reportClientCrash(error);
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#fff", color: "#111" }}>
        <main role="alert" style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Something went wrong / Đã xảy ra lỗi</h1>
          <p style={{ margin: "0 0 16px", color: "#555" }}>Please try again. / Vui lòng thử lại.</p>
          <button type="button" onClick={() => reset()} style={{ fontSize: 16, padding: "10px 20px", borderRadius: 8, border: "1px solid #111", background: "#111", color: "#fff", cursor: "pointer" }}>
            Try again / Thử lại
          </button>
        </main>
      </body>
    </html>
  );
}
