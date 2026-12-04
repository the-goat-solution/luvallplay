// "What you can do" (build sheet 3.4) and the club setup kit (3.6): both pages
// are in the sitemap, complete in both languages, say only what the platform
// has (the chips come from the availability list), show no invented numbers or
// pictures, and name the buttons and menus the way the app and the admin do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { availability } from "../content/availability.ts";
import { KIT_PATH, KIT_STEPS, PLAYBOOK, SHOTS, WYCD_PATH, WYCD_SECTIONS, weakest } from "../lib/guides.ts";
import { messages } from "../lib/messages.ts";
import { FIXED_PATHS } from "../lib/site.ts";
import type { Availability } from "../lib/types.ts";

const LANGS = ["en", "vi"] as const;
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const everyString = (node: unknown, out: string[] = []): string[] => {
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) node.forEach((n) => everyString(n, out));
  else if (node && typeof node === "object") Object.values(node).forEach((n) => everyString(n, out));
  return out;
};
const pageText = (lang: "en" | "vi") => [...everyString(messages[lang].wycd), ...everyString(messages[lang].kit)];

test("both pages are in the sitemap and have their own paths", () => {
  assert.equal(WYCD_PATH, "/what-you-can-do");
  assert.equal(KIT_PATH, "/club-setup");
  for (const p of [WYCD_PATH, KIT_PATH]) assert.ok((FIXED_PATHS as readonly string[]).includes(p), `${p} is not in FIXED_PATHS`);
});

test("metadata: a title and a description within length, in both languages", () => {
  for (const lang of LANGS) {
    for (const m of [messages[lang].wycd, messages[lang].kit]) {
      assert.ok(m.seoTitle.length > 0 && m.seoTitle.length <= 70, `${lang}: title ${m.seoTitle.length}`);
      assert.ok(m.seoDescription.length >= 40 && m.seoDescription.length <= 200, `${lang}: description ${m.seoDescription.length}`);
    }
  }
  assert.notEqual(messages.en.wycd.seoTitle, messages.en.kit.seoTitle);
});

test("four sections in order, each feature has words in both languages", () => {
  assert.deepEqual(WYCD_SECTIONS.map((s) => s.id), ["play", "compete", "track", "belong"]);
  assert.deepEqual(WYCD_SECTIONS.map((s) => messages.en.wycd.sections[s.id].title), ["Play", "Compete", "Track", "Belong"]);
  for (const lang of LANGS) {
    for (const s of WYCD_SECTIONS) {
      const text = messages[lang].wycd.sections[s.id];
      assert.ok(text.title && text.lead, `${lang} ${s.id}`);
      assert.deepEqual(Object.keys(text.items).sort(), s.items.map(([id]) => id).sort(), `${lang} ${s.id}: every feature has a line, and every line a feature`);
      for (const [id] of s.items) {
        const item = (text.items as Record<string, { name: string; body: string }>)[id];
        assert.ok(item.name.length > 3 && item.body.length > 30, `${lang} ${s.id}.${id}`);
      }
    }
  }
});

test("the admin playbook is Monday poll, midweek lineup, Sunday recap", () => {
  assert.deepEqual(PLAYBOOK.map(([id]) => id), ["mon", "mid", "sun"]);
  assert.match(messages.en.wycd.playbook.steps.mon.title, /poll/i);
  assert.match(messages.en.wycd.playbook.steps.mid.title, /lineup/i);
  assert.match(messages.en.wycd.playbook.steps.sun.body, /recap/i);
  assert.match(messages.vi.wycd.playbook.steps.mon.title, /bình chọn/i);
});

test("every chip stands on a real line of the availability list, and the weakest line wins", () => {
  const known = new Set(availability.items.map((i) => i.key));
  for (const s of WYCD_SECTIONS) for (const [id, keys] of s.items) for (const k of keys) assert.ok(known.has(k), `${s.id}.${id} uses unknown availability key ${k}`);
  const content = { availability } as { availability: Availability };
  // The weekly recap needs Community and Skill ratings: it is as available as the weaker of the two.
  assert.equal(weakest(content, ["social", "ratings"])?.status, "soon");
  const live = { availability: { ...availability, items: availability.items.map((i) => ({ ...i, status: i.key === "social" ? ("limited" as const) : ("live" as const) })) } };
  assert.equal(weakest(live, ["ratings"])?.status, "live");
  assert.equal(weakest(live, ["ratings", "social"])?.status, "limited");
  assert.equal(weakest(live, ["no-such-line"])?.status, "soon", "an unknown line counts as not yet available");
  assert.equal(weakest(live, []), undefined);
});

