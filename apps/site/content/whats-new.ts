// What's new on luvallplay.com. The ONE list behind the ticker, the strip under the hero and /whats-new
// (lib/whats-new.ts). A scheduled task refreshes it (docs/whats-new-task.md): edit entries here, nothing else.
// Rules: `new` = shipped and merged on main; `soon` = a planned item with a target date, in marketing-safe words.
// Every text has en, vi and zh. No chat or messaging, ever (owner decision, 5 Dec 2026).
// Keep claims in step with content/availability.ts (a feature it calls "soon" must not read as fully live here).
import type { Entry } from "../lib/whats-new";

export const UPDATED = "2026-12-09";

export const WHATS_NEW: Entry[] = [
  {
    key: "android-app",
    status: "new",
    date: "2026-12-09",
    highlight: true,
    feature: "androidApp",
    title: { en: "Luvallplay is on Google Play", vi: "Luvallplay đã có trên Google Play", zh: "Luvallplay 已登陆 Google Play" },
    line: {
      en: "The Android app is out. Download it free from Google Play; the iPhone app is on the App Store.",
      vi: "Ứng dụng Android đã ra mắt. Tải miễn phí trên Google Play; ứng dụng iPhone đã có trên App Store.",
      zh: "Android 版 App 已上线，可在 Google Play 免费下载；iPhone 版在 App Store。",
    },
    href: "/get-the-app",
  },
  {
    key: "vision-court",
    status: "new",
    date: "2026-12-05",
    highlight: true,
    feature: "vision",
    title: { en: "Vision finds the court itself", vi: "Vision tự nhận ra sân", zh: "Vision 自动识别球场" },
    line: {
      en: "Set up your camera anywhere sensible and Vision finds the court lines on its own.",
      vi: "Đặt máy quay ở bất kỳ vị trí hợp lý nào, Vision sẽ tự tìm ra vạch sân.",
      zh: "把相机放在合适的位置，Vision 会自己找到球场边线。",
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
    key: "vision-from-recording",
    status: "soon",
    date: "2026-12-23",
    highlight: false,
    feature: "vision",
    title: { en: "Match from a recording", vi: "Trận đấu từ video ghi hình", zh: "用录像生成比赛记录" },
    line: {
      en: "We are working on drafting a match from an uploaded recording, for you to confirm.",
      vi: "Chúng tôi đang làm tính năng soạn trận đấu từ video đã tải lên, để bạn xác nhận.",
      zh: "我们正在开发：根据上传的录像生成比赛草稿，由你确认。",
    },
    href: "/vision",
  },
];
