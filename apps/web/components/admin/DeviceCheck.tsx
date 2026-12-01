"use client";

import { useEffect, useRef, useState } from "react";
import type { AdminKey } from "@luvallplay/i18n/admin";
import { useAdminText } from "@/components/admin/AdminLang";

type Reading = [label: string, value: string][];

function layoutFor(w: number, h: number): AdminKey {
  const landscape = w > h;
  if (landscape && h <= 500) return "dc_layout_wide_short";
  if (w >= 1024) return "dc_layout_large";
  if (w >= 600) return landscape ? "dc_layout_tablet_land" : "dc_layout_tablet_port";
  return "dc_layout_phone";
}

export function DeviceCheck() {
  const probe = useRef<HTMLDivElement>(null);
  const { t } = useAdminText();
  const [reading, setReading] = useState<Reading>([]);

  useEffect(() => {
    const read = () => {
      const cs = probe.current ? getComputedStyle(probe.current) : null;
      const vv = window.visualViewport;
      const segments = (window as Window & { viewport?: { segments?: DOMRect[] } }).viewport?.segments;
      const mq = (q: string) => (window.matchMedia(q).matches ? t("common_yes") : t("common_no"));
      const yes = t("common_yes");
      const na = t("dc_na");
      setReading([
        [t("dc_row_layout"), t(layoutFor(window.innerWidth, window.innerHeight))],
        [t("dc_row_size"), `${window.innerWidth} × ${window.innerHeight}`],
        [t("dc_row_visual"), vv ? t("dc_visual", { w: Math.round(vv.width), h: Math.round(vv.height), scale: vv.scale.toFixed(2) }) : na],
        [t("dc_row_screen"), `${screen.width} × ${screen.height}`],
        [t("dc_row_ratio"), String(window.devicePixelRatio)],
        [t("dc_row_orientation"), window.matchMedia("(orientation: landscape)").matches ? t("dc_landscape") : t("dc_portrait")],
        [t("dc_row_safe"), cs ? [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].join(", ") : na],
        [t("dc_row_standalone"), window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone ? yes : t("common_no")],
        [t("dc_row_touch"), mq("(pointer: coarse)")],
        [t("dc_row_hover"), mq("(hover: hover)")],
        [t("dc_row_fold_h"), mq("(horizontal-viewport-segments: 2)")],
        [t("dc_row_fold_v"), mq("(vertical-viewport-segments: 2)")],
        [t("dc_row_segments"), segments ? segments.map((s) => `${Math.round(s.x)},${Math.round(s.y)} ${Math.round(s.width)}×${Math.round(s.height)}`).join(" | ") : t("dc_not_reported")],
        [t("dc_row_motion"), mq("(prefers-reduced-motion: reduce)")],
        [t("dc_row_ua"), navigator.userAgent],
      ]);
    };
    read();
    window.addEventListener("resize", read);
    window.visualViewport?.addEventListener("resize", read);
    window.addEventListener("orientationchange", read);
    return () => {
      window.removeEventListener("resize", read);
      window.visualViewport?.removeEventListener("resize", read);
      window.removeEventListener("orientationchange", read);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t only depends on the language, which doesn't change while the page is open
  }, []);

  return (
    <>
      <div
        ref={probe}
        aria-hidden="true"
        style={{
          position: "fixed",
          visibility: "hidden",
          paddingTop: "env(safe-area-inset-top)",
          paddingRight: "env(safe-area-inset-right)",
          paddingBottom: "env(safe-area-inset-bottom)",
          paddingLeft: "env(safe-area-inset-left)",
        }}
      />
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <tbody>
          {reading.map(([k, v]) => (
            <tr key={k} style={{ borderBottom: "1px solid #eee" }}>
              <th style={{ textAlign: "left", padding: "8px 8px 8px 0", verticalAlign: "top", width: "40%", fontWeight: 600 }}>{k}</th>
              <td style={{ padding: 8, wordBreak: "break-word" }}>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
