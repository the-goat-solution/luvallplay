// Replying to a comment, and changing or deleting your own words in Community (build sheet item C6): the "Reply"
// button and its box, the "edited" mark, "Edit" in place, and what a thread says when a comment is gone. Its own
// namespace, so the players' app loads these words with the Social screens only, never on the first screen, and the
// app's own word lists do not grow.
// English is the source; Vietnamese must have every key (the type says so), and {var} placeholders are filled by
// format() in ./format.ts. The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  reply: "Reply",
  reply_to: "Reply to {name}",
  replying_to: "Replying to {name}",
  replying_to_comment: "Replying to a comment",
  reply_label: "Write a reply",
  reply_send: "Reply",
  reply_sending: "Sending…",
  reply_cancel: "Cancel",
  replies_group: "Replies to {name}",
  replies_group_removed: "Replies to a removed comment",
  comment_removed: "This comment was removed.",
  edit: "Edit",
  edit_comment_label: "Edit your comment",
  edit_post_label: "Edit your post",
  edit_save: "Save",
  edit_saving: "Saving…",
  edit_cancel: "Cancel",
  edit_gone: "This can't be edited any more. It may have been removed.",
  edited: "edited",
  edited_hint: "Its author changed this after posting",
  delete_comment_replies: "Replies to it stay, under “This comment was removed.”",
};

const vi: Messages<keyof typeof en> = {
  reply: "Trả lời",
  reply_to: "Trả lời {name}",
  replying_to: "Đang trả lời {name}",
  replying_to_comment: "Đang trả lời một bình luận",
  reply_label: "Viết câu trả lời",
  reply_send: "Trả lời",
  reply_sending: "Đang gửi…",
  reply_cancel: "Huỷ",
  replies_group: "Các câu trả lời cho {name}",
  replies_group_removed: "Các câu trả lời cho một bình luận đã bị gỡ",
  comment_removed: "Bình luận này đã bị gỡ.",
  edit: "Sửa",
  edit_comment_label: "Sửa bình luận của bạn",
  edit_post_label: "Sửa bài của bạn",
  edit_save: "Lưu",
  edit_saving: "Đang lưu…",
  edit_cancel: "Huỷ",
  edit_gone: "Không sửa được nữa. Có thể nội dung đã bị gỡ.",
  edited: "đã sửa",
  edited_hint: "Tác giả đã thay đổi nội dung này sau khi đăng",
  delete_comment_replies: "Các câu trả lời vẫn còn, dưới dòng “Bình luận này đã bị gỡ.”",
};

export type SocialThreadsKey = keyof typeof en;
export const socialThreads = { en, vi };

/** A message in `lang`, falling back to English. */
export function sth(lang: Lang, key: SocialThreadsKey, vars?: Vars): string {
  return format(socialThreads[lang]?.[key] ?? en[key], vars, lang);
}
