// Social's pure parts (src/screens/social/logic.ts) and its paths (src/lib/nav.ts).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { format } from "@luvallplay/i18n/format";
import { social, RULE_COUNT, RULES_VERSION, type SocialKey } from "@luvallplay/i18n/social";
import { COMMUNITY_RULES_VERSION, REPORT_DUE_HOURS, REPORT_REASONS, cleanText, severityOf } from "@luvallplay/core/social";
import { isHomePath, titleKeyForPath } from "../src/lib/nav.ts";
import {
  ago,
  defaultDisplayName,
  errorKey,
  feedClubParam,
  feedQuery,
  isForEveryone,
  parseScope,
  postVisibilityField,
  isSerious,
  kudosLine,
  matchLine,
  nameProblem,
  personInitials,
  postLine,
  safePhotoUrl,
  SOCIAL_REPORT_REASONS,
  socialState,
  textLength,
  withKudos,
  withoutAuthor,
  withoutPost,
  type FeedPages,
  type Post,
} from "../src/screens/social/logic.ts";

const t = (key: SocialKey, vars?: Record<string, string | number>) => format(social.en[key], vars, "en");
const rank = (i: number) => ["Bronze", "Silver", "Gold"][i] ?? "?";

const post = (over: Partial<Post> = {}): Post => ({
  id: 1,
  kind: "text",
  state: "visible",
  author: { publicId: "AAAAAAAAAAAA", displayName: "Sam", avatarUrl: null },
  club: { slug: "three-wolves", name: "Three Wolves" },
  body: "Good games tonight",
  kudos: 0,
  kudosByMe: false,
  comments: 0,
  createdAt: "2026-11-30T09:00:00.000Z",
  mine: false,
  ...over,
});
const pages = (...lists: Post[][]): FeedPages => ({ pages: lists.map((posts, i) => ({ posts, next: i < lists.length - 1 ? { before: "x", beforeId: 1 } : null })), pageParams: lists.map(() => null) });

describe("Social: the club feed's pages belong to Home", () => {
  test("/community and its pages are Home's, with the feed's title; nothing like it is", () => {
    for (const p of ["/community", "/community/join", "/community/rules", "/community/people/AbCdEf123456", "/community/posts/42"]) {
      assert.equal(isHomePath(p), true, p);
      assert.equal(titleKeyForPath(p), "nav_community", p);
    }
    for (const p of ["/communityx", "/communities"]) assert.equal(isHomePath(p), false, p);
  });
});

describe("Social: who sees what (social.me)", () => {
  const me = { access: "on" as const, profile: { publicId: "AAAAAAAAAAAA", displayName: "Sam", bio: null, visibility: "club" as const, avatarUrl: null, joinedAt: "2026-11-01" }, rulesVersion: "2026-12", rulesCurrent: true, clubs: [], limits: { displayName: 40, bio: 160, post: 500, comment: 300, reportDetails: 1000 } };
  test("no access (404 module_off) is off: nothing of Social shows; other failures are errors, and waiting is loading", () => {
    assert.equal(socialState(undefined, { status: 404, code: "module_off" }), "off");
    assert.equal(socialState(undefined, { status: 500 }), "error");
    assert.equal(socialState(undefined, { status: 0 }), "error");
    assert.equal(socialState(undefined, null), "loading");
  });
  test("joined, not joined, joined under older rules, suspended", () => {
    assert.equal(socialState(me, null), "on");
    assert.equal(socialState({ ...me, profile: null, rulesCurrent: false }, null), "join");
    assert.equal(socialState({ ...me, rulesCurrent: false }, null), "rules");
    assert.equal(socialState({ ...me, access: "suspended", profile: null }, null), "suspended");
    // A saved answer wins over a later failure to refresh it.
    assert.equal(socialState(me, { status: 0 }), "on");
  });
});

