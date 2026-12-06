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
  // Ranked by skill rating (item 2.2's board, in the same Filters sheet): the choice, its sport, and its own row.
  compete_ranked_by: "Ranked by",
  compete_by_points: "Points",
  compete_by_rating: "Skill rating",
  compete_sport: "Sport",
  compete_pinned_rating: "Your row: rank {rank}, rating {rating}. Jump to it.",
  compete_pinned_settling: "Your row: still settling, rating {rating}. Jump to it.",
  compete_unrated: "You have no rating here yet.",
  compete_not_shown: "Your rating is {rating}, but you are not shown on this board.",
  compete_no_match_rating: "No one has a rating for these filters yet.",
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
  compete_ranked_by: "Xếp hạng theo",
  compete_by_points: "Điểm",
  compete_by_rating: "Điểm trình độ",
  compete_sport: "Môn",
  compete_pinned_rating: "Hàng của bạn: hạng {rank}, điểm trình độ {rating}. Đến hàng đó.",
  compete_pinned_settling: "Hàng của bạn: còn đang ổn định, điểm trình độ {rating}. Đến hàng đó.",
  compete_unrated: "Bạn chưa có điểm trình độ ở đây.",
  compete_not_shown: "Điểm trình độ của bạn là {rating}, nhưng bạn không hiện trên bảng này.",
  compete_no_match_rating: "Chưa có ai có điểm trình độ với các bộ lọc này.",
};

export const compete = { en, vi };
