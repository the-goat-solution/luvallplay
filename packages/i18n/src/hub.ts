// The app restructure's words (docs/design/app-restructure): Home's two highlight sections, Community's tabs (Posts,
// Marketplace), a person's profile with its tabs, Me's tabs and its way to My stats, and the list of a person's own
// listings. Its own namespace, so these words load with those screens and the app's own word lists do not grow.
// English is the source; Vietnamese must have every key (the type says so), and {var} placeholders are filled by
// format() in ./format.ts. The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  // Home.
  home_community: "Community highlights",
  home_market: "Marketplace highlights",
  home_market_strip: "Highlighted listings",
  next_more: "Directions and calendar",
  cal_toggle: "Play calendar",
  // Community's tabs, and a profile's.
  tabs_label: "Community",
  tab_posts: "Posts",
  tab_market: "Marketplace",
  profile_tabs_label: "Profile",
  // Me.
  me_tabs_label: "Me",
  tab_overview: "Overview",
  tab_listings: "Listings",
  stats_sub: "Play days, ranks, history and the ladder",
  club_links: "Club pages",
  posts_join: "Join Community to post, and your posts show here.",
  listings_join: "Join the Marketplace to sell gear you no longer use.",
  // A person's own listings.
  listings_current: "For sale now",
  listings_current_n: "For sale now ({n})",
  listings_ended: "Sold and ended",
  listings_ended_n: "Sold and ended ({n})",
  listings_none: "Nothing for sale right now",
  listings_none_body: "Racquets, shoes, bags: gear you no longer use can go to a player who will.",
  listings_manage: "Manage my listings",
  listings_buyers_one: "1 buyer waiting",
  listings_buyers: "{n} buyers waiting",
  listings_questions_one: "1 question to answer",
  listings_questions: "{n} questions to answer",
} as const;

export type HubKey = keyof typeof en;

const vi: Messages<HubKey> = {
  home_community: "Nổi bật trong Cộng đồng",
  home_market: "Nổi bật trên Chợ",
  home_market_strip: "Tin rao nổi bật",
  next_more: "Chỉ đường và lịch",
  cal_toggle: "Lịch chơi",
  tabs_label: "Cộng đồng",
  tab_posts: "Bài viết",
  tab_market: "Chợ",
  profile_tabs_label: "Trang cá nhân",
  me_tabs_label: "Tôi",
  tab_overview: "Tổng quan",
  tab_listings: "Tin rao",
  stats_sub: "Ngày chơi, thứ hạng, lịch sử và bậc thang",
  club_links: "Trang câu lạc bộ",
  posts_join: "Tham gia Cộng đồng để đăng bài, và bài của bạn sẽ hiện ở đây.",
  listings_join: "Tham gia Chợ để bán đồ bạn không còn dùng.",
  listings_current: "Đang bán",
  listings_current_n: "Đang bán ({n})",
  listings_ended: "Đã bán và đã kết thúc",
  listings_ended_n: "Đã bán và đã kết thúc ({n})",
  listings_none: "Hiện chưa có gì đang bán",
  listings_none_body: "Vợt, giày, túi: đồ bạn không còn dùng có thể đến tay người chơi cần nó.",
  listings_manage: "Quản lý tin rao của tôi",
  listings_buyers_one: "1 người mua đang chờ",
  listings_buyers: "{n} người mua đang chờ",
  listings_questions_one: "1 câu hỏi cần trả lời",
  listings_questions: "{n} câu hỏi cần trả lời",
};

export const hub = { en, vi };

/** The words in English or Vietnamese (another language falls back key by key in the app: lib/ns-words.ts). */
export function hubT(lang: Lang, key: HubKey, vars?: Vars): string {
  return format(hub[lang]?.[key] ?? en[key], vars, lang);
}
