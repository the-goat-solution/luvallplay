"use client";

import { PlainSubmitButton } from "@/components/admin/PlainSubmitButton";

export function LoginSubmitButton() {
  return (
    <PlainSubmitButton
      loadingText="Logging in…"
      style={{
        width: "100%",
        padding: "8px 10px",
        borderRadius: 6,
        border: "1px solid var(--primary, #1a2a4a)",
        background: "var(--primary, #1a2a4a)",
        color: "var(--on-primary, #fff)",
        fontSize: 14,
        justifyContent: "center",
      }}
    >
      Log in
    </PlainSubmitButton>
  );
}
