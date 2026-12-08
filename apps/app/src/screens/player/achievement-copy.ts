// The words of an achievement's sheet and its picture. Here, not in the app's
// dictionary: they are fetched only when a badge is opened (the sheet is lazy),
// so the Player tab's own code stays as small as it was. Names and "how to earn
// it" come from the ladder's list (packages/core ranks ACHIEVEMENTS). Plain data; the hook is in useAchT.ts.
import type { AchievementKey } from "@luvallplay/core/ranks";

const en = {
  locked: "Not yet earned",
  earned_on: "Earned on {date}",
  what: "What it is",
  how: "How to earn it",
  progress: "Your progress",
  prog_social_wolf: "{have} of {need} different pairs",
  prog_loyal_partner: "{have} of {need} challenges with your most frequent partner",
  prog_hot_streak: "{have} of {need} wins in a row",
  wp_badge: "+{n} WP",
  points_once: "Bonus points, added to your total once, the day you earn it.",
  points_earned: "Bonus points, added to your total when you earned it.",
  share_title: "Share this achievement",
  back: "Back to the badge",
  caption: "Caption",
  caption_text: "Unlocked {name} 🏸",
  caption_hint: "Shown with the picture in Community.",
  share_image: "Share image…",
  download_image: "Download image",
  picture_label: "Achievement unlocked",
  picture_alt: "The card for {name}, earned by {player} on {date}.",
  d_first_blood: "Your first win in a challenge. Everyone remembers theirs.",
  d_golden_point: "A win by a single point, 30–29: the closest finish there is.",
  d_nail_biter: "A win by two points or fewer, with the winners on 22 or more. It could have gone either way.",
  d_social_wolf: "You have met ten different pairs in challenges. The more people you play, the faster you grow.",
  d_loyal_partner: "Twenty challenges side by side with the same partner.",
  d_giant_killer: "You and your partner beat a pair four or more steps above you.",
  d_crown_taker: "You took the crown from the pair who held it.",
  d_hot_streak: "Five challenge wins in a row, with no loss in between.",
  d_iron_wolf: "Ten of the club's play days in a row, and you were there for every one.",
  d_polished: "Your rank had tarnished from time away, and you earned its shine back.",
};
type Key = keyof typeof en;

const vi: Record<Key, string> = {
  locked: "Chưa đạt",
  earned_on: "Đạt ngày {date}",
  what: "Đây là gì",
  how: "Cách đạt được",
  progress: "Tiến độ của bạn",
  prog_social_wolf: "{have}/{need} cặp khác nhau",
  prog_loyal_partner: "{have}/{need} trận cùng đồng đội thường xuyên nhất",
  prog_hot_streak: "{have}/{need} trận thắng liên tiếp",
  wp_badge: "+{n} WP",
  points_once: "Điểm thưởng, cộng một lần vào tổng điểm vào ngày bạn đạt được.",
  points_earned: "Điểm thưởng, đã cộng vào tổng điểm khi bạn đạt được.",
  share_title: "Chia sẻ thành tích này",
  back: "Quay lại huy hiệu",
  caption: "Chú thích",
  caption_text: "Đã mở khóa {name} 🏸",
  caption_hint: "Hiển thị cùng ảnh trong Cộng đồng.",
  share_image: "Chia sẻ ảnh…",
  download_image: "Tải ảnh xuống",
  picture_label: "Đã mở khóa thành tích",
  picture_alt: "Thẻ thành tích {name}, {player} đạt ngày {date}.",
  d_first_blood: "Chiến thắng đầu tiên của bạn trong một trận thách đấu. Ai cũng nhớ trận đầu của mình.",
  d_golden_point: "Thắng chỉ hơn một điểm, 30–29: kết quả sát nút nhất có thể.",
  d_nail_biter: "Thắng cách biệt không quá hai điểm, khi đội thắng đạt từ 22 điểm trở lên. Trận đấu có thể nghiêng về bên nào cũng được.",
  d_social_wolf: "Bạn đã gặp mười cặp khác nhau trong các trận thách đấu. Càng chơi với nhiều người, bạn càng tiến nhanh.",
  d_loyal_partner: "Hai mươi trận thách đấu sát cánh cùng một đồng đội.",
  d_giant_killer: "Bạn và đồng đội đã thắng một cặp cao hơn bạn bốn bậc trở lên.",
  d_crown_taker: "Bạn đã giành vương miện từ cặp đang giữ nó.",
  d_hot_streak: "Năm trận thách đấu thắng liên tiếp, không thua trận nào xen giữa.",
  d_iron_wolf: "Mười buổi chơi liên tiếp của câu lạc bộ, và buổi nào bạn cũng có mặt.",
  d_polished: "Hạng của bạn đã xỉn màu vì vắng mặt lâu, và bạn đã lấy lại độ sáng bóng.",
};

export const ACH_COPY = { en, vi };
export type AchKey = Key;

/** The description's key for an achievement ("first-blood" → "d_first_blood"). */
export const describeKey = (k: AchievementKey) => `d_${k.replace(/-/g, "_")}` as Key;
export const progressKey = (k: AchievementKey) => `prog_${k.replace(/-/g, "_")}` as Key;