describe("Social: a post in words", () => {
  const match = (m: Post["match"], author = "Sam") => post({ kind: "match", body: null, author: { publicId: "AAAAAAAAAAAA", displayName: author, avatarUrl: null }, match: m });
  test("a match names the pairs people can see, and says won or lost", () => {
    assert.equal(matchLine(match({ partner: "Tui", opponents: ["Alex", "Kim"], score: "21-17, 21-19", won: true }), t), "Sam and Tui beat Alex and Kim");
    assert.equal(matchLine(match({ partner: null, opponents: ["Alex", null], score: "21-17", won: false }), t), "Sam lost to Alex and partner");
    assert.equal(matchLine(match({ partner: "Tui", opponents: [null, null], score: null, won: true }), t), "Sam and Tui won a match");
    assert.equal(matchLine(match({ partner: null, opponents: [], score: null, won: false }), t), "Sam played a match");
  });
  test("the Home card's line: a match with its score, a rank-up, words", () => {
    assert.equal(postLine(match({ partner: null, opponents: ["Alex"], score: "21-17, 19-21, 21-15", won: true }), t, rank), "Sam beat Alex 21–17, 19–21, 21–15");
    assert.equal(postLine(post({ kind: "rank_up", body: null, rankIndex: 2 }), t, rank), "Sam reached Gold");
    assert.equal(postLine(post(), t, rank), "Sam: Good games tonight");
  });
  test("how long ago: now, minutes, hours, yesterday, then the date", () => {
    const now = Date.parse("2026-11-30T12:00:00Z");
    const at = (ms: number) => new Date(now - ms).toISOString();
    assert.equal(ago(at(20_000), now, t, "en-NZ"), "just now");
    assert.equal(ago(at(5 * 60_000), now, t, "en-NZ"), "5 min");
    assert.equal(ago(at(2 * 3_600_000), now, t, "en-NZ"), "2 h");
    assert.equal(ago(at(30 * 3_600_000), now, t, "en-NZ"), "yesterday");
    assert.match(ago("2026-11-02T12:00:00Z", now, t, "en-NZ"), /2 Nov/);
  });
  test("initials and the name a person starts with", () => {
    assert.equal(personInitials("Smash Queen"), "SQ");
    assert.equal(personInitials("  sam  "), "S");
    assert.equal(personInitials("Đức Anh"), "ĐA");
    assert.equal(personInitials(""), "?");
    assert.equal(defaultDisplayName("Mia", "Member"), "Mia M.");
    assert.equal(defaultDisplayName("Mia", ""), "Mia");
    assert.equal(defaultDisplayName("", ""), "");
    assert.equal([...defaultDisplayName("A".repeat(60), "B")].length, 40);
  });
  test("a display name is checked as the server checks it (Join, and agreeing again with an old name)", () => {
    assert.equal(nameProblem("Mia M.", 40), null);
    assert.equal(nameProblem("   ", 40), "err_name_required");
    assert.equal(nameProblem("🏸".repeat(40), 40), null, "40 characters, not 80 UTF-16 units");
    assert.equal(nameProblem("🏸".repeat(41), 40), "err_name_too_long");
    assert.equal(nameProblem("  Mia  ", 3), null, "the spaces round it don't count");
  });
});

describe("Social: the feed's pages after an action", () => {
  test("blocking someone takes every post of theirs out of every page", () => {
    const them = { publicId: "BBBBBBBBBBBB", displayName: "Alex", avatarUrl: null };
    const before = pages([post({ id: 3, author: them }), post({ id: 2 })], [post({ id: 1, author: them })]);
    assert.deepEqual(withoutAuthor(before, them.publicId)?.pages.map((p) => p.posts.map((x) => x.id)), [[2], []]);
    assert.equal(withoutAuthor(undefined, them.publicId), undefined);
  });
  test("deleting a post, and kudos given or taken back", () => {
    const before = pages([post({ id: 2 }), post({ id: 1 })]);
    assert.deepEqual(withoutPost(before, 2)?.pages[0].posts.map((p) => p.id), [1]);
    const given = withKudos(before, 1, { kudos: 4, kudosByMe: true });
    assert.deepEqual(given?.pages[0].posts.map((p) => [p.id, p.kudos, p.kudosByMe]), [[2, 0, false], [1, 4, true]]);
  });
  test("the Home card's club filter: one parameter, sorted and without repeats; none for every club", () => {
    assert.equal(feedClubParam(undefined), undefined);
    assert.equal(feedClubParam(["wolves", "foxes", "wolves"]), "foxes,wolves");
    assert.equal(feedClubParam([]), null);
  });
});

