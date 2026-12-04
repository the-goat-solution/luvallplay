// The weekly recap post on a club's Community page (build sheet item 2.5): the
// week's results, the top movers, the biggest climb and the link to the open
// poll. Its own namespace, so the players' app loads these words with the club
// page's recap card only, never on the first screen. English is the source;
// Vietnamese must have every key (the type says so), and {var} placeholders are
// filled by format() in ./format.ts. Sport-neutral: "games", never a sport's word.
// The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  title: "Week in review",
  period: "{from} to {to}",
  card_label: "The club's weekly recap",
  matches_one: "1 game was played and counted this week.",
  matches: "{n} games were played and counted this week.",
  you: "you",
  movers_title: "Biggest rating gains",
  mover_line: "{name}: {before} to {after} (+{change})",
  climb_title: "Biggest climb on the board",
  climb_line: "{name} moved up {places} places, from {from} to {to}.",
  climb_line_one: "{name} moved up 1 place, from {from} to {to}.",
  notable_title: "Upsets of the week",
  notable_line: "{winners} beat {losers}",
  notable_chance: "{chance}% chance beforehand",
  poll_title: "Next week",
  poll_link: "Say when you can play: {title}",
  more_hint: "Ratings move as games are validated. Players with too few games are not listed.",
};

const vi: Messages<keyof typeof en> = {
  title: "Nhìn lại tuần qua",
  period: "{from} đến {to}",
  card_label: "Bản tổng kết hằng tuần của câu lạc bộ",
  matches_one: "Tuần này có 1 trận được ghi nhận.",
  matches: "Tuần này có {n} trận được ghi nhận.",
  you: "bạn",
  movers_title: "Tăng điểm nhiều nhất",
  mover_line: "{name}: {before} lên {after} (+{change})",
  climb_title: "Leo hạng nhiều nhất trên bảng xếp hạng",
  climb_line: "{name} tăng {places} bậc, từ hạng {from} lên hạng {to}.",
  climb_line_one: "{name} tăng 1 bậc, từ hạng {from} lên hạng {to}.",
  notable_title: "Kết quả bất ngờ trong tuần",
  notable_line: "{winners} thắng {losers}",
  notable_chance: "Khả năng thắng trước trận: {chance}%",
  poll_title: "Tuần tới",
  poll_link: "Cho biết bạn chơi được lúc nào: {title}",
  more_hint: "Điểm thay đổi khi các trận được xác nhận. Người chơi chưa đủ trận không được liệt kê.",
};

export type RecapKey = keyof typeof en;
export const recap = { en, vi };

/** A message in `lang`, falling back to English. */
export function rt(lang: Lang, key: RecapKey, vars?: Vars): string {
  return format(recap[lang]?.[key] ?? en[key], vars, lang);
}
