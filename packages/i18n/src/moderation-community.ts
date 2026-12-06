// The review queues' words for Community's newer targets (build sheet item C7): a tag and a club's cover. Its own
// namespace, next to moderation.ts (the queues' own words), so that file's lists stay as they were.
// English is the source; Vietnamese must have every key (the type says so), and {var} placeholders are filled by
// format() in ./format.ts. The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  type_tag: "Tag",
  type_club_cover: "Club cover",
  /** Under a tag's words: hiding or removing takes the tag off; the words stay. */
  tag_hint: "Hide takes the tag off. The words stay: report the post or comment to take those down.",
  /** Under a cover: always Luvallplay's to decide. */
  cover_hint: "Set by the club's admins. Hide takes it off the club's page and deletes the picture.",
  /** A post's later photos (the carousel, C8), each a link: "Photo 2", "Photo 3"… (the first is the queue's own "Photo"). */
  photo_n: "Photo {n}",
};

const vi: Messages<keyof typeof en> = {
  type_tag: "Gắn thẻ",
  type_club_cover: "Ảnh bìa câu lạc bộ",
  tag_hint: "Ẩn sẽ gỡ thẻ. Nội dung vẫn còn: hãy báo cáo bài viết hoặc bình luận để gỡ nội dung.",
  cover_hint: "Do quản trị viên câu lạc bộ đặt. Ẩn sẽ gỡ ảnh khỏi trang câu lạc bộ và xoá ảnh.",
  photo_n: "Ảnh {n}",
};

export type ModerationCommunityKey = keyof typeof en;
export const moderationCommunity = { en, vi };

/** A message in `lang`, falling back to English. */
export function mct(lang: Lang, key: ModerationCommunityKey, vars?: Vars): string {
  return format(moderationCommunity[lang]?.[key] ?? en[key], vars, lang);
}
