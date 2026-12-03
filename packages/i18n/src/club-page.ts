// The club pages of the players' app's new navigation (build sheet N0, behind the app's navV2 flag): the club page,
// the Clubs tab, find-a-club and Me's stats. Its own namespace, so the app's first screen doesn't carry these words
// (they load with those screens). The navigation's own words (tabs, the top bar, the section names) are in ./app-en.ts.
// It also names a known club's sport (the club page's header), which the app's own text never does (sport-neutral).
// English is the source; Vietnamese must have every key (the type says so).
import type { Messages } from "./format.ts";

const en = {
  club_sections: "{club} sections",
  club_next_day: "Next play day {date}",
  club_no_next: "No play days coming up",
  club_where: "Where",
  club_polls_lead: "Answer when you can play, so the club can plan its courts.",
  club_no_membership: "This club doesn't run memberships in the app. Ask the club how to join.",
  clubs_find_sub: "Clubs on Luvallplay, by name or city.",
  clubs_find_field: "Club name or city",
  clubs_find_start_title: "Search for a club",
  clubs_find_start_body: "Type a club's name or a city to see clubs you can join.",
  clubs_find_none_title: "No clubs found",
  clubs_find_none_body: "No listed club matches that. Check the spelling, try a city, or ask your club for its invite link.",
  clubs_find_error: "Couldn't load clubs. Check your connection and try again.",
  clubs_find_retry: "Try again",
  clubs_find_more: "Show more clubs",
  clubs_find_members: "{n}+ members",
  clubs_find_web: "Open the club finder",
  me_stats: "Your stats",
  sport_badminton: "Badminton",
  sport_pickleball: "Pickleball",
  sport_tennis: "Tennis",
  sport_table_tennis: "Table tennis",
  sport_squash: "Squash",
  sport_volleyball: "Volleyball",
  sport_football: "Football",
  sport_futsal: "Futsal",
  sport_basketball: "Basketball",
} as const;

export type ClubPageKey = keyof typeof en;

const vi: Messages<ClubPageKey> = {
  club_sections: "Các mục của {club}",
  club_next_day: "Buổi chơi tới {date}",
  club_no_next: "Chưa có buổi chơi sắp tới",
  club_where: "Địa điểm",
  club_polls_lead: "Cho câu lạc bộ biết khi nào bạn chơi được, để câu lạc bộ sắp xếp sân.",
  club_no_membership: "Câu lạc bộ này chưa có gói thành viên trong ứng dụng. Hãy hỏi câu lạc bộ cách tham gia.",
  clubs_find_sub: "Các câu lạc bộ trên Luvallplay, theo tên hoặc thành phố.",
  clubs_find_field: "Tên câu lạc bộ hoặc thành phố",
  clubs_find_start_title: "Tìm một câu lạc bộ",
  clubs_find_start_body: "Nhập tên câu lạc bộ hoặc thành phố để xem các câu lạc bộ bạn có thể tham gia.",
  clubs_find_none_title: "Không tìm thấy câu lạc bộ",
  clubs_find_none_body: "Không có câu lạc bộ nào được liệt kê khớp với từ khóa này. Hãy kiểm tra chính tả, thử một thành phố, hoặc xin câu lạc bộ đường dẫn mời.",
  clubs_find_error: "Không tải được danh sách câu lạc bộ. Hãy kiểm tra kết nối và thử lại.",
  clubs_find_retry: "Thử lại",
  clubs_find_more: "Xem thêm câu lạc bộ",
  clubs_find_members: "Hơn {n} thành viên",
  clubs_find_web: "Mở trang tìm câu lạc bộ",
  me_stats: "Thống kê của bạn",
  sport_badminton: "Cầu lông",
  sport_pickleball: "Pickleball",
  sport_tennis: "Quần vợt",
  sport_table_tennis: "Bóng bàn",
  sport_squash: "Bóng quần",
  sport_volleyball: "Bóng chuyền",
  sport_football: "Bóng đá",
  sport_futsal: "Futsal",
  sport_basketball: "Bóng rổ",
};

export const clubPage = { en, vi };

/** A sport's name in `lang`, as a club's config names it (any case, spaces, hyphens or underscores); null for one unknown. */
export function sportName(sport: string, lang: "en" | "vi"): string | null {
  const key = `sport_${sport.trim().toLowerCase().replace(/[\s-]+/g, "_")}`;
  return key in en ? clubPage[lang][key as ClubPageKey] : null;
}
