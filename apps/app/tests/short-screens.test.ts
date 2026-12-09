// Short screens (an iPhone with its bars, a phone on its side): popups are placed where all of them can be seen
// (lib/popup-place.ts), and a player's card keeps its room for the card (screens/arena/PersonActions.tsx, PlayerCard.tsx).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { placeBox } from "../src/lib/popup-place.ts";
import { ARENA_COPY } from "../src/screens/arena/copy.ts";

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("a popup's place (lib/popup-place.ts)", () => {
  const room = { left: 8, top: 8, right: 382, bottom: 552 };
  const menu = { width: 200, height: 100 };

  test("under its button when there is room, its right edge on the button's", () => {
    const p = placeBox({ left: 300, top: 60, right: 344, bottom: 104 }, menu, room);
    assert.equal(p.side, "below");
    assert.equal(p.top, 110);
    assert.equal(p.left, 144);
    assert.equal(p.maxHeight, null);
  });

  test("over its button when the room below (a sheet's foot, the tab bar) can't hold it", () => {
    const p = placeBox({ left: 300, top: 480, right: 344, bottom: 524 }, menu, room);
    assert.equal(p.side, "above");
    assert.equal(p.top, 480 - 6 - 100);
    assert.equal(p.maxHeight, null);
  });

  test("on the roomier side with a scroll of its own when neither side holds it", () => {
    const p = placeBox({ left: 300, top: 400, right: 344, bottom: 444 }, { width: 200, height: 450 }, room);
    assert.equal(p.side, "above");
    assert.equal(p.top, 8);
    assert.equal(p.maxHeight, 400 - 8 - 6);
  });

  test("moved sideways just enough to stay inside", () => {
    assert.equal(placeBox({ left: 10, top: 60, right: 54, bottom: 104 }, menu, room).left, 8, "a '···' near the left edge");
    assert.equal(placeBox({ left: 350, top: 60, right: 374, bottom: 84 }, menu, room, "start").left, 382 - 200, "an 'i' near the right edge");
  });
});

describe("a player's card on a short screen", () => {
  const actions = src("../src/screens/arena/PersonActions.tsx");
  const card = src("../src/screens/leaderboard/PlayerCard.tsx");

  test("Challenge and Team up sit in one row, with one 'i' beside them", () => {
    const row = actions.slice(actions.indexOf('className="person-arena-row"'));
    const end = row.indexOf("</InfoTip>");
    assert.ok(end > 0, "the row ends with the InfoTip");
    const inRow = row.slice(0, end);
    assert.match(inRow, /t\("singles_btn"\)/);
    assert.match(inRow, /t\("team_btn_profile"\)/);
    assert.match(inRow, /<InfoTip label=\{t\("person_info"\)\}>/);
  });

  test("what each does is still there, in the 'i' (not under the buttons)", () => {
    const tip = actions.slice(actions.indexOf("<InfoTip"), actions.indexOf("</InfoTip>"));
    assert.match(tip, /t\("singles_help", \{ name \}\)/);
    assert.match(tip, /t\("team_help", \{ name \}\)/);
    assert.match(tip, /t\("team_replaces"\)/);
    const outside = actions.replace(tip, "");
    assert.doesNotMatch(outside, /singles_help|team_help/, "the captions aren't stacked under the buttons any more");
  });

  test("the labels are short enough to sit side by side, in every language", () => {
    for (const lang of ["en", "vi"] as const) {
      assert.ok(ARENA_COPY[lang].singles_btn.length <= 16, `${lang}: ${ARENA_COPY[lang].singles_btn}`);
      assert.ok(ARENA_COPY[lang].person_info.length > 0);
    }
  });

  test("its '···' is in the head beside the close, not at the end of the scrolling body", () => {
    const head = card.slice(card.indexOf('className="pc-head"'), card.indexOf('className="pc-body"'));
    assert.match(head, /<CardMore /);
    assert.match(head, /pc-close/);
  });
});

describe("popups are never cut off or covered", () => {
  test("the '···' menu and the 'i' note are placed by lib/popup-place.ts, as popovers (the top layer)", () => {
    for (const file of ["../src/components/OverflowMenu.tsx", "../src/components/InfoTip.tsx"]) {
      const s = src(file);
      assert.match(s, /placePopup\(/, file);
      assert.match(s, /popover="manual"/, file);
    }
    assert.match(src("../src/lib/popup-place.ts"), /showPopover\(\)/);
  });

  test("both are fixed in place, so a scrolling box around them never clips them", () => {
    const social = readFileSync(new URL("../src/styles/social.css", import.meta.url), "utf8");
    const app = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
    assert.match(social, /\.overflow-menu-list \{\s*position: fixed;/);
    assert.match(app, /\.info-tip-note \{\s*position: fixed;/);
  });
});
