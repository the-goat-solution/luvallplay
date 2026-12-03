// What the store listing's pictures are: the sizes each store asks for, the
// screens shown, where captions come from, and the HTML each picture is drawn
// from (a caption over the app's screen in a device frame; the Play feature
// graphic). Kept apart from store-screenshots.mjs so tests can check the sizes
// and the captions without a browser.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const HERE = import.meta.dirname;
export const ROOT = path.resolve(HERE, "..", "..", "..");
export const APP_DIR = path.join(ROOT, "apps", "app");

export const LANGS = ["en", "vi"];
export const CAPTION_MAX = 30;

/**
 * Every picture size, by store. `w`×`h` is the file in pixels. `css` is the
 * width the app is laid out at (its window class decides the layout, so a
 * tablet size shows the tablet layout); the app's capture is scaled to fill
 * the frame. Apple: iPhone 6.9" 1320×2868, iPad 13" 2064×2752. Google Play:
 * phone 9:16 at 1080×1920, 7" and 10" tablets (each side 1080–7680 px, at most
 * 2:1), feature graphic 1024×500.
 */
export const SIZES = {
  ios: [
    { id: "iphone-6.9", w: 1320, h: 2868, css: 430, frame: 0.84, radius: 0.085, caption: 0.088 },
    { id: "ipad-13", w: 2064, h: 2752, css: 1024, frame: 0.8, radius: 0.04, caption: 0.062 },
  ],
  android: [
    { id: "phone", w: 1080, h: 1920, css: 412, frame: 0.84, radius: 0.075, caption: 0.09 },
    { id: "tablet-7", w: 1200, h: 1920, css: 600, frame: 0.82, radius: 0.05, caption: 0.078 },
    { id: "tablet-10", w: 1600, h: 2560, css: 840, frame: 0.8, radius: 0.04, caption: 0.062 },
  ],
};
export const FEATURE_GRAPHIC = { w: 1024, h: 500 };

/**
 * The screens, in the order the store shows them. `caption` is the key in
 * docs/store/screenshot-captions.{lang}.json. `ready` is what the screen marks
 * when it has finished loading (data-screen and data-state on its section).
 */
// The new navigation's addresses (the store build has it): a club's own pages are under /c/<club>, the demo club's.
export const SCREENS = [
  { id: "home", path: "/home", ready: '[data-screen="nav_home"][data-state="ready"]' },
  { id: "arena", path: "/arena", ready: '[data-screen="nav_arena"][data-state="ready"]' },
  { id: "leaderboard", path: "/leaderboard", ready: '[data-screen="nav_leaderboard"][data-state="ready"]' },
  { id: "vision", path: "/c/three-wolves/vision", ready: '[data-screen="nav_vision"][data-state="ready"]' },
  { id: "membership", path: "/c/three-wolves/about", ready: '[data-screen="membership"][data-state="ready"]' },
  { id: "feed", path: "/community", ready: '[data-screen="nav_community"][data-state="ready"]' },
];

export const captionsFile = (lang) => path.join(ROOT, "docs", "store", `screenshot-captions.${lang}.json`);

/** The captions for a language: { home, arena, leaderboard, vision, membership, feed, featureGraphic: { headline, sub } }. */
export function loadCaptions(lang) {
  return JSON.parse(readFileSync(captionsFile(lang), "utf8"));
}

// -- brand --------------------------------------------------------------------

// Luvallplay's colours (packages/ui/src/luvallplay.ts, light theme).
export const BRAND = { green: "#0e6b4f", greenDeep: "#074634", lime: "#d4f23c", coral: "#ff6b4a", ink: "#0b1b2b", paper: "#fafaf7" };

const require = createRequire(path.join(APP_DIR, "package.json"));

/** The brand's two fonts as @font-face rules with the files inlined (woff2 only), so a picture needs no network. */
export function fontCss() {
  const rules = [];
  for (const [pkg, weights] of [["@fontsource/barlow-condensed", [700]], ["@fontsource/be-vietnam-pro", [400, 600]]]) {
    const dir = path.dirname(require.resolve(`${pkg}/package.json`));
    for (const w of weights) {
      const css = readFileSync(path.join(dir, `${w}.css`), "utf8");
      for (const block of css.match(/@font-face\s*{[^}]*}/g) ?? []) {
        const url = block.match(/url\(\.\/files\/([^)]+\.woff2)\)/)?.[1];
        if (!url) continue;
        const data = readFileSync(path.join(dir, "files", url)).toString("base64");
        rules.push(block.replace(/src:[^;]*;/, `src: url(data:font/woff2;base64,${data}) format('woff2');`));
      }
    }
  }
  return rules.join("\n");
}

