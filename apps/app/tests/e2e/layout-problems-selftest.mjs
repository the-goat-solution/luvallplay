// Does the sweep's detector (layout-problems.mjs textProblems) see what it says it sees? A page with one of each
// problem, and their clean twins, in a real browser; no harness needed.
//
//   node tests/e2e/layout-problems-selftest.mjs
//
// Prints one line per case (ok / FAIL) and exits 1 when any failed.
import { createRequire } from "node:module";
import { textProblems } from "./layout-problems.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");

// name → [html, the kind expected (a piece of it), or null for "nothing found"]
const CASES = {
  "an ellipsis on a button": [`<button style="width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Quản lý gói thành viên</button>`, "shortened"],
  "an ellipsis on a listing's title inside its link": [`<a href="#x" style="display:block;width:80px"><span class="market-title" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Yonex Astrox 88D, 4U, restrung in October</span></a>`, null],
  "the same title with no way to the whole of it": [`<div style="width:80px"><span class="market-title" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Yonex Astrox 88D, 4U, restrung in October</span></div>`, "shortened"],
  "a line clamp on a heading": [`<h2 style="width:90px;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden">Nổi bật trong cộng đồng của bạn</h2>`, "line clamp"],
  "text cut off by its box": [`<div style="width:70px;overflow:hidden;white-space:nowrap">Đánh giá sau giao dịch</div>`, "cut off by its box"],
  "text spilling out of its box": [`<div style="width:70px;white-space:nowrap;background:#eee">Đánh giá sau giao dịch</div>`, "spills out"],
  "words on top of words": [`<div style="position:relative;height:30px"><span style="position:absolute;left:0">Hàng tháng</span><span style="position:absolute;left:20px">Thứ Sáu</span></div>`, "words on top of words"],
  "text under something else": [`<div style="position:relative;height:30px"><span>Tin rao của tôi</span><div style="position:absolute;inset:0;background:#fff"></div></div>`, "covered"],
  "initials under a small mark that taps pass through": [`<span style="position:relative;display:inline-flex"><span style="display:inline-block;width:22px;height:22px;font-size:10px;line-height:22px;text-align:center;background:#333;color:#fff">HS</span><span style="position:absolute;right:-2px;bottom:-2px;width:14px;height:14px;background:#fff;pointer-events:none"></span></span>`, "covered"],
  "a word broken in two": [`<div style="width:40px;overflow-wrap:anywhere">thành viên Marketplace</div>`, "a word broken in two"],
  "a button's label on three lines": [`<button style="width:70px">Chưa, không có giao dịch này</button>`, "a label on 3+ lines"],
  "a line that starts with a separator": [`<h2 style="width:95px;font-size:16px">Hàng tháng · Thứ Sáu</h2>`, 'a line starts with'],
  "the same line with the dot kept to the word before": [`<h2 style="width:95px;font-size:16px">Hàng tháng · Thứ Sáu</h2>`, null],
  "a placeholder wider than its field": [`<input style="width:120px" placeholder="Tìm trong câu lạc bộ của bạn">`, "placeholder"],
  "a row that scrolls sideways, cut between two chips": [`<div style="display:flex;gap:10px;width:200px;overflow-x:auto;scrollbar-width:none"><span style="flex:none;width:95px">Tất cả</span><span style="flex:none;width:95px">Vợt</span><span style="flex:none;width:95px">Giày</span></div>`, "no hint"],
  "the same row with a chip half shown": [`<div style="display:flex;gap:10px;width:200px;overflow-x:auto;scrollbar-width:none"><span style="flex:none;width:80px">Tất cả</span><span style="flex:none;width:80px">Vợt</span><span style="flex:none;width:80px">Giày</span></div>`, null],
  "a mark under a letter on gradient text with a short box": [`<h1 style="font-size:36px;line-height:0.92;text-transform:uppercase;background:linear-gradient(#000,#333);-webkit-background-clip:text;background-clip:text;color:transparent">Bảng xếp hạng</h1>`, "not painted"],
  "the same title with a taller box": [`<h1 style="font-size:36px;line-height:0.92;text-transform:uppercase;background:linear-gradient(#000,#333);-webkit-background-clip:text;background-clip:text;color:transparent;padding-block:0.2em 0.3em">Bảng xếp hạng</h1>`, null],
  "text under a fixed bar at the top of the page": [`<div style="position:fixed;top:0;left:0;right:0;height:40px;background:#036"></div><p style="margin:0">Chào buổi tối</p><div style="height:1500px"></div>`, "covered at the end of the page"],
  "a chart's label running out of its picture": [`<svg viewBox="0 0 200 40" width="200" height="40"><text x="180" y="30" font-size="12">Tháng 12</text></svg>`, "cut off by its picture"],
  "the same label written back from the edge": [`<svg viewBox="0 0 200 40" width="200" height="40"><text x="198" y="30" font-size="12" text-anchor="end">Tháng 12</text></svg>`, null],
  "plain text": [`<p>Thứ 6, 11 thg 12 · 19:00 – 21:00 · Pioneer Stadium</p><button>Không đến được</button>`, null],
};

const browser = await chromium.launch();
let failed = 0;
for (const [name, [html, want]] of Object.entries(CASES)) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.setContent(`<!doctype html><html lang="vi"><body style="margin:8px;font:16px/1.4 sans-serif">${html}</body></html>`);
  const found = (await page.evaluate(textProblems)).map(([kind]) => kind);
  const ok = want === null ? found.length === 0 : found.some((k) => k.includes(want));
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `  (wanted ${want ?? "nothing"}, found ${JSON.stringify(found)})`}`);
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
