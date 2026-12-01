"use client";

import { useState } from "react";
import { ExportButton } from "@/components/admin/finance/ExportButton";
import { useAdminText } from "@/components/admin/AdminLang";

export function JerseyExport() {
  const { t } = useAdminText();
  const [filter, setFilter] = useState("all");
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <select
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        aria-label={t("jerseyx_which")}
        style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #ccc", fontSize: 13 }}
      >
        <option value="all">{t("jerseyx_all")}</option>
        <option value="paid">{t("jerseyx_paid")}</option>
        <option value="unpaid">{t("jerseyx_unpaid")}</option>
      </select>
      <ExportButton href={`/api/admin/jersey/export?filter=${filter}`}>{t("jerseyx_export")}</ExportButton>
    </div>
  );
}
