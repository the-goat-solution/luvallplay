# Vietnamese review: Social and the new Home

Written 30 Nov 2026 for a Vietnamese-speaking reviewer. It lists every user-facing string that is new or changed for **Social** (the club feed, its rules, reporting and blocking, and the moderators' pages) and for the redesigned **Home** ("Your club" / "Across Luvallplay").

The strings come from branch `claude/social-build`, which is not merged yet. They were found by comparing the language files (`packages/i18n`) on that branch with `main`. No existing string was changed: every row is new. The Vietnamese is a first draft and has not been checked by a native speaker.

## How to review

1. Read each row. The **English** is the source. The **Vietnamese** is what the app shows.
2. In the last column, write **OK** if the Vietnamese is right and natural.
3. If not, write your suggested Vietnamese there, and a few words on why if it helps.
4. Keep anything in curly brackets exactly as it is, for example `{name}`, `{n}`, `{club}`, `{date}`. The app fills these in. You may move them within the sentence.
5. Keep the tone of the English: plain, short and friendly. Use "bạn" for the player.
6. Watch for the same idea said two ways. For example, "Club feed" is "Bảng tin câu lạc bộ" everywhere; "moderator" is "người kiểm duyệt" in the app and "đội kiểm duyệt" for Luvallplay's team. Tell us if one word would be better everywhere.
7. Parts 3 and 4 are for club admins and Luvallplay staff, not players. They can be a little more formal.
8. "Where it appears" names the screen. "not used in code yet" means the string is ready for a later screen.

Send the file back, or reply in the pull request with row numbers. The rules in part 2 (keys `rules_*` and `rule_*`) matter most: they are terms players agree to.

Files: `packages/i18n/src/app-en.ts` and `app-vi.ts` (part 1), `social.ts` (part 2), `moderation.ts` (part 3), `admin.ts` (part 4).

## 1. Home and navigation (16 strings)

| # | Key | English | Vietnamese | Where it appears | OK / suggestion |
|---|---|---|---|---|---|
| 1 | `nav_community` | Club feed | Bảng tin câu lạc bộ | App navigation (screen name for /community) | |
| 2 | `home_your_club` | Your club | Câu lạc bộ của bạn | Home: area headings | |
| 3 | `home_your_clubs` | Your clubs | Các câu lạc bộ của bạn | Home: area headings | |
| 4 | `home_across` | Across Luvallplay | Khắp Luvallplay | Home: area headings | |
| 5 | `home_cal_show_all` | Show all ({n}) | Xem tất cả ({n}) | Home: play calendar | |
| 6 | `home_cal_show_less` | Show less | Thu gọn | Home: play calendar | |
| 7 | `home_see_all` | See all | Xem tất cả | Home: club shop strip | |
| 8 | `home_join_line` | Membership from {price} / 4 weeks | Thành viên từ {price} / 4 tuần | Home: membership card | |
| 9 | `home_join` | Join | Tham gia | Home: membership card | |
| 10 | `home_join_more` | {n} more to join | Còn {n} câu lạc bộ khác để tham gia | Home | |
| 11 | `home_inbox_write` | Write to the club | Nhắn cho câu lạc bộ | Home: inbox card | |
| 12 | `home_shop_orders_one` | Your order: {item} | Đơn của bạn: {item} | Home: club shop strip | |
| 13 | `home_shop_orders_many` | {n} open orders | {n} đơn đang mở | Home: club shop strip | |
| 14 | `home_shop_strip_label` | Club shop products | Sản phẩm của cửa hàng CLB | Home: club shop strip | |
| 15 | `home_listings_label` | Listings from players | Đồ người chơi rao bán | not used in code yet | |
| 16 | `welcome_title_anon` | Welcome! | Chào mừng bạn! | Home: welcome card | |

## 2. Club feed: the players' app (186 strings)

| # | Key | English | Vietnamese | Where it appears | OK / suggestion |
|---|---|---|---|---|---|
| 17 | `title` | Club feed | Bảng tin câu lạc bộ | Club feed screen (/community); Club feed: player profile (/community/people/...) | |
| 18 | `loading` | Loading… | Đang tải… | Club feed screen (/community); Home: Club feed card; Club feed: comments; Club feed: gate (loading / suspended / missing) | |
| 19 | `refresh` | Refresh | Làm mới | Club feed screen (/community) | |
| 20 | `refreshing` | Checking for new posts… | Đang tìm bài mới… | Club feed screen (/community) | |
| 21 | `pull_hint` | Release to refresh | Thả ra để làm mới | Club feed screen (/community) | |
| 22 | `older` | Show older posts | Xem bài cũ hơn | Club feed screen (/community) | |
| 23 | `older_loading` | Loading older posts… | Đang tải bài cũ hơn… | Club feed screen (/community) | |
| 24 | `end` | That's everything. | Hết rồi. | Club feed screen (/community) | |
| 25 | `my_profile` | My profile | Trang của tôi | Club feed screen (/community) | |
| 26 | `rules_link` | Community rules | Quy tắc cộng đồng | Club feed screen (/community) | |
| 27 | `feed_empty` | No games shared in your club yet | Câu lạc bộ của bạn chưa chia sẻ trận nào | Club feed screen (/community) | |
| 28 | `feed_empty_hint` | Confirmed Arena games and rank-ups show up here. Posts from people you follow do too. | Các trận Arena đã xác nhận và lần lên hạng sẽ hiện ở đây. Bài của những người bạn theo dõi cũng vậy. | Club feed screen (/community) | |
| 29 | `feed_empty_button` | Write the first post | Viết bài đầu tiên | Club feed screen (/community) | |
| 30 | `preview_title` | Club feed | Bảng tin câu lạc bộ | Home: Club feed card | |
| 31 | `preview_open` | Open feed | Mở bảng tin | Home: Club feed card | |
| 32 | `preview_none` | No games shared in your club yet | Câu lạc bộ của bạn chưa chia sẻ trận nào | Home: Club feed card | |
| 33 | `preview_none_hint` | Confirmed Arena games show up here. | Các trận Arena đã xác nhận sẽ hiện ở đây. | Home: Club feed card | |
| 34 | `preview_write` | Write the first post | Viết bài đầu tiên | Home: Club feed card | |
| 35 | `preview_join_body` | Share your Arena games and rank-ups with your club, and see theirs. | Chia sẻ trận Arena và lần lên hạng của bạn với câu lạc bộ, và xem của mọi người. | Home: Club feed card | |
| 36 | `preview_join` | Join | Tham gia | Home: Club feed card | |
| 37 | `pair` | {a} and {b} | {a} và {b} | Club feed: post headline and time (post card) | |
| 38 | `with_partner` | {name} and partner | {name} và đồng đội | Club feed: post headline and time (post card) | |
| 39 | `match_beat` | {who} beat {them} | {who} thắng {them} | Club feed: post headline and time (post card) | |
| 40 | `match_lost_to` | {who} lost to {them} | {who} thua {them} | Club feed: post headline and time (post card) | |
| 41 | `match_won` | {who} won a match | {who} thắng một trận | Club feed: post headline and time (post card) | |
| 42 | `match_played` | {who} played a match | {who} đã chơi một trận | Club feed: post headline and time (post card) | |
| 43 | `match_no_score` | Result entered by the club | Kết quả do câu lạc bộ nhập | Club feed: post card | |
| 44 | `rank_up` | {who} reached {rank} | {who} lên hạng {rank} | Club feed: post card; Club feed: post headline and time (post card) | |
| 45 | `in_club` | in {club} | ở {club} | not used in code yet | |
| 46 | `time_now` | just now | vừa xong | Club feed: post headline and time (post card) | |
| 47 | `time_min` | {n} min | {n} phút | Club feed: post headline and time (post card) | |
| 48 | `time_h` | {n} h | {n} giờ | Club feed: post headline and time (post card) | |
| 49 | `time_yesterday` | yesterday | hôm qua | Club feed: post headline and time (post card) | |
| 50 | `kudos_give` | Give kudos | Khen | Club feed: post card | |
| 51 | `kudos_count_one` | 1 kudos | 1 lượt khen | Club feed: post card | |
| 52 | `kudos_count` | {n} kudos | {n} lượt khen | Club feed: post card | |
| 53 | `kudos_failed` | Your kudos didn't go through. Try again. | Lượt khen chưa được gửi. Hãy thử lại. | Club feed: post card | |
| 54 | `comments_one` | 1 comment | 1 bình luận | Club feed: post card | |
| 55 | `comments_n` | {n} comments | {n} bình luận | Club feed: post card | |
| 56 | `comments_none_btn` | Comment | Bình luận | Club feed: post card | |
| 57 | `state_held` | Only you can see this until a moderator checks it. | Chỉ bạn thấy bài này cho đến khi người kiểm duyệt xem xét. | Club feed: post card; Club feed: comments | |
| 58 | `state_hidden` | A moderator hid this. Only you can see it. | Người kiểm duyệt đã ẩn bài này. Chỉ bạn thấy được. | Club feed: post card; Club feed: comments | |
| 59 | `deleted` | Deleted. | Đã xoá. | Club feed: block / delete dialogs | |
| 60 | `more` | More actions | Thêm thao tác | Club feed: post card; Club feed: comments; Club feed: player profile (/community/people/...) | |
| 61 | `report` | Report | Báo cáo | Club feed: post card; Club feed: comments; Club feed: player profile (/community/people/...) | |
| 62 | `block` | Block {name} | Chặn {name} | Club feed: post card; Club feed: comments; Club feed: player profile (/community/people/...) | |
| 63 | `delete` | Delete | Xoá | Club feed: post card; Club feed: comments; Club feed: block / delete dialogs | |
| 64 | `delete_post_q` | Delete this post? It can't be undone. | Xoá bài này? Không thể hoàn tác. | Club feed: block / delete dialogs | |
| 65 | `delete_comment_q` | Delete this comment? It can't be undone. | Xoá bình luận này? Không thể hoàn tác. | Club feed: block / delete dialogs | |
| 66 | `block_title` | Block {name}? | Chặn {name}? | Club feed: block / delete dialogs | |
| 67 | `block_body` | You won't see each other's posts, comments or profile, and any follow between you ends. They aren't told. You can unblock them in Settings. | Hai bạn sẽ không thấy bài viết, bình luận hay trang của nhau, và việc theo dõi giữa hai người sẽ kết thúc. Họ không được báo. Bạn có thể bỏ chặn trong Cài đặt. | Club feed: block / delete dialogs | |
| 68 | `block_confirm` | Block | Chặn | Club feed: block / delete dialogs | |
| 69 | `blocked_done` | {name} is blocked. | Đã chặn {name}. | Club feed: block / delete dialogs | |
| 70 | `cancel` | Cancel | Huỷ | Report sheet; Club feed: edit profile; Club feed: block / delete dialogs; Arena: match dialogs | |
| 71 | `close` | Close | Đóng | Report sheet; Join the club feed screen (/community/join) | |
| 72 | `report_post` | Report this post | Báo cáo bài này | Club feed: post card | |
| 73 | `report_comment` | Report this comment | Báo cáo bình luận này | Club feed: comments | |
| 74 | `report_profile` | Report {name} | Báo cáo {name} | Club feed: player profile (/community/people/...) | |
| 75 | `report_why` | What's wrong with it? | Có vấn đề gì? | Report sheet | |
| 76 | `reason_spam` | Spam or advertising | Spam hoặc quảng cáo | Report sheet | |
| 77 | `reason_harassment` | Bullying or harassment | Bắt nạt hoặc quấy rối | Report sheet | |
| 78 | `reason_hate` | Hate speech | Ngôn từ thù ghét | Report sheet | |
| 79 | `reason_sexual` | Sexual content | Nội dung tình dục | Report sheet | |
| 80 | `reason_violence` | Violence or threats | Bạo lực hoặc đe doạ | Report sheet | |
| 81 | `reason_self_harm` | Self-harm or suicide | Tự làm hại bản thân hoặc tự tử | Report sheet | |
| 82 | `reason_child_safety` | A child's safety | An toàn của trẻ em | Report sheet | |
| 83 | `reason_scam` | Scam or fraud | Lừa đảo | Report sheet | |
| 84 | `reason_prohibited_item` | Selling something that isn't allowed | Bán món đồ không được phép | Report sheet | |
| 85 | `reason_other` | Something else | Lý do khác | Report sheet | |
| 86 | `report_details` | Anything the moderator should know? (optional) | Người kiểm duyệt cần biết thêm gì không? (không bắt buộc) | Report sheet | |
| 87 | `report_details_hint` | Only moderators read this. | Chỉ người kiểm duyệt đọc được. | Report sheet | |
| 88 | `report_send` | Send report | Gửi báo cáo | Report sheet | |
| 89 | `report_sending` | Sending… | Đang gửi… | Report sheet | |
| 90 | `report_back` | Back | Quay lại | Report sheet | |
| 91 | `report_sent` | Thanks. A moderator will look at it within 24 hours. | Cảm ơn bạn. Người kiểm duyệt sẽ xem trong vòng 24 giờ. | Report sheet | |
| 92 | `report_sent_serious` | Thanks. Luvallplay's moderators will look at it within 12 hours. | Cảm ơn bạn. Đội kiểm duyệt của Luvallplay sẽ xem trong vòng 12 giờ. | Report sheet | |
| 93 | `report_sent_danger` | If someone is in danger now, call your local emergency number. | Nếu có người đang gặp nguy hiểm, hãy gọi số khẩn cấp tại nơi bạn ở. | Report sheet | |
| 94 | `report_block_too` | Block {name} too | Chặn luôn {name} | Report sheet | |
| 95 | `report_failed` | The report didn't go through. Try again. | Chưa gửi được báo cáo. Hãy thử lại. | Report sheet | |
| 96 | `compose_label` | Share something with your club | Chia sẻ với câu lạc bộ | Club feed: composer | |
| 97 | `compose_placeholder` | How did tonight's games go? | Tối nay bạn đánh thế nào? | Club feed: composer | |
| 98 | `compose_club` | Post in | Đăng ở | Club feed: composer | |
| 99 | `compose_left` | {n} left | Còn {n} ký tự | Club feed: comments; Club feed: composer | |
| 100 | `compose_over` | {n} too many | Thừa {n} ký tự | Club feed: comments; Club feed: edit profile; Club feed: composer | |
| 101 | `compose_post` | Post | Đăng | Club feed: composer | |
| 102 | `compose_posting` | Posting… | Đang đăng… | Club feed: composer | |
| 103 | `compose_done` | Posted. | Đã đăng. | Club feed: composer | |
| 104 | `compose_see` | See your post | Xem bài của bạn | Club feed: composer | |
| 105 | `compose_held` | Posted. Only you can see it until a moderator checks it. | Đã đăng. Chỉ bạn thấy cho đến khi người kiểm duyệt xem xét. | Club feed: composer | |
| 106 | `comments_title` | Comments | Bình luận | Club feed: comments | |
| 107 | `comments_none` | No comments yet. Be the first to say well played. | Chưa có bình luận. Hãy là người đầu tiên khen một câu. | Club feed: comments | |
| 108 | `comment_label` | Add a comment | Viết bình luận | Club feed: comments | |
| 109 | `comment_send` | Send | Gửi | Club feed: comments | |
| 110 | `comment_sending` | Sending… | Đang gửi… | Club feed: comments | |
| 111 | `followers_one` | 1 follower | 1 người theo dõi | Club feed: player profile (/community/people/...) | |
| 112 | `followers` | {n} followers | {n} người theo dõi | Club feed: player profile (/community/people/...) | |
| 113 | `following` | {n} following | Đang theo dõi {n} | Club feed: player profile (/community/people/...) | |
| 114 | `follow` | Follow | Theo dõi | Club feed: player profile (/community/people/...) | |
| 115 | `following_btn` | Following | Đang theo dõi | Club feed: player profile (/community/people/...) | |
| 116 | `joined_on` | Joined {date} | Tham gia {date} | Club feed: player profile (/community/people/...) | |
| 117 | `posts_title` | Posts | Bài viết | Club feed: player profile (/community/people/...) | |
| 118 | `posts_none_mine` | You haven't posted yet. | Bạn chưa đăng bài nào. | Club feed: player profile (/community/people/...) | |
| 119 | `posts_none` | No posts yet. | Chưa có bài viết. | Club feed: player profile (/community/people/...) | |
| 120 | `posts_none_mine_btn` | Write your first post | Viết bài đầu tiên | Club feed: player profile (/community/people/...) | |
| 121 | `back_to_feed` | Back to the feed | Về bảng tin | Club feed: block / delete dialogs; Community rules screen (/community/rules); Club feed: player profile (/community/people/...); Club feed: gate (loading / suspended / missing); Club feed: single post (/community/posts/...) | |
| 122 | `profile_missing` | This profile isn't available. | Trang này không còn xem được. | Club feed: player profile (/community/people/...) | |
| 123 | `visibility_club` | Club members | Thành viên câu lạc bộ | Club feed: edit profile; Join the club feed screen (/community/join); Club feed: player profile (/community/people/...) | |
| 124 | `visibility_club_hint` | People in your clubs. | Những người trong các câu lạc bộ của bạn. | Club feed: edit profile; Join the club feed screen (/community/join) | |
| 125 | `visibility_everyone` | Everyone in Luvallplay | Mọi người trên Luvallplay | Club feed: edit profile; Join the club feed screen (/community/join); Club feed: player profile (/community/people/...) | |
| 126 | `visibility_everyone_hint` | Your clubs, and players from other clubs who follow you. | Các câu lạc bộ của bạn, và người chơi ở câu lạc bộ khác có theo dõi bạn. | Club feed: edit profile; Join the club feed screen (/community/join) | |
| 127 | `sees_my_posts` | Who sees your posts: {who} | Ai thấy bài của bạn: {who} | Club feed: player profile (/community/people/...) | |
| 128 | `edit_profile` | Edit profile | Sửa trang cá nhân | Club feed: player profile (/community/people/...) | |
| 129 | `edit_title` | Edit your profile | Sửa trang cá nhân của bạn | Club feed: edit profile | |
| 130 | `edit_bio` | About you (optional) | Giới thiệu (không bắt buộc) | Club feed: edit profile | |
| 131 | `edit_bio_hint` | Up to {n} characters. Other players see it on your profile. | Tối đa {n} ký tự. Người chơi khác thấy nó trên trang của bạn. | Club feed: edit profile | |
| 132 | `edit_save` | Save | Lưu | Club feed: edit profile | |
| 133 | `edit_saving` | Saving… | Đang lưu… | Club feed: edit profile | |
| 134 | `edit_saved` | Saved. | Đã lưu. | Club feed: player profile (/community/people/...) | |
| 135 | `blocked_page` | You blocked {name}. | Bạn đã chặn {name}. | Club feed: block / delete dialogs | |
| 136 | `post_title` | Post | Bài viết | Club feed: single post (/community/posts/...) | |
| 137 | `post_missing` | This post isn't available. | Bài viết này không còn xem được. | Club feed: single post (/community/posts/...) | |
| 138 | `join_title` | Join the club feed | Tham gia bảng tin câu lạc bộ | Community rules screen (/community/rules); Join the club feed screen (/community/join) | |
| 139 | `join_intro` | Share your Arena games and rank-ups with your club, and see theirs. Adults only. | Chia sẻ trận Arena và lần lên hạng của bạn với câu lạc bộ, và xem của mọi người. Chỉ dành cho người từ 18 tuổi. | Join the club feed screen (/community/join) | |
| 140 | `join_again_intro` | The community rules have changed since you joined. Read them and agree to keep using the club feed. | Quy tắc cộng đồng đã thay đổi kể từ khi bạn tham gia. Hãy đọc và đồng ý để tiếp tục dùng bảng tin. | Join the club feed screen (/community/join) | |
| 141 | `join_name` | Display name | Tên hiển thị | Club feed: edit profile; Join the club feed screen (/community/join) | |
| 142 | `join_name_hint` | What other players see. Up to {n} characters. | Tên người chơi khác nhìn thấy. Tối đa {n} ký tự. | Club feed: edit profile; Join the club feed screen (/community/join) | |
| 143 | `join_who` | Who can see my posts | Ai được xem bài của tôi | Club feed: edit profile; Join the club feed screen (/community/join) | |
| 146 | `join_read_rules` | Read the community rules | Đọc quy tắc cộng đồng | Join the club feed screen (/community/join) | |
| 148 | `join_again_button` | Agree and continue | Đồng ý và tiếp tục | Join the club feed screen (/community/join) | |
| 149 | `joining` | Joining… | Đang tham gia… | Join the club feed screen (/community/join) | |
| 150 | `suspended_title` | Your club feed is paused | Bảng tin của bạn đang tạm dừng | Club feed: gate (loading / suspended / missing) | |
| 151 | `suspended_body` | A moderator paused your access to the club feed after a report. While it's paused, its pages are closed to you. If you think this is a mistake, email {email}. | Người kiểm duyệt đã tạm dừng quyền dùng bảng tin của bạn sau một báo cáo. Trong thời gian này, bạn không mở được các trang của bảng tin. Nếu bạn nghĩ đây là nhầm lẫn, hãy gửi email tới {email}. | Club feed: gate (loading / suspended / missing) | |
| 152 | `suspended_body_plain` | A moderator paused your access to the club feed after a report. While it's paused, its pages are closed to you. If you think this is a mistake, write to Luvallplay's safety team. | Người kiểm duyệt đã tạm dừng quyền dùng bảng tin của bạn sau một báo cáo. Trong thời gian này, bạn không mở được các trang của bảng tin. Nếu bạn nghĩ đây là nhầm lẫn, hãy viết cho đội an toàn của Luvallplay. | Club feed: gate (loading / suspended / missing) | |
| 153 | `suspended_settings` | Blocked people and safety, in Settings | Người đã chặn và an toàn, trong Cài đặt | Club feed: gate (loading / suspended / missing) | |
| 154 | `err_adult_required` | You need to be 18 or older to join. | Bạn cần từ 18 tuổi trở lên để tham gia. | Join the club feed screen (/community/join); Club feed: error messages (any Social screen). Reworded 2 Dec 2026 | |
| 156 | `err_name_required` | Choose a display name. | Hãy chọn một tên hiển thị. | Club feed: edit profile; Join the club feed screen (/community/join); Club feed: error messages (any Social screen) | |
| 157 | `err_name_too_long` | That name is too long. | Tên này dài quá. | Club feed: edit profile; Join the club feed screen (/community/join); Club feed: error messages (any Social screen) | |
| 158 | `err_bio_too_long` | That's too long. | Dài quá rồi. | Club feed: edit profile; Club feed: error messages (any Social screen) | |
| 159 | `err_required` | Write something first. | Hãy viết gì đó trước. | Club feed: error messages (any Social screen) | |
| 160 | `err_too_long` | That's longer than the limit. | Dài hơn giới hạn cho phép. | Club feed: error messages (any Social screen) | |
| 161 | `err_not_allowed` | Some of those words aren't allowed here. Check the community rules. | Có từ không được phép dùng ở đây. Hãy xem quy tắc cộng đồng. | Club feed: edit profile; Club feed: error messages (any Social screen) | |
| 162 | `err_rules_outdated` | The community rules have changed. Read them again and agree. | Quy tắc cộng đồng đã thay đổi. Hãy đọc lại và đồng ý. | Club feed: error messages (any Social screen) | |
| 163 | `err_not_member` | You can't post in that club. | Bạn không thể đăng ở câu lạc bộ đó. | Club feed: error messages (any Social screen) | |
| 164 | `err_not_joined` | Join the club feed first. | Hãy tham gia bảng tin trước. | Club feed: error messages (any Social screen) | |
| 165 | `err_not_found` | This isn't available any more. | Nội dung này không còn nữa. | Club feed: error messages (any Social screen) | |
| 166 | `err_rate_limited` | That's the most for now. Try again later. | Bạn đã đạt giới hạn. Hãy thử lại sau. | Report sheet; Club feed: error messages (any Social screen) | |
| 167 | `err_suspended` | Your access to the club feed is paused. | Quyền dùng bảng tin của bạn đang tạm dừng. | Club feed: error messages (any Social screen) | |
| 168 | `err_self` | That's you. | Đó là bạn. | Club feed: error messages (any Social screen) | |
| 169 | `err_generic` | Something went wrong. Nothing was changed. | Đã xảy ra lỗi. Không có gì thay đổi. | Club feed: post headline and time (post card); Club feed: error messages (any Social screen) | |
| 170 | `rules_title` | Community rules | Quy tắc cộng đồng | Community rules screen (/community/rules); Join the club feed screen (/community/join) | |
| 171 | `rules_version` | Version {version}, in force from {date} | Phiên bản {version}, áp dụng từ {date} | Community rules screen (/community/rules) | |
| 172 | `rules_intro` | These rules cover everything you post, comment and share in the club feed, in every club on Luvallplay. We don't tolerate content or behaviour that breaks them. | Các quy tắc này áp dụng cho mọi thứ bạn đăng, bình luận và chia sẻ trên bảng tin, ở mọi câu lạc bộ trên Luvallplay. Chúng tôi không chấp nhận nội dung hay hành vi vi phạm. | Community rules screen (/community/rules) | |
| 173 | `rule_1_title` | Be a good sport | Chơi đẹp | Community rules screen (/community/rules) | |
| 174 | `rule_1` | Respect other players, win or lose. No bullying, harassment, threats or personal attacks. | Tôn trọng người chơi khác, dù thắng hay thua. Không bắt nạt, quấy rối, đe doạ hay công kích cá nhân. | Community rules screen (/community/rules) | |
| 175 | `rule_2_title` | No hate | Không thù ghét | Community rules screen (/community/rules) | |
| 176 | `rule_2` | Nothing that attacks people for their race, ethnicity, nationality, religion, gender, sexual orientation, disability, age or any other part of who they are. | Không công kích ai vì chủng tộc, dân tộc, quốc tịch, tôn giáo, giới tính, xu hướng tính dục, khuyết tật, tuổi tác hay bất kỳ điều gì thuộc về con người họ. | Community rules screen (/community/rules) | |
| 177 | `rule_3_title` | Adults only, and children are off limits | Chỉ người lớn, và không bao giờ đụng đến trẻ em | Community rules screen (/community/rules) | |
| 178 | `rule_3` | You must be 18 or older. Never post anything that sexualises, endangers or exploits a child. We report it to the authorities. | Bạn phải từ 18 tuổi trở lên. Không bao giờ đăng nội dung tình dục hoá, gây nguy hiểm hay bóc lột trẻ em. Chúng tôi báo cho cơ quan chức năng. | Community rules screen (/community/rules) | |
| 179 | `rule_4_title` | No sexual content | Không nội dung tình dục | Community rules screen (/community/rules) | |
| 180 | `rule_4` | No nudity, sexual content or sexual messages. | Không ảnh khoả thân, nội dung hay tin nhắn tình dục. | Community rules screen (/community/rules) | |
| 181 | `rule_5_title` | No violence or self-harm | Không bạo lực hay tự làm hại | Community rules screen (/community/rules) | |
| 182 | `rule_5` | No threats, graphic violence, or anything that encourages self-harm. If someone seems at risk, report it. | Không đe doạ, không hình ảnh bạo lực, không khuyến khích tự làm hại bản thân. Nếu thấy ai có vẻ gặp nguy hiểm, hãy báo cáo. | Community rules screen (/community/rules) | |
| 183 | `rule_6_title` | Your own photos, with consent | Ảnh của bạn, có sự đồng ý | Community rules screen (/community/rules) | |
| 184 | `rule_6` | Post only photos you took or may share, of people who agreed to be in them. Never post photos of children. | Chỉ đăng ảnh bạn chụp hoặc được phép chia sẻ, của những người đồng ý xuất hiện trong ảnh. Không bao giờ đăng ảnh trẻ em. | Community rules screen (/community/rules) | |
| 185 | `rule_7_title` | Keep private things private | Giữ kín chuyện riêng tư | Community rules screen (/community/rules) | |
| 186 | `rule_7` | Don't share anyone's address, phone number, email or other personal details, including your own. | Không chia sẻ địa chỉ, số điện thoại, email hay thông tin cá nhân của bất kỳ ai, kể cả của bạn. | Community rules screen (/community/rules) | |
| 187 | `rule_8_title` | No spam, scams or selling | Không spam, lừa đảo hay mua bán | Community rules screen (/community/rules) | |
| 188 | `rule_8` | No ads, chain messages, or links that ask for money, codes or passwords. | Không quảng cáo, tin nhắn dây chuyền, hay đường dẫn đòi tiền, mã hoặc mật khẩu. | Community rules screen (/community/rules) | |
| 189 | `rule_9_title` | Be honest | Trung thực | Community rules screen (/community/rules) | |
| 190 | `rule_9` | Don't pretend to be someone else, and don't post scores you know are wrong. | Không giả làm người khác, và không đăng tỉ số mà bạn biết là sai. | Community rules screen (/community/rules) | |
| 191 | `rule_10_title` | Report and block | Báo cáo và chặn | Community rules screen (/community/rules) | |
| 192 | `rule_10` | Report anything that breaks these rules from its menu. Moderators look within 24 hours, or 12 for serious reports. | Báo cáo mọi thứ vi phạm quy tắc từ menu của nó. Người kiểm duyệt xem trong vòng 24 giờ, hoặc 12 giờ với báo cáo nghiêm trọng. | Community rules screen (/community/rules) | |
| 193 | `rules_enforce` | A moderator can hide what breaks the rules, switch the club feed off for someone in a club, or suspend them from it everywhere. When the rules change, everyone is asked to agree again. | Người kiểm duyệt có thể ẩn nội dung vi phạm, tắt bảng tin của một người ở một câu lạc bộ, hoặc tạm ngưng quyền dùng của họ ở mọi nơi. Khi quy tắc thay đổi, mọi người sẽ được hỏi đồng ý lại. | Community rules screen (/community/rules) | |
| 194 | `settings_blocked` | Blocked people | Người đã chặn | Settings: blocked people and safety | |
| 195 | `settings_blocked_none` | You haven't blocked anyone. To block someone, open the menu on their post or profile. | Bạn chưa chặn ai. Để chặn ai đó, hãy mở menu trên bài viết hoặc trang của họ. | Settings: blocked people and safety | |
| 196 | `settings_blocked_open` | Open the club feed | Mở bảng tin câu lạc bộ | Settings: blocked people and safety | |
| 197 | `settings_blocked_show` | Show the people you blocked | Xem những người bạn đã chặn | Settings: blocked people and safety | |
| 198 | `settings_blocked_hide` | Hide the list | Ẩn danh sách | Settings: blocked people and safety | |
| 199 | `blocked_since` | Blocked {date} | Đã chặn ngày {date} | Settings: blocked people and safety | |
| 200 | `unblock` | Unblock | Bỏ chặn | Settings: blocked people and safety | |
| 201 | `unblocked_done` | {name} is unblocked. | Đã bỏ chặn {name}. | Settings: blocked people and safety | |
| 202 | `safety_title` | Report a safety concern | Báo cáo lo ngại về an toàn | Settings: blocked people and safety | |
| 203 | `safety_body` | If someone is in danger, call your local emergency number first. To report one post or person, use the menu on it. For anything else that worries you about a player's safety, write to Luvallplay's safety team. | Nếu có người đang gặp nguy hiểm, hãy gọi số khẩn cấp tại nơi bạn ở trước. Để báo cáo một bài viết hay một người, hãy dùng menu trên đó. Với những lo ngại khác về an toàn của người chơi, hãy viết cho đội an toàn của Luvallplay. | Settings: blocked people and safety | |
| 204 | `safety_email` | Email {email} | Gửi email tới {email} | Settings: blocked people and safety | |
| 205 | `safety_page` | Our child safety standards | Tiêu chuẩn an toàn trẻ em của chúng tôi | Settings: blocked people and safety | |
| 206 | `arena_shared` | Shared to your club feed | Đã chia sẻ lên bảng tin câu lạc bộ | Arena: shared-to-feed note | |

## 3. Moderation pages for club admins and Luvallplay's moderators (73 strings)

| # | Key | English | Vietnamese | Where it appears | OK / suggestion |
|---|---|---|---|---|---|
| 207 | `club_title` | Moderation | Kiểm duyệt | Admin: club moderation queue (/admin/moderation) | |
| 208 | `club_subtitle` | Reports about posts, comments and profiles in this club's space. Each one is due within 24 hours. Serious reports, and reports about the club's owners and admins, go to Luvallplay's moderators instead. | Báo cáo về bài đăng, bình luận và hồ sơ trong không gian của câu lạc bộ. Mỗi báo cáo cần xử lý trong vòng 24 giờ. Báo cáo nghiêm trọng, và báo cáo về chủ sở hữu hoặc quản trị viên của câu lạc bộ, được chuyển cho đội kiểm duyệt của Luvallplay. | Admin: club moderation queue (/admin/moderation) | |
| 209 | `platform_title` | Moderation (all clubs) | Kiểm duyệt (mọi câu lạc bộ) | Admin: platform moderation queue (/admin/platform/moderation) | |
| 210 | `platform_subtitle` | Serious reports (due within 12 hours) and every report past its deadline, from every club. Only Luvallplay's moderators see this page. | Báo cáo nghiêm trọng (cần xử lý trong vòng 12 giờ) và mọi báo cáo đã quá hạn, từ mọi câu lạc bộ. Chỉ đội kiểm duyệt của Luvallplay thấy trang này. | Admin: platform moderation queue (/admin/platform/moderation) | |
| 211 | `open_section` | To review ({n}) | Cần xem xét ({n}) | Admin: club moderation queue (/admin/moderation); Admin: platform moderation queue (/admin/platform/moderation) | |
| 212 | `open_empty` | Nothing to review. Reports from players appear here. | Không có gì cần xem xét. Báo cáo của người chơi sẽ hiện ở đây. | Admin: club moderation queue (/admin/moderation); Admin: platform moderation queue (/admin/platform/moderation) | |
| 213 | `handled_section` | Handled in the last 14 days | Đã xử lý trong 14 ngày qua | Admin: club moderation queue (/admin/moderation); Admin: platform moderation queue (/admin/platform/moderation) | |
| 214 | `handled_empty` | Nothing handled lately. | Gần đây chưa xử lý báo cáo nào. | Admin: club moderation queue (/admin/moderation); Admin: platform moderation queue (/admin/platform/moderation) | |
| 215 | `col_report` | Report | Báo cáo | Admin: moderation queue table | |
| 216 | `col_content` | Content | Nội dung | Admin: moderation queue table | |
| 217 | `col_due` | Due | Hạn | Admin: moderation queue table | |
| 218 | `col_actions` | What to do | Xử lý | Admin: moderation queue table | |
| 219 | `col_club` | Club | Câu lạc bộ | not used in code yet | |
| 220 | `no_club` | No one club | Không thuộc câu lạc bộ nào | Admin: moderation queue table | |
| 221 | `reason_spam` | Spam | Thư rác | Admin: moderation queue table | |
| 222 | `reason_harassment` | Harassment or bullying | Quấy rối hoặc bắt nạt | Admin: moderation queue table | |
| 223 | `reason_hate` | Hate | Thù ghét | Admin: moderation queue table | |
| 224 | `reason_sexual` | Sexual content | Nội dung tình dục | Admin: moderation queue table | |
| 225 | `reason_violence` | Violence or threats | Bạo lực hoặc đe dọa | Admin: moderation queue table | |
| 226 | `reason_self_harm` | Self-harm | Tự làm hại bản thân | Admin: moderation queue table | |
| 227 | `reason_child_safety` | Child safety | An toàn trẻ em | Admin: moderation queue table | |
| 228 | `reason_scam` | Scam or fraud | Lừa đảo | Admin: moderation queue table | |
| 229 | `reason_prohibited_item` | Prohibited item | Hàng bị cấm | Admin: moderation queue table | |
| 230 | `reason_other` | Something else | Lý do khác | Admin: moderation queue table | |
| 231 | `type_post` | Post | Bài đăng | Admin: moderation queue table | |
| 232 | `type_comment` | Comment | Bình luận | Admin: moderation queue table | |
| 233 | `type_profile` | Profile | Hồ sơ | Admin: moderation queue table | |
| 234 | `type_listing` | Listing | Tin rao | Admin: moderation queue table | |
| 235 | `type_question` | Question | Câu hỏi | Admin: moderation queue table | |
| 236 | `serious` | Serious | Nghiêm trọng | Admin: moderation queue table | |
| 237 | `by` | by {name} | của {name} | Admin: moderation queue table | |
| 238 | `removed_content` | Content removed | Nội dung đã bị xóa | Admin: moderation queue table | |
| 239 | `more_reports` | {n} reports about this | {n} báo cáo về nội dung này | Admin: moderation queue table | |
| 240 | `their_words` | What the reporter wrote | Người báo cáo đã viết | Admin: moderation queue table | |
| 241 | `show_content` | Show the content | Xem nội dung | Admin: moderation queue table | |
| 242 | `evidence` | The sealed copy kept when it was reported | Bản sao niêm phong lưu lúc báo cáo | Admin: moderation queue table | |
| 243 | `photo` | Open the photo | Mở ảnh | Admin: moderation queue table | |
| 244 | `state_hidden` | Hidden | Đã ẩn | Admin: moderation queue table | |
| 245 | `state_held` | Held for review | Đang chờ duyệt | Admin: moderation queue table | |
| 246 | `state_removed` | Removed | Đã gỡ | Admin: moderation queue table | |
| 247 | `status_actioned` | Acted on | Đã xử lý | Admin: moderation queue table | |
| 248 | `status_dismissed` | Dismissed | Đã bỏ qua | Admin: moderation queue table | |
| 249 | `due_in_hours` | Due in {n} h | Còn {n} giờ | Admin: moderation queue table | |
| 250 | `due_in_minutes` | Due in {n} min | Còn {n} phút | Admin: moderation queue table | |
| 251 | `overdue_hours` | Overdue by {n} h | Quá hạn {n} giờ | Admin: moderation queue table | |
| 252 | `overdue` | Overdue | Quá hạn | Admin: moderation queue table | |
| 253 | `note` | Note for the log (optional) | Ghi chú cho nhật ký (không bắt buộc) | Admin: moderation queue table; Admin: moderation action toasts | |
| 254 | `note_hint` | A short reason, kept in the moderation log. Not the content. | Một lý do ngắn, lưu trong nhật ký kiểm duyệt. Không chép nội dung. | Admin: moderation queue table | |
| 255 | `act_hide` | Hide | Ẩn | Admin: moderation queue table | |
| 256 | `act_restore` | Restore | Khôi phục | Admin: moderation queue table | |
| 257 | `act_dismiss` | Dismiss | Bỏ qua | Admin: moderation queue table | |
| 258 | `act_club_ban` | Switch off in this club | Tắt trong câu lạc bộ này | Admin: moderation queue table | |
| 259 | `act_club_ban_confirm` | Switch {name} off in this club? They won't see or post anything in the club's space. | Tắt {name} trong câu lạc bộ này? Họ sẽ không xem hay đăng được gì trong không gian của câu lạc bộ. | Admin: moderation queue table | |
| 260 | `act_remove` | Remove for good | Gỡ vĩnh viễn | Admin: moderation queue table | |
| 261 | `act_remove_confirm` | Remove this for good? It can't be restored. | Gỡ vĩnh viễn nội dung này? Không thể khôi phục. | Admin: moderation queue table | |
| 262 | `act_suspend` | Suspend from every club | Đình chỉ ở mọi câu lạc bộ | Admin: moderation queue table | |
| 263 | `act_suspend_confirm` | Suspend {name} from every club? | Đình chỉ {name} ở mọi câu lạc bộ? | Admin: moderation queue table | |
| 264 | `act_unsuspend` | Lift the suspension | Gỡ đình chỉ | Admin: moderation queue table | |
| 265 | `act_unsuspend_confirm` | Lift {name}'s suspension in every club? | Gỡ đình chỉ cho {name} ở mọi câu lạc bộ? | Admin: moderation queue table | |
| 266 | `days_7` | 7 days | 7 ngày | Admin: moderation queue table | |
| 267 | `days_30` | 30 days | 30 ngày | Admin: moderation queue table | |
| 268 | `days_forever` | For good | Vĩnh viễn | Admin: moderation queue table | |
| 269 | `someone` | this person | người này | Admin: moderation queue table | |
| 270 | `done_hide` | Hidden from every feed. | Đã ẩn khỏi mọi bảng tin. | Admin: moderation action toasts | |
| 271 | `done_restore` | Restored. | Đã khôi phục. | Admin: moderation action toasts | |
| 272 | `done_dismiss` | Report dismissed. | Đã bỏ qua báo cáo. | Admin: moderation action toasts | |
| 273 | `done_club_ban` | Switched off in this club. | Đã tắt trong câu lạc bộ này. | Admin: moderation action toasts | |
| 274 | `done_remove` | Removed for good. | Đã gỡ vĩnh viễn. | Admin: moderation action toasts | |
| 275 | `done_suspend` | Suspended from every club. | Đã đình chỉ ở mọi câu lạc bộ. | Admin: moderation action toasts | |
| 276 | `done_unsuspend` | Suspension lifted. | Đã gỡ đình chỉ. | Admin: moderation action toasts | |
| 277 | `err_not_found` | That report isn't waiting for you any more. | Báo cáo này không còn chờ bạn xử lý. | Admin: moderation action toasts | |
| 278 | `err_forbidden` | Only Luvallplay's moderators can do that. | Chỉ đội kiểm duyệt của Luvallplay mới làm được việc này. | Admin: moderation action toasts | |
| 279 | `err_invalid` | That doesn't apply to this report. | Thao tác này không áp dụng cho báo cáo này. | Admin: moderation action toasts | |

## 4. Admin menu and Today page (5 strings)

| # | Key | English | Vietnamese | Where it appears | OK / suggestion |
|---|---|---|---|---|---|
| 280 | `nav_moderation` | Moderation | Kiểm duyệt | Admin menu (People group) | |
| 281 | `nav_moderation_all_clubs` | Moderation (all clubs) | Kiểm duyệt (mọi câu lạc bộ) | Admin menu (platform console) | |
| 282 | `att_moderationOpen_one` | {n} report to review | {n} báo cáo cần xem xét | Admin: Today page (needs attention) | |
| 283 | `att_moderationOpen_many` | {n} reports to review | {n} báo cáo cần xem xét | Admin: Today page (needs attention) | |
| 284 | `att_moderationOpen_action` | Review | Xem xét | Admin: Today page (needs attention), button | |

## 5. Joining in one step, and photos full screen (added 2 Dec 2026, 8 strings)

Joining the club feed became one screen with one button: the statement of what the person agrees to sits directly above **Agree and join** (it replaces the two boxes to tick; rows 144, 145, 147 and 155 were removed with them). Rows 287 to 289 are terms a player agrees to: they matter most here. File: `packages/i18n/src/social.ts`.

| # | Key | English | Vietnamese | Where it appears | OK / suggestion |
|---|---|---|---|---|---|
| 285 | `join_name_seen` | Others see this name on your posts and comments. Up to {n} characters. | Mọi người thấy tên này trên bài viết và bình luận của bạn. Tối đa {n} ký tự. | Join the club feed screen (/community/join), under the name | |
| 286 | `join_rules_short` | The community rules, in short | Tóm tắt quy tắc cộng đồng | Join the club feed screen (/community/join), heading of the rules' titles | |
| 287 | `join_consent` | By joining, you confirm you're 18 or older and agree to the community rules. | Khi tham gia, bạn xác nhận mình từ 18 tuổi trở lên và đồng ý với quy tắc cộng đồng. | Join the club feed screen (/community/join), directly above the button; and at the end of the full rules | |
| 288 | `join_again_consent` | By continuing, you confirm you're 18 or older and agree to the community rules as they are now. | Khi tiếp tục, bạn xác nhận mình từ 18 tuổi trở lên và đồng ý với quy tắc cộng đồng hiện hành. | Join screen when the rules changed, above "Agree and continue" | |
| 289 | `join_agree_button` | Agree and join | Đồng ý và tham gia | Join the club feed screen (/community/join), the one button | |
| 290 | `err_rules_app_old` | The community rules have changed since this version of the app. Update the app to read the new rules and agree to them. | Quy tắc cộng đồng đã thay đổi so với phiên bản ứng dụng này. Hãy cập nhật ứng dụng để đọc và đồng ý với quy tắc mới. | Join screen, when the app on the phone is older than the rules in force | |
| 291 | `photo_by` | Photo by {name} | Ảnh của {name} | Club feed: a post's photo, full screen (the viewer's name for screen readers) | |
| 292 | `photo_open` | Open {name}'s photo full screen | Mở ảnh của {name} toàn màn hình | Club feed: a post's photo (button name for screen readers) | |
