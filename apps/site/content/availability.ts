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

const FIRST_CLUB = l("In use at the first club on Luvallplay.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay.");
const WITH_CLUBS = l("Planned for when clubs can set themselves up.", "Dự kiến có khi các câu lạc bộ tự lập được trang của mình.");

const rows: Row[] = [
  // For players
  ["sessions", "players", "limited", l("Sessions, sign-ups and waitlists", "Lịch chơi, đăng ký và danh sách chờ"), FIRST_CLUB],
  ["memberships", "players", "limited", l("Memberships", "Hội viên"), FIRST_CLUB],
  ["challenges", "players", "limited", l("Challenges", "Thách đấu"), FIRST_CLUB],
  ["rankings", "players", "limited", l("Rankings", "Xếp hạng"), l("Badminton, at the first club on Luvallplay. Other sports are coming soon.", "Cầu lông, tại câu lạc bộ đầu tiên trên Luvallplay. Các môn khác sắp có.")],
  ["vision", "players", "limited", l("Vision", "Vision"), l("Vision works for badminton today, at the first club on Luvallplay. Vision is planned to be free in the iPhone and Android apps until 31 March 2027. More sports and clubs are coming soon.", "Hiện Vision dùng cho cầu lông, tại câu lạc bộ đầu tiên trên Luvallplay. Dự kiến Vision miễn phí trong ứng dụng iPhone và Android đến hết ngày 31 tháng 3 năm 2027. Các môn và câu lạc bộ khác sắp có.")],
  ["finder", "players", "limited", l("Club finder", "Tìm câu lạc bộ"), l("A short list for now. It grows as founding clubs join.", "Hiện danh sách còn ngắn và sẽ dài thêm khi các câu lạc bộ sáng lập tham gia.")],
  ["storeApps", "players", "live", l("iPhone app on the App Store", "Ứng dụng iPhone trên App Store"), l("The Luvallplay iPhone app is on the App Store. Sign in with your email, a New Zealand mobile number or Apple.", "Ứng dụng Luvallplay cho iPhone đã có trên App Store. Đăng nhập bằng email, số di động New Zealand hoặc Apple.")],
  ["androidApp", "players", "soon", l("Android app on Google Play", "Ứng dụng Android trên Google Play"), l("The Android app is coming to Google Play. It is with Google for review, so we can’t give a day yet. Until then Luvallplay runs in your phone’s browser.", "Ứng dụng Android sắp có trên Google Play. Ứng dụng đang chờ Google xét duyệt nên chưa có ngày cụ thể. Trong lúc chờ, Luvallplay chạy ngay trên trình duyệt điện thoại.")],
  ["social", "players", "soon", l("Community", "Cộng đồng"), l("Community, with posts, match results and comments, starts as a pilot at Three Wolves, in the store apps. Each post is for your club, or for everyone on Luvallplay if you choose. Kudos and follows, and other clubs, are coming soon.", "Cộng đồng, gồm bài đăng, kết quả trận và bình luận, bắt đầu thử nghiệm tại Three Wolves, trong ứng dụng trên các kho. Mỗi bài đăng dành cho câu lạc bộ của bạn, hoặc cho mọi người trên Luvallplay nếu bạn muốn. Lời khen, theo dõi và các câu lạc bộ khác sắp có.")],
  ["playersApp", "players", "limited", l("The players’ app: install it on your phone, use it offline", "Ứng dụng cho người chơi: cài lên điện thoại, dùng cả khi không có mạng"), l("In use at the first club on Luvallplay, in your phone’s browser.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay, ngay trên trình duyệt điện thoại.")],
  ["messages", "players", "limited", l("Messages and announcements from your club", "Tin nhắn và thông báo từ câu lạc bộ"), FIRST_CLUB],
  ["matchDay", "players", "limited", l("Court board, round robins and mini games", "Bảng sân, đấu vòng tròn và mini game"), FIRST_CLUB],
  ["calendarSync", "players", "limited", l("Club sessions in your own calendar", "Lịch chơi của câu lạc bộ trong lịch riêng của bạn"), FIRST_CLUB],
  ["shop", "players", "limited", l("Club shop and merch", "Cửa hàng và đồ câu lạc bộ"), FIRST_CLUB],
  ["photos", "players", "limited", l("Club photos and My photos", "Hình ảnh câu lạc bộ và Ảnh của tôi"), FIRST_CLUB],
  ["donations", "players", "limited", l("Donations to your club", "Ủng hộ câu lạc bộ"), FIRST_CLUB],
  ["marketplace", "players", "soon", l("Marketplace", "Chợ đồ thể thao"), l("Buying, selling and swapping gear is coming soon.", "Mua, bán và trao đổi đồ sắp có.")],
  ["polls", "players", "soon", l("Availability polls", "Bình chọn lịch chơi"), l("Polls to find a time that suits most of your club are coming soon.", "Bình chọn để tìm giờ chơi phù hợp với nhiều thành viên nhất sắp có.")],
  ["ratings", "players", "soon", l("Skill ratings", "Điểm trình độ"), l("A skill rating for singles and doubles, moved only by confirmed results, is coming soon.", "Điểm trình độ cho đánh đơn và đánh đôi, chỉ thay đổi theo kết quả đã được xác nhận, sắp có.")],
  // For clubs
  ["newClubs", "clubs", "soon", l("Starting a new club", "Lập câu lạc bộ mới"), l("Not open yet. The waitlist is open, and founding clubs are invited in small groups.", "Chưa mở. Danh sách chờ đang mở, và các câu lạc bộ sáng lập được mời theo từng nhóm nhỏ.")],
  ["setupWizard", "clubs", "soon", l("Set-up in about 5 minutes", "Thiết lập trong khoảng 5 phút"), WITH_CLUBS],
  ["brand", "clubs", "limited", l("Your club’s own name, logo and colours", "Tên, logo và màu sắc riêng của câu lạc bộ"), l("The first club on Luvallplay keeps its own look. Choosing from 12 colour schemes or bringing your own brand comes with club set-up.", "Câu lạc bộ đầu tiên trên Luvallplay giữ diện mạo riêng. Việc chọn trong 12 bộ màu hoặc dùng thương hiệu riêng sẽ có cùng bước thiết lập câu lạc bộ.")],
  ["fees", "clubs", "limited", l("Fees: free play, cash or bank transfer, or online payments", "Thu phí: chơi miễn phí, tiền mặt hoặc chuyển khoản, hoặc thanh toán trực tuyến"), l("In use at the first club on Luvallplay. Choosing how your club charges comes with club set-up; online payments start in New Zealand and Australia.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay. Việc chọn cách thu phí sẽ có cùng bước thiết lập câu lạc bộ; thanh toán trực tuyến bắt đầu ở New Zealand và Úc.")],
  ["modules", "clubs", "limited", l("Modules you switch on", "Mô-đun bật khi cần"), l("In use at the first club on Luvallplay. Choosing your own modules comes with club set-up.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay. Việc tự chọn mô-đun sẽ có cùng bước thiết lập câu lạc bộ.")],
  ["admin", "clubs", "limited", l("Admin area for the people who run the club", "Khu quản trị cho người điều hành câu lạc bộ"), FIRST_CLUB],
  ["finance", "clubs", "limited", l("Finance, reports and payment checks", "Tài chính, báo cáo và kiểm tra thanh toán"), l("In use at the first club on Luvallplay. Matching bank payments automatically works in New Zealand for now.", "Đang dùng tại câu lạc bộ đầu tiên trên Luvallplay. Việc tự động đối soát chuyển khoản hiện chỉ có ở New Zealand.")],
  ["integrations", "clubs", "limited", l("Connect other tools: API, webhooks and MCP", "Kết nối công cụ khác: API, webhook và MCP"), FIRST_CLUB],
  ["forms", "clubs", "soon", l("Forms and waivers", "Biểu mẫu và giấy cam kết"), l("Coming soon.", "Sắp có.")],
  ["clubWebsites", "clubs", "soon", l("Club websites and your own domain", "Trang web câu lạc bộ và tên miền riêng"), WITH_CLUBS],
  ["juniors", "clubs", "soon", l("Junior accounts managed by a guardian", "Tài khoản thiếu niên do người giám hộ quản lý"), l("Coming soon.", "Sắp có.")],
  // The platform
  ["badminton", "platform", "live", l("Badminton", "Cầu lông"), l("The first sport on Luvallplay.", "Môn đầu tiên trên Luvallplay.")],
  ["otherSports", "platform", "soon", l("Pickleball, tennis, futsal, netball, volleyball, squash, table tennis", "Pickleball, quần vợt, futsal, bóng lưới, bóng chuyền, bóng quần, bóng bàn"), l("Coming soon.", "Sắp có.")],
  ["languages", "platform", "live", l("English and Vietnamese", "Tiếng Việt và tiếng Anh"), l("The players' app and website, in both languages. The club admin is in English for now.", "Ứng dụng cho người chơi và trang web, bằng cả hai ngôn ngữ. Trang quản trị câu lạc bộ hiện chỉ có tiếng Anh.")],
];

export const availability: Availability = {
  _id: "availability",
  _type: "availability",
  updated: "2026-12-01",
  items: rows.map(([key, group, status, name, note]) => ({ _key: key, key, group, status, name, note })),
};
