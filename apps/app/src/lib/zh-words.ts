// Chinese (Simplified script) as ONE lazy chunk: its words (the app's, and its screens' own namespaces), and a link to its
// typographic rules (../styles/zh.css). Fetched only when Chinese is shown (lib/messages.ts and lib/ns-text.ts reach this file
// only through a dynamic import()), never in the first screen. Evaluating it adds the stylesheet to the page, once, and
// waits for it, so the words never draw in the wrong face; the tests, which run without a page, only get the words.
// Both entry points go through here so the rules always travel with the words. (A linked file, not a <style> element: the
// page's policy is style-src 'self'. And a URL, not an import: a stylesheet import in a lazy file costs the first screen's
// script a preload entry.)
import { zh, zhNs as zhNsBase } from "@luvallplay/i18n/app-zh";
import { zhNsC } from "@luvallplay/i18n/zh-ns-c";

if (typeof document !== "undefined") {
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL("../styles/zh.css?no-inline", import.meta.url).href });
  // A stylesheet that won't load (offline) is not a reason to keep the words back.
  await new Promise<void>((done) => {
    link.onload = link.onerror = () => done();
    document.head.append(link);
  });
}

/** The screens' namespaces: Z1/Z2 base slots, plus part C (Community, moderation, Marketplace: packages/i18n/src/zh-ns-c.ts). */
const zhNs = { ...zhNsBase, ...zhNsC };

export { zh, zhNs };
