// How a person plays (build sheet item 1.1: profile onboarding): the short step after Welcome, and the card on My
// profile with its edit form. Its own namespace, so the players' app loads these words with that step and that card
// only, never on the first screen. Sport-neutral (badminton first).
// English is the source; Vietnamese must have every key (the type says so),
// and {var} placeholders are filled by format() in ./format.ts.
// The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  title: "How you play",
  lead: "Four quick taps, about 30 seconds. Only you can see this, and you can change it any time.",
  lead_edit: "Only you can see this. Tap a choice again to clear it.",
  // The sport the answers are for (the club's first sport we know).
  sport_badminton: "Badminton",
  sport_pickleball: "Pickleball",
  sport_table_tennis: "Table tennis",
  sport_squash: "Squash",
  sport_volleyball: "Volleyball",
  sport_tennis: "Tennis",
  sport_futsal: "Futsal",
  sport_football: "Football",
  sport_basketball: "Basketball",
  for_sport: "For {sport}",
  // The four questions and their choices.
  level_legend: "Your level",
  level_beginner: "Beginner",
  level_improver: "Improver",
  level_intermediate: "Intermediate",
  level_advanced: "Advanced",
  level_competitive: "Competitive",
  level_beginner_hint: "New to the game, or still learning the basics.",
  level_improver_hint: "You can rally and are working on being consistent.",
  level_intermediate_hint: "Solid shots and a good feel for the game.",
  level_advanced_hint: "Strong, steady play with a plan.",
  level_competitive_hint: "You play in tournaments or league matches.",
  side_legend: "Preferred side",
  side_left: "Left",
  side_right: "Right",
  side_either: "Either",
  style_legend: "Playing style",
  style_attacking: "Attacking",
  style_defensive: "Defensive",
  style_all_round: "All-round",
  style_net_player: "Net player",
  discipline_legend: "What you play",
  discipline_singles: "Singles",
  discipline_doubles: "Doubles",
  discipline_mixed: "Mixed",
  // Buttons and states.
  save: "Save",
  saving: "Saving…",
  skip: "Skip for now",
  cancel: "Cancel",
  edit: "Edit",
  edit_label: "Edit how you play",
  add: "Add how you play",
  add_lead: "Tell us your level, side and style. It takes about 30 seconds.",
  not_set: "Not set",
  loading: "Loading…",
  saved: "Saved.",
  err_failed: "Couldn't save that. Check your connection and try again.",
  err_load: "Couldn't load how you play.",
  retry: "Try again",
};

type Keys = keyof typeof en;

const vi: Messages<Keys> = {
  title: "Cách bạn chơi",
  lead: "Bốn lựa chọn nhanh, khoảng 30 giây. Chỉ mình bạn thấy thông tin này và bạn có thể đổi bất cứ lúc nào.",
  lead_edit: "Chỉ mình bạn thấy thông tin này. Chạm lại vào một lựa chọn để bỏ chọn.",
  sport_badminton: "Cầu lông",
  sport_pickleball: "Pickleball",
  sport_table_tennis: "Bóng bàn",
  sport_squash: "Squash",
  sport_volleyball: "Bóng chuyền",
  sport_tennis: "Quần vợt",
  sport_futsal: "Futsal",
  sport_football: "Bóng đá",
  sport_basketball: "Bóng rổ",
  for_sport: "Môn {sport}",
  level_legend: "Trình độ của bạn",
  level_beginner: "Mới chơi",
  level_improver: "Đang tiến bộ",
  level_intermediate: "Trung bình",
  level_advanced: "Khá giỏi",
  level_competitive: "Thi đấu",
  level_beginner_hint: "Mới làm quen, hoặc đang học những điều cơ bản.",
  level_improver_hint: "Bạn đã đánh qua lại được và đang luyện cho ổn định hơn.",
  level_intermediate_hint: "Cú đánh chắc và cảm giác bóng tốt.",
  level_advanced_hint: "Chơi mạnh, đều và có chiến thuật.",
  level_competitive_hint: "Bạn thi đấu giải hoặc các trận liên đoàn.",
  side_legend: "Bên ưa thích",
  side_left: "Trái",
  side_right: "Phải",
  side_either: "Bên nào cũng được",
  style_legend: "Lối chơi",
  style_attacking: "Tấn công",
  style_defensive: "Phòng thủ",
  style_all_round: "Toàn diện",
  style_net_player: "Chơi lưới",
  discipline_legend: "Bạn chơi nội dung nào",
  discipline_singles: "Đơn",
  discipline_doubles: "Đôi",
  discipline_mixed: "Đôi nam nữ",
  save: "Lưu",
  saving: "Đang lưu…",
  skip: "Để sau",
  cancel: "Hủy",
  edit: "Sửa",
  edit_label: "Sửa cách bạn chơi",
  add: "Thêm cách bạn chơi",
  add_lead: "Cho chúng tôi biết trình độ, bên đánh và lối chơi của bạn. Mất khoảng 30 giây.",
  not_set: "Chưa chọn",
  loading: "Đang tải…",
  saved: "Đã lưu.",
  err_failed: "Chưa lưu được. Hãy kiểm tra kết nối rồi thử lại.",
  err_load: "Chưa tải được cách bạn chơi.",
  retry: "Thử lại",
};

export type PlayerProfileKey = Keys;
export const playerProfile = { en, vi };

/** A message in `lang`, falling back to English. */
export function pp(lang: Lang, key: PlayerProfileKey, vars?: Vars): string {
  return format(playerProfile[lang]?.[key] ?? en[key], vars, lang);
}
