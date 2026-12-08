// What is available today: the one source of truth.
//
// Every "coming soon" badge and every sentence that says who can use a
// feature reads from here (or from the same document in Sanity, which wins).
// When a feature ships or changes, change its line here in the same pull
// request, then update the "Availability" document in the Studio.
//
//   live     open to everyone it is meant for
//   limited  real and in use, but only for some (say who in the note)
//   soon     not available yet
import type { Availability, AvailabilityItem, L } from "../lib/types.ts";

// l(english, vietnamese, chinese?): add the third argument to give a string its Chinese (Simplified) version.
const l = (en: string, vi: string, zh?: string): L => (zh ? { en, vi, zh } : { en, vi });
type Row = [key: string, group: AvailabilityItem["group"], status: AvailabilityItem["status"], name: L, note: L];

const FIRST_CLUB = l("In use at the first club on Luvallplay.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay.", "在 Luvallplay 上的第一家俱乐部使用中。");
const WITH_CLUBS = l("Planned for when clubs can set themselves up.", "Dự kiến có khi các câu lạc bộ tự lập được trang của mình.", "计划在俱乐部可以自己设置时推出。");

const rows: Row[] = [
  // For players
  ["sessions", "players", "limited", l("Sessions, sign-ups and waitlists", "Lịch chơi, đăng ký và danh sách chờ", "场次、报名和候补名单"), FIRST_CLUB],
  ["memberships", "players", "limited", l("Memberships", "Hội viên", "会员"), FIRST_CLUB],
  ["challenges", "players", "limited", l("Challenges", "Thách đấu", "挑战"), FIRST_CLUB],
  ["rankings", "players", "limited", l("Rankings", "Xếp hạng", "排名"), l("Badminton, at the first club on Luvallplay. Other sports are coming soon.", "Cầu lông, tại câu lạc bộ đầu tiên trên Luvallplay. Các môn khác sắp có.", "羽毛球，在 Luvallplay 上的第一家俱乐部。其他运动即将推出。")],
  ["vision", "players", "limited", l("Vision", "Vision", "Vision"), l("Vision works for badminton today, at the first club on Luvallplay. Vision is planned to be free in the iPhone and Android apps until 31 March 2027. More sports and clubs are coming soon.", "Hiện Vision dùng cho cầu lông, tại câu lạc bộ đầu tiên trên Luvallplay. Dự kiến Vision miễn phí trong ứng dụng iPhone và Android đến hết ngày 31 tháng 3 năm 2027. Các môn và câu lạc bộ khác sắp có.", "目前 Vision 可用于羽毛球，在 Luvallplay 上的第一家俱乐部使用。Vision 计划在 iPhone 和 Android App 中免费使用，至 2027年3月31日。更多运动和俱乐部即将推出。")],
  ["finder", "players", "limited", l("Club finder", "Tìm câu lạc bộ", "找俱乐部"), l("A short list for now. It grows as founding clubs join.", "Hiện danh sách còn ngắn và sẽ dài thêm khi các câu lạc bộ sáng lập tham gia.", "目前名单还不长，随着创始俱乐部加入会越来越多。")],
  ["storeApps", "players", "live", l("iPhone app on the App Store", "Ứng dụng iPhone trên App Store", "App Store 上的 iPhone App"), l("The Luvallplay iPhone app is on the App Store. Sign in with your email, a New Zealand mobile number or Apple.", "Ứng dụng Luvallplay cho iPhone đã có trên App Store. Đăng nhập bằng email, số di động New Zealand hoặc Apple.", "Luvallplay iPhone App 已在 App Store 上架。可用邮箱、新西兰手机号或 Apple 登录。")],
  ["androidApp", "players", "soon", l("Android app on Google Play", "Ứng dụng Android trên Google Play", "Google Play 上的 Android App"), l("The Android app is coming to Google Play. It is with Google for review, so we can’t give a day yet. Until then Luvallplay runs in your phone’s browser.", "Ứng dụng Android sắp có trên Google Play. Ứng dụng đang chờ Google xét duyệt nên chưa có ngày cụ thể. Trong lúc chờ, Luvallplay chạy ngay trên trình duyệt điện thoại.", "Android App 即将登陆 Google Play。目前正在 Google 审核中，所以还给不出具体日期。在此之前，Luvallplay 可以在手机浏览器里使用。")],
  ["social", "players", "soon", l("Community", "Cộng đồng", "社区"), l("Community, with posts, match results and comments, starts as a pilot at Three Wolves, in the store apps. Each post is for your club, or for everyone on Luvallplay if you choose. Kudos and follows, and other clubs, are coming soon.", "Cộng đồng, gồm bài đăng, kết quả trận và bình luận, bắt đầu thử nghiệm tại Three Wolves, trong ứng dụng trên các kho. Mỗi bài đăng dành cho câu lạc bộ của bạn, hoặc cho mọi người trên Luvallplay nếu bạn muốn. Lời khen, theo dõi và các câu lạc bộ khác sắp có.", "社区（含帖子、比赛结果和评论）先在 Three Wolves 试点，在应用商店的 App 里使用。每条帖子默认只给你的俱乐部看，你也可以选择公开给 Luvallplay 上的所有人。点赞和关注，以及其他俱乐部，即将推出。")],
  ["playersApp", "players", "limited", l("The players’ app: install it on your phone, use it offline", "Ứng dụng cho người chơi: cài lên điện thoại, dùng cả khi không có mạng", "球员 App：安装到手机上，离线也能用"), l("In use at the first club on Luvallplay, in your phone’s browser.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay, ngay trên trình duyệt điện thoại.", "在 Luvallplay 上的第一家俱乐部使用中，在手机浏览器里。")],
  ["messages", "players", "limited", l("Messages and announcements from your club", "Tin nhắn và thông báo từ câu lạc bộ", "来自你俱乐部的消息和公告"), FIRST_CLUB],
  ["matchDay", "players", "limited", l("Court board, round robins and mini games", "Bảng sân, đấu vòng tròn và mini game", "球场看板、循环赛和迷你赛"), FIRST_CLUB],
  ["calendarSync", "players", "limited", l("Club sessions in your own calendar", "Lịch chơi của câu lạc bộ trong lịch riêng của bạn", "把俱乐部场次同步到你自己的日历"), FIRST_CLUB],
  ["shop", "players", "limited", l("Club shop and merch", "Cửa hàng và đồ câu lạc bộ", "俱乐部商店和周边"), FIRST_CLUB],
  ["photos", "players", "limited", l("Club photos and My photos", "Hình ảnh câu lạc bộ và Ảnh của tôi", "俱乐部照片和“我的照片”"), FIRST_CLUB],
  ["donations", "players", "limited", l("Donations to your club", "Ủng hộ câu lạc bộ", "向你的俱乐部捐款"), FIRST_CLUB],
  ["marketplace", "players", "soon", l("Marketplace", "Chợ đồ thể thao", "市场"), l("Buying, selling and swapping gear is coming soon.", "Mua, bán và trao đổi đồ sắp có.", "买、卖和交换装备的功能即将推出。")],
  ["polls", "players", "soon", l("Availability polls", "Bình chọn lịch chơi", "时间调查"), l("Polls to find a time that suits most of your club are coming soon.", "Bình chọn để tìm giờ chơi phù hợp với nhiều thành viên nhất sắp có.", "帮助找到多数俱乐部成员都方便的时间的调查，即将推出。")],
  ["ratings", "players", "soon", l("Skill ratings", "Điểm trình độ", "等级分"), l("A skill rating for singles and doubles, moved only by confirmed results, is coming soon.", "Điểm trình độ cho đánh đơn và đánh đôi, chỉ thay đổi theo kết quả đã được xác nhận, sắp có.", "单打和双打的等级分，只根据确认过的结果变化，即将推出。")],
  // For clubs
  ["newClubs", "clubs", "soon", l("Starting a new club", "Lập câu lạc bộ mới", "创办新俱乐部"), l("Not open yet. The waitlist is open, and founding clubs are invited in small groups.", "Chưa mở. Danh sách chờ đang mở, và các câu lạc bộ sáng lập được mời theo từng nhóm nhỏ.", "暂未开放。候补名单已开放，创始俱乐部分小批受邀。")],
  ["setupWizard", "clubs", "soon", l("Set-up in about 5 minutes", "Thiết lập trong khoảng 5 phút", "约 5 分钟完成设置"), WITH_CLUBS],
  ["brand", "clubs", "limited", l("Your club’s own name, logo and colours", "Tên, logo và màu sắc riêng của câu lạc bộ", "你俱乐部自己的名字、标志和颜色"), l("The first club on Luvallplay keeps its own look. Choosing from 12 colour schemes or bringing your own brand comes with club set-up.", "Câu lạc bộ đầu tiên trên Luvallplay giữ diện mạo riêng. Việc chọn trong 12 bộ màu hoặc dùng thương hiệu riêng sẽ có cùng bước thiết lập câu lạc bộ.", "Luvallplay 上的第一家俱乐部保留自己的外观。从 12 套配色中选择或使用你自己的品牌，会随俱乐部设置一起提供。")],
  ["fees", "clubs", "limited", l("Fees: free play, cash or bank transfer, or online payments", "Thu phí: chơi miễn phí, tiền mặt hoặc chuyển khoản, hoặc thanh toán trực tuyến", "收费：免费打球、现金或银行转账，或在线付款"), l("In use at the first club on Luvallplay. Choosing how your club charges comes with club set-up; online payments start in New Zealand and Australia.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay. Việc chọn cách thu phí sẽ có cùng bước thiết lập câu lạc bộ; thanh toán trực tuyến bắt đầu ở New Zealand và Úc.", "在 Luvallplay 上的第一家俱乐部使用中。选择俱乐部怎么收费，会随俱乐部设置一起提供；在线付款先在新西兰和澳大利亚开始。")],
  ["modules", "clubs", "limited", l("Modules you switch on", "Mô-đun bật khi cần", "按需开启的功能模块"), l("In use at the first club on Luvallplay. Choosing your own modules comes with club set-up.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay. Việc tự chọn mô-đun sẽ có cùng bước thiết lập câu lạc bộ.", "在 Luvallplay 上的第一家俱乐部使用中。自选功能模块，会随俱乐部设置一起提供。")],
  ["admin", "clubs", "limited", l("Admin area for the people who run the club", "Khu quản trị cho người điều hành câu lạc bộ", "给管理俱乐部的人用的管理后台"), FIRST_CLUB],
  ["finance", "clubs", "limited", l("Finance, reports and payment checks", "Tài chính, báo cáo và kiểm tra thanh toán", "财务、报告和付款核对"), l("In use at the first club on Luvallplay. Matching bank payments automatically works in New Zealand for now.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay. Việc tự động đối soát chuyển khoản hiện chỉ có ở New Zealand.", "在 Luvallplay 上的第一家俱乐部使用中。自动匹配银行付款目前只在新西兰可用。")],
  ["integrations", "clubs", "limited", l("Connect other tools: API, webhooks and MCP", "Kết nối công cụ khác: API, webhook và MCP", "连接其他工具：API、webhook 和 MCP"), FIRST_CLUB],
  ["forms", "clubs", "soon", l("Forms and waivers", "Biểu mẫu và giấy cam kết", "表格和免责声明"), l("Coming soon.", "Sắp có.", "即将推出。")],
  ["clubWebsites", "clubs", "soon", l("Club websites and your own domain", "Trang web câu lạc bộ và tên miền riêng", "俱乐部网站和你自己的域名"), WITH_CLUBS],
  ["juniors", "clubs", "soon", l("Junior accounts managed by a guardian", "Tài khoản thiếu niên do người giám hộ quản lý", "由监护人管理的青少年账号"), l("Coming soon.", "Sắp có.", "即将推出。")],
  // The platform
  ["badminton", "platform", "live", l("Badminton", "Cầu lông", "羽毛球"), l("The first sport on Luvallplay.", "Môn đầu tiên trên Luvallplay.", "Luvallplay 上的第一项运动。")],
  ["otherSports", "platform", "soon", l("Pickleball, tennis, futsal, netball, volleyball, squash, table tennis", "Pickleball, quần vợt, futsal, bóng lưới, bóng chuyền, bóng quần, bóng bàn", "匹克球、网球、五人制足球、无板篮球、排球、壁球、乒乓球"), l("Coming soon.", "Sắp có.", "即将推出。")],
  ["languages", "platform", "live", l("English and Vietnamese, Chinese in progress", "Tiếng Việt và tiếng Anh, tiếng Trung đang hoàn thiện", "英语和越南语，中文完善中"), l("The players' app, the club admin and this website, in English and Vietnamese. Chinese (Simplified) is a first draft that is still being reviewed: choose 简体中文 in the app's settings or in the language switch here.", "Ứng dụng cho người chơi, trang quản trị câu lạc bộ và trang web này, bằng tiếng Việt và tiếng Anh. Tiếng Trung (giản thể) là bản nháp đầu tiên, vẫn đang được duyệt: chọn 简体中文 trong phần cài đặt của ứng dụng hoặc ở nút đổi ngôn ngữ trên trang này.", "球员 App、俱乐部管理后台和本网站都有英语和越南语版本。简体中文是初稿，仍在审校中：可在 App 的设置里或本网站的语言切换中选择“简体中文”。")],
];

export const availability: Availability = {
  _id: "availability",
  _type: "availability",
  updated: "2026-12-01",
  items: rows.map(([key, group, status, name, note]) => ({ _key: key, key, group, status, name, note })),
};
