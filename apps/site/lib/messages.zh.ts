// Chinese (Simplified) interface words for the website: a deep partial of the
// English shape in messages.ts. A key left out reads English (messages.ts
// merges this over the English one, functions included), so add keys here one
// section at a time. First draft, not yet reviewed by a fluent speaker:
// docs/i18n/zh-chinese.md and docs/i18n/zh-glossary.md ("Z4a additions").
// Never translate Luvallplay, Vision or Arena; never use 狼 (a test rejects it).
import type { PartialMessages } from "./messages";

export const zh: PartialMessages = {
  langName: "简体中文",
  skip: "跳到正文",
  home: "Luvallplay 首页",
  nav: {
    main: "主导航",
    footer: "页脚",
    menu: "菜单",
    findClub: "找俱乐部",
    vision: "Vision",
    forClubs: "面向俱乐部",
    pricing: "费用",
    about: "关于我们",
    security: "安全",
    help: "帮助",
    contact: "联系我们",
    privacy: "隐私",
    terms: "条款",
    childSafety: "儿童安全",
    support: "支持",
    getApp: "下载应用",
    startClub: "创建你的俱乐部",
    logIn: "登录 / 注册",
    whatYouCanDo: "你能做什么",
    clubSetup: "俱乐部设置清单",
    guides: "指南",
  },
  badge: { new: "新", soon: "即将推出", live: "已上线", limited: "抢先体验", demo: "示例", illustration: "插图", sample: "样例" },
  switchLang: "语言",
  theme: { label: "主题", light: "浅色", dark: "深色", auto: "自动" },
  footer: { tagline: "Love all, play.", productOf: "出品方：", sep: "。", rights: "不使用跟踪 Cookie，没有广告。", stores: "Android 应用：即将推出", onAppStore: "App Store 上的 iPhone 应用" },
  availability: { nav: "已上线功能" },
  legal: {
    updated: "最后更新",
    // Shown above the English text of a legal page until ZH_LEGAL_APPROVED (lib/zh-flags.ts).
    zhNotice: "本页暂以英文显示，以英文版本为准。中文版本经审核后会补上。",
  },
  notFound: { title: "出界！", body: "这个页面不在球场内。试试下面这些页面。", home: "首页" },
};
