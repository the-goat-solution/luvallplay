import type { Viewport } from "next";
import adminStyles from "@/components/admin/admin.module.css";
import { Badge, EmptyState, PageHeader, Section, Tabs, kit, type BadgeTone } from "@/components/admin/kit";
import { DeviceCheck } from "@/components/admin/DeviceCheck";
import { runSetupChecks, type CheckStatus } from "@/lib/setup-check";
import { photoStorageBytes } from "@/lib/photos-db";
import { publicBlobConfigured } from "@/lib/public-blob";
import { runHousekeeping } from "@/lib/housekeeping";
import { sql } from "@/lib/database";
import { defaultTenantSlug } from "@/lib/tenant-members";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";

export const dynamic = "force-dynamic";

// Same viewport settings as the profile app, so "This device" reports the
// numbers the app sees.
export const viewport: Viewport = { viewportFit: "cover", themeColor: "#0e2c3f" };

const LOOK: Record<CheckStatus, { label: AdminKey; tone: BadgeTone }> = {
  ok: { label: "sys_st_ok", tone: "good" },
  warn: { label: "sys_st_warn", tone: "warn" },
  fail: { label: "sys_st_fail", tone: "bad" },
  off: { label: "sys_st_off", tone: "default" },
};

const STORAGE_FREE_BYTES = 1024 * 1024 * 1024;

// System check: a live test of every service the site relies on (step-by-
// step set-up: docs/SETUP-player-accounts.md), and what this device reports.
export default async function SystemCheckPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: tabParam } = await searchParams;
  const { t } = await adminText();
  const tab = tabParam === "device" ? "device" : "services";
  const hasDb = Boolean(process.env.POSTGRES_URL);
  const [checks, used] = tab === "services" && hasDb ? await Promise.all([runSetupChecks(), photoStorageBytes().catch(() => null)]) : [[], null];
  // Dry-run counts for the daily clean-up (lib/housekeeping.ts): nothing is deleted here.
  const cleanup =
    tab === "services" && hasDb
      ? await Promise.all([runHousekeeping(sql, { scope: "platform" }), runHousekeeping(sql, { scope: "club", clubSlug: defaultTenantSlug() })])
          .then(([a, b]) => [...a, ...b])
          .catch(() => null)
      : null;
  const areas = [...new Set(checks.map((c) => c.area))];
  const failing = checks.filter((c) => c.status === "fail").length;
  const pct = used === null ? null : Math.round((used / STORAGE_FREE_BYTES) * 100);

  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={t("nav_system_check")}
        subtitle={t("sys_subtitle")}
      />
      <Tabs
        label={t("nav_system_check")}
        current={tab}
        items={[
          { key: "services", label: t("sys_tab_services"), href: "/admin/setup", count: tab === "services" ? failing : undefined },
          { key: "device", label: t("sys_tab_device"), href: "/admin/setup?tab=device" },
        ]}
      />

      {tab === "device" ? (
        <>
          <p className={kit.muted} style={{ fontSize: 13, marginTop: 0 }}>
            {t("sys_device_intro")}
          </p>
          <DeviceCheck />
        </>
      ) : !hasDb ? (
        <EmptyState>{t("play_no_db")}</EmptyState>
      ) : (
        <>
          <p className={kit.muted} style={{ fontSize: 13, marginTop: 0 }}>
            {failing ? t(failing === 1 ? "sys_failing_one" : "sys_failing_many", { n: failing }) : t("sys_nothing_broken")} {t("sys_off_optional")} {t("sys_setup_in")} <code>docs/SETUP-player-accounts.md</code>.
          </p>
          <Section title={t("sys_photo_storage")}>
            <div className={kit.rowActions}>
              {pct === null ? <Badge>{t("sys_unknown")}</Badge> : <Badge tone={pct > 70 ? "warn" : "good"}>{t("sys_pct_used", { pct })}</Badge>}
              {!publicBlobConfigured() && <Badge tone="bad">{t("sys_sharing_off")}</Badge>}
              {process.env.GOOGLE_VISION_ENABLED !== "1" && <Badge tone="warn">{t("sys_safety_off")}</Badge>}
            </div>
            <p className={kit.muted} style={{ fontSize: 13, marginBottom: 0 }}>
              {pct !== null && pct > 70 ? `${t("sys_move_r2")} ` : ""}
              {!publicBlobConfigured() ? `${t("sys_blob_off")} ` : ""}
              {process.env.GOOGLE_VISION_ENABLED !== "1"
                ? t("sys_safesearch_off")
                : t("sys_safesearch_on")}
            </p>
          </Section>
          <Section title={t("sys_cleanup")}>
            <p className={kit.muted}>
              {process.env.HOUSEKEEPING_APPLY === "1" ? t("sys_cleanup_on") : t("sys_cleanup_off")} {t("sys_cleanup_would")}
            </p>
            {cleanup === null ? (
              <Badge>{t("sys_unknown")}</Badge>
            ) : (
              cleanup.map((r) => (
                <div key={r.id} className={kit.rowActions}>
                  <strong>{r.label}</strong>
                  <Badge>{r.matched}</Badge>
                </div>
              ))
            )}
          </Section>
          {areas.map((area) => (
            <Section key={area} title={area}>
              {checks
                .filter((c) => c.area === area)
                .map((c) => (
                  <div key={c.name} style={{ borderTop: "1px solid #eee", padding: "10px 0", fontSize: 14 }}>
                    <div className={kit.rowActions}>
                      <strong>{c.name}</strong>
                      <Badge tone={LOOK[c.status].tone}>{t(LOOK[c.status].label)}</Badge>
                    </div>
                    <div style={{ color: "#555", marginTop: 4 }}>{c.detail}</div>
                    {c.fix && c.status !== "ok" && <div style={{ color: "#8a4b00", marginTop: 4 }}>→ {c.fix}</div>}
                  </div>
                ))}
            </Section>
          ))}
        </>
      )}
    </div>
  );
}