const markPaths = () => JSON.parse(readFileSync(path.join(APP_DIR, "icons", "mark-paths.json"), "utf8"));
/** The Luvallplay mark (the figure in Smash Lime, the heart in Rally Coral) as an inline SVG. */
export function markSvg(size) {
  const { body, heart } = markPaths();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size * (601 / 615.5)}" viewBox="64.4 60 615.5 601"><path d="${body}" fill="${BRAND.lime}"/><path d="${heart}" fill="${BRAND.coral}"/></svg>`;
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The size, in pixels, of the app's window inside a picture, and its scale (pixel ratio) so it fills the frame. */
export function frameGeometry(size) {
  const border = Math.round(size.w * 0.012);
  const outerW = Math.round(size.w * size.frame);
  const innerW = outerW - 2 * border;
  const top = Math.round(size.h * 0.045 + size.w * size.caption * 2 * 1.06 + size.h * 0.035);
  const innerH = size.h - top - border; // the frame runs off the bottom edge; its bottom border is hidden
  return { border, outerW, innerW, innerH, top, left: Math.round((size.w - outerW) / 2), cssW: size.css, cssH: Math.round((innerH / innerW) * size.css), dpr: innerW / size.css };
}

/** One store picture: the caption over the app's capture (a PNG data URL) in a device frame. */
export function posterHtml({ size, caption, lang, shot }) {
  const g = frameGeometry(size);
  const fs = Math.round(size.w * size.caption);
  const pad = Math.round(size.w * 0.07);
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
${fontCss()}
html,body{margin:0;width:${size.w}px;height:${size.h}px;overflow:hidden;background:${BRAND.green}}
body{position:relative;font-family:"Be Vietnam Pro",system-ui,sans-serif;
  background:radial-gradient(120% 70% at 85% -10%,#1fa77a 0%,${BRAND.green} 48%,${BRAND.greenDeep} 100%)}
.court{position:absolute;inset:0;opacity:.09}
h1{position:absolute;left:${pad}px;right:${pad}px;top:${Math.round(size.h * 0.045)}px;margin:0;color:${BRAND.paper};
  font:700 ${fs}px/1.04 "Barlow Condensed","Arial Narrow",sans-serif;letter-spacing:.005em;text-wrap:balance;text-transform:uppercase}
h1 b{color:${BRAND.lime};font-weight:700}
.frame{position:absolute;left:${g.left}px;top:${g.top}px;width:${g.outerW}px;height:${size.h - g.top + 4 * g.border}px;box-sizing:border-box;
  border:${g.border}px solid ${BRAND.ink};border-radius:${Math.round(size.w * size.radius)}px;background:${BRAND.ink};overflow:hidden;
  box-shadow:0 ${Math.round(size.w * 0.02)}px ${Math.round(size.w * 0.06)}px rgba(0,0,0,.35)}
.frame img{display:block;width:${g.innerW}px;height:${g.innerH}px;border-radius:${Math.max(4, Math.round(size.w * size.radius) - g.border)}px ${Math.max(4, Math.round(size.w * size.radius) - g.border)}px 0 0}
</style><body>
<svg class="court" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke="${BRAND.paper}" stroke-width=".35"><rect x="8" y="3" width="84" height="94"/><line x1="8" y1="50" x2="92" y2="50"/><line x1="8" y1="38" x2="92" y2="38"/><line x1="8" y1="62" x2="92" y2="62"/><line x1="50" y1="3" x2="50" y2="38"/><line x1="50" y1="62" x2="50" y2="97"/><line x1="14" y1="3" x2="14" y2="97"/><line x1="86" y1="3" x2="86" y2="97"/></svg>
<h1>${esc(caption)}</h1>
<div class="frame"><img alt="" src="${shot}"></div>
</body></html>`;
}

/** The Play feature graphic: the mark, the tagline and one line, on the brand's court. No club's marks. */
export function featureGraphicHtml({ headline, sub, lang }) {
  const { w, h } = FEATURE_GRAPHIC;
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
${fontCss()}
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
body{position:relative;font-family:"Be Vietnam Pro",system-ui,sans-serif;color:${BRAND.paper};
  background:radial-gradient(90% 140% at 100% 0%,#1fa77a 0%,${BRAND.green} 50%,${BRAND.greenDeep} 100%)}
svg.court{position:absolute;inset:0;width:100%;height:100%;opacity:.12}
.mark{position:absolute;right:70px;top:50%;transform:translateY(-50%)}
.text{position:absolute;left:64px;top:50%;transform:translateY(-50%);width:560px}
.name{font:600 26px/1 "Be Vietnam Pro",sans-serif;letter-spacing:.06em;text-transform:uppercase;color:${BRAND.lime};margin:0 0 16px}
h1{margin:0 0 18px;font:700 112px/.92 "Barlow Condensed","Arial Narrow",sans-serif;text-transform:uppercase}
h1 b{color:${BRAND.lime};font-weight:700}
p{margin:0;font:400 26px/1.35 "Be Vietnam Pro",sans-serif;color:${BRAND.paper};opacity:.92}
</style><body>
<svg class="court" viewBox="0 0 1024 500" fill="none" stroke="${BRAND.paper}" stroke-width="2"><rect x="40" y="30" width="944" height="440"/><line x1="512" y1="30" x2="512" y2="470"/><line x1="40" y1="250" x2="984" y2="250"/><line x1="40" y1="130" x2="984" y2="130"/><line x1="40" y1="370" x2="984" y2="370"/><line x1="300" y1="30" x2="300" y2="470"/><line x1="724" y1="30" x2="724" y2="470"/></svg>
<div class="text"><p class="name">Luvallplay</p><h1>${esc(headline)}</h1><p>${esc(sub)}</p></div>
<div class="mark">${markSvg(250)}</div>
</body></html>`;
}