describe("Community: All or My club, and who can see a post", () => {
  test("the filter kept on the device: only 'club' is My club; anything else (nothing kept, an old value) is All", () => {
    assert.equal(parseScope("club"), "club");
    for (const v of [null, undefined, "", "all", "everyone", "CLUB"]) assert.equal(parseScope(v), "all", String(v));
  });
  test("what the feed is asked: All is the default and isn't sent; My club is; named clubs (the Home card) decide alone", () => {
    assert.deepEqual(feedQuery("all", undefined), {});
    assert.deepEqual(feedQuery("club", undefined), { scope: "club" });
    assert.deepEqual(feedQuery("club", "three-wolves"), { club: "three-wolves" });
    assert.deepEqual(feedQuery("all", "foxes,wolves"), { club: "foxes,wolves" });
  });
  test("a post is for the club unless the person chose everyone: the club is never sent, so an older server takes it too", () => {
    assert.deepEqual(postVisibilityField("club"), {});
    assert.deepEqual(postVisibilityField("everyone"), { visibility: "everyone" });
  });
  test("a post shared with everyone is marked; one from an older server (no visibility) is the club's", () => {
    assert.equal(isForEveryone(post({ visibility: "everyone" })), true);
    assert.equal(isForEveryone(post({ visibility: "club" })), false);
    assert.equal(isForEveryone(post()), false);
  });
  test("the words: Community in both languages, and the composer's choice says who will see it", () => {
    assert.equal(social.en.title, "Community");
    assert.equal(social.vi.title, "Cộng đồng");
    assert.equal(social.en.preview_title, "Community");
    for (const lang of ["en", "vi"] as const) for (const [key, text] of Object.entries(social[lang])) assert.doesNotMatch(text, /club feed|bảng tin câu lạc bộ/i, `${lang}.${key}`);
    assert.equal(t("compose_who_club_hint", { club: "Three Wolves" }), "Members of Three Wolves.");
    assert.equal(t("compose_who_club_hint_followers", { club: "Three Wolves" }), "Members of Three Wolves, and your followers in other clubs.");
    assert.deepEqual([t("scope_all"), t("scope_club"), t("scope_clubs")], ["All", "My club", "My clubs"]);
  });
});

describe("Social: reports and refusals", () => {
  test("the reasons a post can be reported for are the server's, less the Marketplace's own", () => {
    assert.deepEqual([...SOCIAL_REPORT_REASONS].sort(), REPORT_REASONS.filter((r) => r !== "prohibited_item").sort());
    for (const r of REPORT_REASONS) assert.equal(isSerious(r), severityOf(r) === "serious", r);
  });
  test("a refusal's words, or the general ones", () => {
    assert.equal(errorKey("not_allowed"), "err_not_allowed");
    assert.equal(errorKey("adult_required"), "err_adult_required");
    assert.equal(errorKey("something_new"), "err_generic");
    assert.equal(errorKey(undefined), "err_generic");
  });
  test("the rules' words are the version the server asks for, every rule in both languages, and no emoji", () => {
    assert.equal(RULES_VERSION, COMMUNITY_RULES_VERSION);
    for (let i = 1; i <= RULE_COUNT; i++) for (const lang of ["en", "vi"] as const) {
      assert.ok(social[lang][`rule_${i}` as SocialKey], `rule_${i} ${lang}`);
      assert.ok(social[lang][`rule_${i}_title` as SocialKey], `rule_${i}_title ${lang}`);
    }
    for (const lang of ["en", "vi"] as const) for (const [k, v] of Object.entries(social[lang])) assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang}.${k}`);
    assert.deepEqual(Object.keys(social.vi).sort(), Object.keys(social.en).sort());
  });
  test("held text is never said to wait for a moderator: nothing shows it to one, and nothing releases it", () => {
    for (const lang of ["en", "vi"] as const) {
      const held = Object.entries(social[lang]).filter(([k]) => /held/.test(k));
      assert.ok(held.length >= 2, `${lang}: the held lines`);
      for (const [k, v] of held) {
        assert.doesNotMatch(v, /moderator|kiểm duyệt|until|cho đến khi/i, `${lang}.${k} promises a moderator's check`);
        assert.match(v, lang === "en" ? /only you/i : /chỉ bạn/i, `${lang}.${k} says only the author sees it`);
      }
    }
  });
  test("the rules say adults only, give the response times the server's deadlines use, and where to ask again", () => {
    const hours = { en: (n: number) => `within ${n} hours`, vi: (n: number) => `trong vòng ${n} giờ` };
    for (const lang of ["en", "vi"] as const) {
      const w = social[lang];
      assert.match(w.rule_3, /18/, `${lang}: rule 3 says 18`);
      for (const n of [REPORT_DUE_HOURS.serious, REPORT_DUE_HOURS.normal]) assert.ok(w.rules_times.includes(hours[lang](n)), `${lang}: rules_times says ${hours[lang](n)}`);
      // The appeal names the safety contact when the server gives one, and the safety team when it doesn't.
      assert.ok(w.rules_appeal.includes("{email}"), `${lang}: rules_appeal has {email}`);
      assert.ok(!w.rules_appeal_plain.includes("{"), `${lang}: rules_appeal_plain has no placeholder`);
      assert.equal(format(w.rules_appeal, { email: "safety@example.test" }).includes("safety@example.test"), true);
    }
  });
});

