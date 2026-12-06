// What's new on luvallplay.com. The ONE list behind the ticker, the strip under the hero and /whats-new
// (lib/whats-new.ts). A scheduled task refreshes it (docs/whats-new-task.md): edit entries here, nothing else.
// Rules: `new` = shipped and merged on main; `soon` = a planned item with a target date, in marketing-safe words.
// Every text has en, vi and zh. No chat or messaging, ever (owner decision, 5 Dec 2026).
// Keep claims in step with content/availability.ts (a feature it calls "soon" must not read as fully live here).
import type { Entry } from "../lib/whats-new";

export const UPDATED = "2026-12-06";

export const WHATS_NEW: Entry[] = [
  {
    key: "pairs-ladder",
    status: "new",
    date: "2026-12-06",
    highlight: true,
    feature: "challenges",
    title: { en: "Pairs ladder", vi: "Bảng thách đấu đôi", zh: "双人天梯" },
    line: {
      en: "Challenge another pair, climb the ladder, and see every result count.",
      vi: "Thách đấu một cặp khác, leo bảng và xem mỗi kết quả được tính.",
      zh: "挑战其他组合，一路攀登天梯，每场结果都算数。",
    },
    href: "/what-you-can-do",
  },
  {
    key: "vision-singles",
    status: "new",
    date: "2026-12-05",
    highlight: true,
    feature: "vision",
    title: { en: "Vision tracks singles", vi: "Vision theo dõi trận đơn", zh: "Vision 支持单打追踪" },
    line: {
      en: "Vision now finds the court on its own and follows singles as well as doubles.",
      vi: "Vision giờ tự nhận ra sân và theo dõi cả trận đơn lẫn trận đôi.",
      zh: "Vision 现在能自动识别球场，单打和双打都能追踪。",
    },
    href: "/vision",
  },
  {
    key: "rotating-formats",
    status: "new",
    date: "2026-12-05",
    highlight: true,
    feature: "matchDay",
    title: { en: "Mexicano and King of the Court", vi: "Mexicano và King of the Court", zh: "Mexicano 与 King of the Court" },
    line: {
      en: "Two new formats for rotating-partner nights, next to the classic rotation.",
      vi: "Hai thể thức mới cho buổi chơi đổi cặp, bên cạnh cách xoay cặp quen thuộc.",
      zh: "轮换搭档之夜新增两种玩法，和经典轮换并列可选。",
    },
    href: "/guides/rotating-partner-night",
  },
  {
    key: "community-reactions",
    status: "new",
    date: "2026-12-06",
    highlight: false,
    title: { en: "Richer Community posts", vi: "Bài đăng Cộng đồng phong phú hơn", zh: "更丰富的社区动态" },
    line: {
      en: "Photos, link previews and five kinds of reaction, now in the Three Wolves Community pilot.",
      vi: "Ảnh, bản xem trước liên kết và năm kiểu phản hồi, nay có trong thử nghiệm Cộng đồng tại Three Wolves.",
      zh: "照片、链接预览和五种回应，现已加入 Three Wolves 的社区试点。",
    },
  },
  {
    key: "chinese",
    status: "new",
    date: "2026-12-06",
    highlight: false,
    feature: "languages",
    title: { en: "Chinese (Simplified)", vi: "Tiếng Trung (giản thể)", zh: "简体中文" },
    line: {
      en: "The app and this website are being translated into Chinese, step by step.",
      vi: "Ứng dụng và trang web này đang được dịch sang tiếng Trung, từng bước một.",
      zh: "App 和本网站正在逐步翻译成中文。",
    },
  },
  {
    key: "report-a-problem",
    status: "new",
    date: "2026-12-06",
    highlight: false,
    title: { en: "Report a problem from the app", vi: "Báo sự cố ngay trong ứng dụng", zh: "在 App 里直接反馈问题" },
    line: {
      en: "See something wrong? Tell us in a few taps, without leaving the app.",
      vi: "Thấy điều gì chưa ổn? Báo cho chúng tôi chỉ với vài chạm, không cần rời ứng dụng.",
      zh: "发现问题？点几下就能告诉我们，不用离开 App。",
    },
  },
  {
    key: "updates-over-the-air",
    status: "new",
    date: "2026-12-04",
    highlight: false,
    feature: "storeApps",
    title: { en: "Faster app fixes", vi: "Sửa lỗi ứng dụng nhanh hơn", zh: "更快的 App 修复" },
    line: {
      en: "Small fixes now reach the iPhone app over the air, without waiting for a new version.",
      vi: "Các bản sửa nhỏ giờ đến ứng dụng iPhone qua mạng, không cần chờ phiên bản mới.",
      zh: "小修复现在通过网络直接送达 iPhone App，不必等新版本。",
    },
  },
  {
    key: "weekly-recap",
    status: "new",
    date: "2026-12-05",
    highlight: false,
    title: { en: "Weekly recap on the club page", vi: "Tổng kết tuần trên trang câu lạc bộ", zh: "俱乐部页面的每周回顾" },
    line: {
      en: "Each week the club page posts the results and the biggest movers on its own.",
      vi: "Mỗi tuần trang câu lạc bộ tự đăng kết quả và những người tiến bộ nhất.",
      zh: "每周，俱乐部页面会自动发布战绩和进步最大的球员。",
    },
  },
  {
    key: "club-covers",
    status: "new",
    date: "2026-12-04",
    highlight: false,
    title: { en: "Club cover images", vi: "Ảnh bìa câu lạc bộ", zh: "俱乐部封面图" },
    line: {
      en: "Club admins can set a cover image for their club page.",
      vi: "Quản trị viên có thể đặt ảnh bìa cho trang câu lạc bộ.",
      zh: "俱乐部管理员可以为俱乐部页面设置封面图。",
    },
  },
  {
    key: "vision-from-recording",
    status: "soon",
    date: "2026-12-23",
    highlight: true,
    feature: "vision",
    title: { en: "Match from a recording", vi: "Trận đấu từ video ghi hình", zh: "用录像生成比赛记录" },
    line: {
      en: "Upload a recording and Vision drafts the match and score, for you to confirm.",
      vi: "Tải video lên và Vision soạn sẵn trận đấu và tỷ số để bạn xác nhận.",
      zh: "上传录像，Vision 会生成比赛和比分草稿，由你确认。",
    },
    href: "/vision",
  },
];
