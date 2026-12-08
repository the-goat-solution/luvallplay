// Tagging people in Community posts and comments (build sheet item C4): the "@"
// box, a tag drawn in a post, and the tagged person's "Remove my tag". Its own
// namespace, so the players' app loads these words with the Social screens
// only, never on the first screen, and the app's own word lists do not grow.
// English is the source; Vietnamese must have every key (the type says so),
// and {var} placeholders are filled by format() in ./format.ts.
// The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  someone: "someone",
  picker_label: "People you can tag",
  picker_hint: "Type @ and a name to tag someone from your Social clubs. Up to 10 people.",
  picker_none: "No one to tag with that name.",
  picker_searching: "Searching…",
  picker_found_one: "1 person found. Use the arrow keys to choose.",
  picker_found: "{n} people found. Use the arrow keys to choose.",
  picker_tagged: "{name} tagged.",
  picker_start: "Type a name to tag someone",
  picker_start_said: "Type a name to tag someone from your Social clubs.",
  picker_limit: "You can tag up to 10 people.",
  picker_untagged: "Tag removed.",
  tag_you: "You",
  tag_remove: "Remove my tag",
  tag_removed: "Your tag was removed.",
  tag_remove_failed: "Could not remove your tag. Check your connection and try again.",
  err_tag_invalid: "You can only tag people from your Social clubs who can see this. Remove the tag and try again.",
  err_too_many_tags: "You can tag up to 10 people in one post or comment.",
};

const vi: Messages<keyof typeof en> = {
  someone: "một người",
  picker_label: "Những người bạn có thể gắn thẻ",
  picker_hint: "Gõ @ và một cái tên để gắn thẻ người trong các câu lạc bộ Social của bạn. Tối đa 10 người.",
  picker_none: "Không có ai để gắn thẻ với tên này.",
  picker_searching: "Đang tìm…",
  picker_found_one: "Tìm thấy 1 người. Dùng phím mũi tên để chọn.",
  picker_found: "Tìm thấy {n} người. Dùng phím mũi tên để chọn.",
  picker_tagged: "Đã gắn thẻ {name}.",
  picker_start: "Gõ một cái tên để gắn thẻ",
  picker_start_said: "Gõ một cái tên để gắn thẻ người trong các câu lạc bộ Social của bạn.",
  picker_limit: "Bạn gắn thẻ được tối đa 10 người.",
  picker_untagged: "Đã bỏ thẻ.",
  tag_you: "Bạn",
  tag_remove: "Gỡ thẻ của tôi",
  tag_removed: "Đã gỡ thẻ của bạn.",
  tag_remove_failed: "Chưa gỡ được thẻ. Hãy kiểm tra kết nối rồi thử lại.",
  err_tag_invalid: "Bạn chỉ gắn thẻ được những người trong các câu lạc bộ Social của bạn và xem được bài này. Hãy bỏ thẻ rồi thử lại.",
  err_too_many_tags: "Bạn gắn thẻ tối đa 10 người trong một bài hoặc bình luận.",
};

export type SocialTagsKey = keyof typeof en;
export const socialTags = { en, vi };

/** A message in `lang`, falling back to English. */
export function st(lang: Lang, key: SocialTagsKey, vars?: Vars): string {
  return format(socialTags[lang]?.[key] ?? en[key], vars, lang);
}