test("the features that clubs cannot switch on themselves are the ones the kit says we switch on", () => {
  const registry = read("../../../packages/modules/src/registry.ts");
  for (const id of ["polls", "ratings", "social"]) {
    assert.match(registry, new RegExp(`id: "${id}",[\\s\\S]*?availability: "hidden"`), `${id} is hidden in the registry, so the Modules page does not list it`);
  }
  assert.match(registry, /id: "round-robin",[\s\S]*?name: \{ en: "Round robin & mini games"/);
  assert.doesNotMatch(registry.slice(registry.indexOf('id: "round-robin"'), registry.indexOf('id: "day-requests"')), /availability:/, "round robin is not hidden");
  assert.match(messages.en.kit.steps.modules.body.join(" "), /We switch them on for your club/);
});

test("the kit uses the admin's own menu and button names", () => {
  const registry = read("../../../packages/modules/src/registry.ts");
  const admin = read("../../../packages/i18n/src/admin.ts");
  const rotation = read("../../../packages/i18n/src/rotation.ts");
  const nav = (label: string) => assert.match(registry, new RegExp(`label: "${label}"`), `admin menu: ${label}`);
  nav("Today");
  nav("Players");
  nav("Pricing & settings");
  nav("Rotating partners");
  const key = (src: string, k: string, value: string) => assert.ok(new RegExp(`\\b${k}: "${value}"`).test(src), `${k} is "${value}"`);
  key(admin, "mod_title", "Modules");
  key(admin, "ppl_create_title", "Create accounts for members");
  key(admin, "ppl_welcome_title", "Welcome emails");
  key(admin, "nav_group_play", "Play");
  key(rotation, "a_new_title", "Plan a night");
  key(rotation, "a_start_first", "Start round 1 and tell the players");
  key(rotation, "a_finish", "Finish the night");
  const en = messages.en.kit;
  const said = en.steps.signin.done + " " + en.steps.modules.body.join(" ") + en.steps.profiles.body.join(" ") + en.steps.night.body.join(" ");
  for (const name of ["Today", "Pricing & settings", "Modules", "Round robin & mini games", "Rotating partners", "Players", "Create accounts for members", "Welcome emails", "Plan a night", "Start round 1 and tell the players", "Finish the night"]) {
    assert.ok(said.includes(name), `the English kit names ${name}`);
  }
  // The admin is in English for now, so the Vietnamese kit keeps the admin's names as they are.
  const vi = messages.vi.kit;
  const saidVi = vi.steps.signin.done + " " + vi.steps.modules.body.join(" ") + vi.steps.profiles.body.join(" ") + vi.steps.night.body.join(" ");
  for (const name of ["Today", "Pricing & settings", "Modules", "Round robin & mini games", "Rotating partners", "Players", "Create accounts for members", "Welcome emails", "Plan a night", "Start round 1 and tell the players", "Finish the night"]) {
    assert.ok(saidVi.includes(name), `the Vietnamese kit names ${name}`);
  }
});

test("the kit uses the app's own button names, in each language", () => {
  const en = messages.en.kit;
  const vi = messages.vi.kit;
  const text = { en: [...en.steps.signin.body, ...en.steps.join.body, ...en.steps.poll.body, ...en.steps.night.body].join(" "), vi: [...vi.steps.signin.body, ...vi.steps.join.body, ...vi.steps.poll.body, ...vi.steps.night.body].join(" ") };
  const wycd = { en: Object.values(messages.en.wycd.playbook.steps).map((s) => s.body).join(" "), vi: Object.values(messages.vi.wycd.playbook.steps).map((s) => s.body).join(" ") };
  // app-en.ts and app-vi.ts are one language each; the namespace files hold English first, then `const vi`.
  const appFile = (lang: "en" | "vi") => (lang === "en" ? "app-en.ts" : "app-vi.ts");
  const pick = (lang: "en" | "vi", file: string, k: string) => {
    const src = read(`../../../packages/i18n/src/${file}`);
    const from = lang === "vi" && !file.startsWith("app-") ? src.indexOf("const vi") : 0;
    const m = new RegExp(`^  ${k}: "([^"]+)"`, "m").exec(src.slice(from));
    assert.ok(m, `${lang} ${k} in ${file}`);
    return m[1];
  };
  for (const lang of LANGS) {
    assert.ok(text[lang].includes(pick(lang, appFile(lang), "settings_club_admin")), `${lang}: Club admin`);
    assert.ok(text[lang].includes(pick(lang, appFile(lang), "polls_new")), `${lang}: New poll`);
    assert.ok(text[lang].includes(pick(lang, appFile(lang), "polls_form_submit")), `${lang}: Post poll`);
    assert.ok(text[lang].includes(pick(lang, appFile(lang), "polls_close")), `${lang}: Close poll`);
    assert.ok(text[lang].includes(pick(lang, "lineup.ts", "build_submit")), `${lang}: Build lineup`);
    assert.ok(text[lang].includes(pick(lang, "lineup.ts", "publish")), `${lang}: Publish lineup`);
    assert.ok(text[lang].includes(pick(lang, "club-join.ts", "link_copy")), `${lang}: Copy link`);
    for (const k of ["level_public", "level_request", "level_private"]) assert.ok(text[lang].includes(pick(lang, "club-join.ts", k)), `${lang}: ${k}`);
    assert.ok(wycd[lang].includes(pick(lang, appFile(lang), "polls_new")), `${lang}: the playbook says New poll`);
    assert.ok(wycd[lang].includes(pick(lang, appFile(lang), "polls_short")), `${lang}: the playbook says Polls`);
  }
});

test("the kit has the three jobs, in order, ending at the first poll and the first night", () => {
  assert.deepEqual([...KIT_STEPS], ["signin", "modules", "join", "profiles", "poll", "night"]);
  for (const lang of LANGS) {
    const k = messages[lang].kit;
    for (const id of KIT_STEPS) {
      assert.ok(k.steps[id].title && k.steps[id].body.length >= 1 && k.steps[id].done, `${lang} ${id}`);
    }
    assert.ok(k.before.length >= 2);
  }
});

test("no invented numbers, no emoji, no prices, no placeholder text", () => {
  for (const lang of LANGS) {
    for (const s of pageText(lang)) {
      assert.doesNotMatch(s, /\p{Extended_Pictographic}/u, `emoji in "${s}"`);
      assert.doesNotMatch(s, /(NZ)?\$\s?\d|\d+\s?(₫|VND|NZD)/, `a price in "${s}"`);
      assert.doesNotMatch(s, /\[(#|Name|Club name)[^\]]*\]|lorem ipsum|TODO/i, `placeholder in "${s}"`);
      assert.doesNotMatch(s, /\d+%|\b\d{3,}\b/, `a statistic in "${s}"`);
    }
  }
});

test("rotating nights never claim to move ratings, and the recap is opt-in with no notification", () => {
  assert.doesNotMatch(messages.en.wycd.sections.play.items.rotation.body, /rating/i);
  assert.match(messages.en.wycd.sections.track.items.recap.name, /opt-in/);
  assert.match(messages.en.wycd.sections.track.items.recap.body, /switches it on/);
  assert.match(messages.en.wycd.sections.track.items.recap.body, /no notification/);
  assert.match(messages.vi.wycd.sections.track.items.recap.body, /không gửi thông báo/);
});

test("screenshots: none are invented, and any that are supplied exist and have alt text", () => {
  for (const [id, shot] of Object.entries(SHOTS)) {
    assert.ok(existsSync(new URL(`../public${shot.src}`, import.meta.url)), `${id}: ${shot.src} is not in public/`);
    assert.ok(shot.alt.en.trim() && shot.alt.vi.trim() && shot.alt.en !== shot.alt.vi, `${id}: alt text in both languages`);
    assert.ok(shot.width > 0 && shot.height > 0);
  }
});
