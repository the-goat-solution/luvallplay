"use client";

import styles from "./financials.module.css";
import { useAdminText } from "@/components/admin/AdminLang";

export function PrintButton() {
  const { t } = useAdminText();
  return (
    <button type="button" className={styles.buttonPrimary} onClick={() => window.print()}>
      {t("rep_print")}
    </button>
  );
}
