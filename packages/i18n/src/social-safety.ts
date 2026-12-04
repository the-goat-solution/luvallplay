// Reporting a tag or a club's cover, and a moderator taking down someone else's post or comment, in the players' app
// (build sheet item C7). Its own namespace, so the app loads these words with the Social and club screens only, and
// the app's own word lists do not grow.
// English is the source; Vietnamese must have every key (the type says so), and {var} placeholders are filled by
// format() in ./format.ts. The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  tag_report: "Report this tag",
  tag_report_title: "Report being tagged here",
  cover_report: "Report cover picture",
  cover_report_title: "Report this club's cover picture",
  mod_remove: "Take down as moderator",
  mod_remove_post_title: "Take down this post",
  mod_remove_comment_title: "Take down this comment",
  mod_remove_why: "Why is it being taken down?",
  mod_remove_body: "It is hidden from everyone but its author, who is told. You can undo it in Admin, Moderation.",
  mod_remove_send: "Take down",
  mod_remove_sending: "Taking down…",
  mod_removed: "Taken down. Its author has been told.",
  mod_remove_failed: "It couldn't be taken down. Try again.",
  mod_remove_forbidden: "Only Luvallplay's moderators can take this down. Report it instead.",
  cancel: "Cancel",
  err_under_review: "A moderator is looking at this, so it can't be changed for now.",
};

const vi: Messages<keyof typeof en> = {
  tag_report: "Báo cáo thẻ này",
  tag_report_title: "Báo cáo việc bị gắn thẻ ở đây",
  cover_report: "Báo cáo ảnh bìa",
  cover_report_title: "Báo cáo ảnh bìa của câu lạc bộ này",
  mod_remove: "Gỡ với tư cách người kiểm duyệt",
  mod_remove_post_title: "Gỡ bài viết này",
  mod_remove_comment_title: "Gỡ bình luận này",
  mod_remove_why: "Vì sao nội dung này bị gỡ?",
  mod_remove_body: "Nội dung sẽ bị ẩn với mọi người trừ tác giả, và tác giả sẽ được thông báo. Bạn có thể hoàn tác trong Quản trị, Kiểm duyệt.",
  mod_remove_send: "Gỡ",
  mod_remove_sending: "Đang gỡ…",
  mod_removed: "Đã gỡ. Tác giả đã được thông báo.",
  mod_remove_failed: "Không gỡ được. Hãy thử lại.",
  mod_remove_forbidden: "Chỉ người kiểm duyệt của Luvallplay mới gỡ được nội dung này. Hãy báo cáo thay vào đó.",
  cancel: "Huỷ",
  err_under_review: "Người kiểm duyệt đang xem nội dung này, nên tạm thời không thể thay đổi.",
};

export type SocialSafetyKey = keyof typeof en;
export const socialSafety = { en, vi };

/** A message in `lang`, falling back to English. */
export function sst(lang: Lang, key: SocialSafetyKey, vars?: Vars): string {
  return format(socialSafety[lang]?.[key] ?? en[key], vars, lang);
}
