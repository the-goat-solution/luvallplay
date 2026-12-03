// Compete's board of the players' app's new navigation (build sheet N1, behind the app's navV2 flag): the Filters sheet,
// the line of applied filters and the viewer's own row. Its own namespace, so the app's first screen doesn't carry
// these words (they load with that screen). The tab's name and the board's own words (points, periods) are in ./app-en.ts.
// English is the source; Vietnamese must have every key (the type says so).
import type { Messages } from "./format.ts";

const en = {
  compete_filters: "Filters",
  compete_filters_applied: "Filters, {n} applied",
  compete_show_results: "Show results",
  compete_close: "Close",
  compete_clear: "Clear",
  compete_clear_all: "Clear filters",
  compete_applied: "Applied filters",
  compete_jump: "Jump to me",
  compete_pinned: "Your row: rank {rank}, {points}. Jump to it.",
  compete_unranked: "You have no points here yet.",
  compete_no_match: "No one has points for these filters yet.",
  compete_count: "{n} players",
  compete_count_1: "1 player",
  compete_show_all: "Show all {n}",
};

export type CompeteKey = keyof typeof en;

const vi: Messages<CompeteKey> = {
  compete_filters: "Bộ lọc",
  compete_filters_applied: "Bộ lọc, đã áp dụng {n}",
  compete_show_results: "Xem kết quả",
  compete_close: "Đóng",
  compete_clear: "Xóa",
  compete_clear_all: "Xóa bộ lọc",
  compete_applied: "Bộ lọc đang áp dụng",
  compete_jump: "Đến vị trí của tôi",
  compete_pinned: "Hàng của bạn: hạng {rank}, {points}. Đến hàng đó.",
  compete_unranked: "Bạn chưa có điểm nào ở đây.",
  compete_no_match: "Chưa có ai có điểm với các bộ lọc này.",
  compete_count: "{n} người chơi",
  compete_count_1: "1 người chơi",
  compete_show_all: "Hiện tất cả {n}",
};

export const compete = { en, vi };