describe("Social: what the person types and what the server shows", () => {
  test("a length is counted as the server counts it (code points, after spaces are tidied)", () => {
    const samples = ["Hi", "  Great   games\ntonight ", "Chúc mừng", "Chu\u0301c mu\u031bø\u0300ng", "🏸🏸🏸", "👍🏽 well played", "a\u00a0\u00a0b", "\t\n", "", "x".repeat(500)];
    for (const s of samples) {
      const server = cleanText(s, 10_000);
      assert.equal(textLength(s), server.ok ? [...server.text].length : 0, JSON.stringify(s));
    }
    // An emoji is one character, not two UTF-16 units: 300 of them fit a 300-character comment.
    assert.equal(textLength("🏸".repeat(300)), 300);
    assert.equal(cleanText("🏸".repeat(300), 300).ok, true);
  });

  test("a post's photo is shown only from an https address", () => {
    assert.equal(safePhotoUrl("https://store.public.blob.vercel-storage.com/social-photos/3/a.jpg"), "https://store.public.blob.vercel-storage.com/social-photos/3/a.jpg");
    for (const bad of ["http://example.com/a.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA", "//example.com/a.jpg", "/a.jpg", "not a url", "", undefined]) assert.equal(safePhotoUrl(bad), null, String(bad));
  });
});

describe("the line under a post that says who gave kudos", () => {
  const say = (lang: "en" | "vi") => (key: SocialKey, vars?: Record<string, string | number>) => format(social[lang][key], vars, lang);
  const en = say("en");
  const line = (kudos: number, kudosByMe: boolean, kudosBy?: string[], t = en) => kudosLine({ kudos, kudosByMe, ...(kudosBy ? { kudosBy } : {}) }, t);

  test("no kudos, no line", () => {
    assert.equal(line(0, false), null);
  });

  test("names first (the reader as You), then how many more, as Facebook says it", () => {
    assert.equal(line(1, true), "You");
    assert.equal(line(1, false, ["Anna"]), "Anna");
    assert.equal(line(2, true, ["Anna"]), "You and Anna");
    assert.equal(line(2, false, ["Anna", "Ben"]), "Anna and Ben");
    assert.equal(line(3, true, ["Anna", "Ben"]), "You, Anna and 1 other");
    assert.equal(line(3, false, ["Anna", "Ben"]), "Anna, Ben and 1 other");
    assert.equal(line(5, true, ["Anna", "Ben"]), "You, Anna and 3 others");
    assert.equal(line(9, false, ["Anna", "Ben"]), "Anna, Ben and 7 others");
    assert.equal(line(4, true), "You and 3 others");
  });

  test("no names to give (an older server) is the plain count; never a negative 'others'", () => {
    assert.equal(line(1, false), "1 kudos");
    assert.equal(line(7, false), "7 kudos");
    assert.equal(line(1, false, ["Anna", "Ben"]), "1 kudos", "more names than kudos (a count read before the names): the count, not '-1 others'");
  });

  test("in Vietnamese too, and every key is there in both languages", () => {
    const vi = say("vi");
    assert.equal(line(5, true, ["An", "Bình"], vi), "Bạn, An và 3 người khác");
    assert.equal(line(2, false, ["An", "Bình"], vi), "An và Bình");
    for (const key of ["kudos_you", "kudos_by_1", "kudos_by_2", "kudos_by_1_one", "kudos_by_1_n", "kudos_by_2_one", "kudos_by_2_n", "kudos_list_title", "kudos_list_open", "kudos_list_more"] as const) {
      assert.ok(social.en[key] && social.vi[key], key);
    }
  });
});
