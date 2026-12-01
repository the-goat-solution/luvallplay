"use client";

import { PlainSubmitButton } from "@/components/admin/PlainSubmitButton";
import { useAdminText } from "@/components/admin/AdminLang";

export function LoginSubmitButton() {
  const { t } = useAdminText();
  return (
    <PlainSubmitButton
      loadingText={t("loginbtn_busy")}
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
      {t("loginbtn_label")}
    </PlainSubmitButton>
  );
}
