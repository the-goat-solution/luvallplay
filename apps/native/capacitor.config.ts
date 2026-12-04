// The Luvallplay store apps (build plan §4): the players' app (apps/app)
// bundled into a native shell. One app for every club (decision A).
//
// `appId` is the store identity (Google Play's package name, later Apple's
// bundle id). It can never change once the app is published.
import type { CapacitorConfig } from "@capacitor/cli";
// @ts-expect-error a plain script, no types
import { variantOf } from "./scripts/variant.mjs";

// NATIVE_VARIANT=preview builds the preview app (TestFlight / Play internal
// testing only, test clubs only) with its own id, so it installs next to the
// store app instead of replacing it. See scripts/variant.mjs.
const { appId, appName } = variantOf();

const config: CapacitorConfig = {
  appId,
  appName,
  // The players' app, built for the shell by `pnpm --filter native web`.
  webDir: "www",
  android: {
    // Pages are served from https://localhost inside the app (the API allows
    // that origin); no plain-http content, no debugging of release builds.
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: "https",
  },
  plugins: {
    // Over-the-air updates of the players' app (the web part of the shell only; docs/OTA-UPDATES.md). Manual mode:
    // the app itself looks for a newer bundle (apps/app/src/lib/native/ota.ts) on our own storage, so the plugin
    // never calls Capgo's servers: no update check, no statistics, no channel lookup (empty addresses switch
    // each off), and nothing about the phone leaves it. A bundle that doesn't say it is ready within 10
    // seconds of starting is dropped and the app goes back to the one before (or the one in the store build);
    // a new store build starts again from its own bundle.
    CapacitorUpdater: {
      autoUpdate: false,
      updateUrl: "",
      statsUrl: "",
      channelUrl: "",
      appReadyTimeout: 10000,
      resetWhenUpdate: true,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      allowModifyUrl: false,
      allowModifyAppId: false,
      allowSetDefaultChannel: false,
      allowShakeChannelSelector: false,
      shakeMenu: false,
    },
  },
};

export default config;
