// The seeded content of the public site, in English and Vietnamese.
//
// These documents are pushed to Sanity (scripts/seed-sanity.ts) and are also
// what the site shows when Sanity isn't configured. Only true, checkable
// facts: no invented members, clubs, quotes, rankings or prices. Anything not
// yet available says "coming soon".

import type { Club, HomePage, L, Page, SiteSettings, Sport } from "../lib/types.ts";

// l(english, vietnamese, chinese?): add the third argument to give a string its Chinese (Simplified) version.
const l = (en: string, vi: string, zh?: string): L => (zh ? { en, vi, zh } : { en, vi });

export const settings: SiteSettings = {
  _id: "siteSettings",
  _type: "siteSettings",
  launchMode: "coming-soon",
  searchIndexing: true,
  wizardUrl: "",
  appStoreUrl: "https://apps.apple.com/nz/app/luvallplay/id6840187077",
  playStoreUrl: "",
  bookingUrl: "",
  // Luvallplay's role mailboxes (owner, 1 Dec 2026): support, and the child-safety contact
  // that the child-safety lead and their backup read (docs/plans/store/child-safety-process.md).
  contactEmail: "hello@luvallplay.com",
  safetyEmail: "safety@luvallplay.com",
  companyName: "The GOAT Solution",
  // As published on thegoatsolution.com (read 24 Nov 2026).
  companyAddress: "No. 11, lane 17, Huong Vien street, Dong Mac ward, Hai Ba Trung district, Hanoi, Vietnam 10000",
};

export const sports: Sport[] = [
  ["badminton", "Badminton", "Cầu lông", "live", "羽毛球"],
  ["pickleball", "Pickleball", "Pickleball", "soon", "匹克球"],
  ["tennis", "Tennis", "Quần vợt", "soon", "网球"],
  ["futsal", "Futsal", "Futsal", "soon", "五人制足球"],
  ["netball", "Netball", "Bóng lưới", "soon", "无板篮球"],
  ["volleyball", "Volleyball", "Bóng chuyền", "soon", "排球"],
  ["squash", "Squash", "Bóng quần", "soon", "壁球"],
  ["table-tennis", "Table tennis", "Bóng bàn", "soon", "乒乓球"],
].map(([key, en, vi, status, zh], i) => ({
  _id: `sport.${key}`,
  _type: "sport" as const,
  key,
  name: l(en, vi, zh),
  status: status as "live" | "soon",
  order: i + 1,
}));

export const clubs: Club[] = [
  {
    _id: "club.three-wolves",
    _type: "club",
    slug: "three-wolves",
    name: "Three Wolves Badminton Club",
    sportKey: "badminton",
    city: "Christchurch",
    country: "New Zealand",
    schedule: l("Wednesday and Friday evenings", "Tối thứ Tư và thứ Sáu", "每周三和周五晚上"),
    audience: l("Social play", "Chơi giao lưu", "休闲打球"),
    description: l(
      "The first club on Luvallplay. Social badminton twice a week in Christchurch.",
      "Câu lạc bộ đầu tiên trên Luvallplay. Cầu lông giao lưu hai buổi mỗi tuần tại Christchurch.",
      "Luvallplay 上的第一家俱乐部。在基督城，每周两次休闲羽毛球。",
    ),
    url: "https://threewolvesbadminton.org",
    logo: { url: "/clubs/three-wolves.png", alt: l("Three Wolves Badminton Club logo", "Logo Three Wolves Badminton Club", "Three Wolves Badminton Club 标志") },
  },
];

export const home: HomePage = {
  _id: "homePage",
  _type: "homePage",
  seoTitle: l("Luvallplay: sports club app for sign-ups, memberships and rankings", "Luvallplay: ứng dụng câu lạc bộ thể thao, hội viên, xếp hạng", "Luvallplay：报名、会员和排名一站搞定的体育俱乐部 App"),
  seoDescription: l(
    "Sign-ups, waitlists, memberships and fees for clubs that play every week, in your club’s own colours. Free for founding clubs and for players.",
    "Đăng ký, danh sách chờ, hội viên và thu phí cho các câu lạc bộ chơi hằng tuần, mang màu sắc riêng của câu lạc bộ. Miễn phí cho câu lạc bộ sáng lập và người chơi.",
    "为每周打球的俱乐部准备的报名、候补名单、会员和收费，用你俱乐部自己的颜色。创始俱乐部和球员都可免费使用。",
  ),
  ticker: {
    label: l("On Luvallplay", "Trên Luvallplay", "在 Luvallplay 上"),
    linkLabel: l("Find a club", "Tìm câu lạc bộ", "找俱乐部"),
    items: [
      { _key: "t2", strong: l("Badminton", "Cầu lông", "羽毛球"), rest: l("live now", "đã hoạt động", "已上线") },
      { _key: "t3", strong: l("Pickleball, tennis, futsal and more", "Pickleball, quần vợt, futsal và nhiều môn khác", "匹克球、网球、五人制足球等"), rest: l("coming soon", "sắp ra mắt", "即将推出") },
      { _key: "t5", strong: l("Founding clubs", "Câu lạc bộ sáng lập", "创始俱乐部"), rest: l("the waitlist is open", "đang mở danh sách chờ", "候补名单已开放") },
    ],
  },
  hero: {
    badge: l("Founding clubs use Luvallplay free", "Câu lạc bộ sáng lập dùng Luvallplay miễn phí", "创始俱乐部可免费使用 Luvallplay"),
    title: l("Less admin. More", "Bớt việc sổ sách. Thêm giờ", "少点杂事，多点"),
    titleAccent: l("play.", "ra sân.", "打球。"),
    lead: l(
      "Sign-ups, waitlists, memberships and fees for clubs that play every week. One place to run it all, in your club’s own name and colours.",
      "Đăng ký, danh sách chờ, hội viên và thu phí cho các câu lạc bộ chơi hằng tuần. Một nơi để lo mọi việc, mang tên và màu sắc của chính câu lạc bộ bạn.",
      "为每周打球的俱乐部准备的报名、候补名单、会员和收费。一个地方搞定所有事，用你俱乐部自己的名字和颜色。",
    ),
    primaryCta: l("Start your club", "Mở câu lạc bộ của bạn", "创建你的俱乐部"),
    secondaryCta: l("Book a walkthrough", "Hẹn buổi giới thiệu", "预约演示"),
    playerLine: l("Looking for a game?", "Bạn đang tìm chỗ chơi?", "想找地方打球？"),
    playerCta: l("Find a club near you", "Tìm câu lạc bộ gần bạn", "找找你附近的俱乐部"),
    photos: [
      { _key: "p1", fallbackAlt: l("Illustration: a shuttle in flight", "Minh hoạ: quả cầu lông đang bay", "插图：飞行中的羽毛球") },
      { _key: "p2", fallbackAlt: l("Illustration: a paddle and ball", "Minh hoạ: vợt và bóng", "插图：球拍和球") },
      { _key: "p3", fallbackAlt: l("Illustration: a ball over a net", "Minh hoạ: bóng bay qua lưới", "插图：越过球网的球") },
      { _key: "p4", fallbackAlt: l("Illustration: a court seen from above", "Minh hoạ: sân nhìn từ trên xuống", "插图：俯视的球场") },
    ],
    scoreLabel: l("Demo game", "Trận mẫu", "示例对局"),
    scoreCaption: l("You and a partner", "Bạn và đồng đội", "你和搭档"),
    nextLabel: l("Friday social", "Giao lưu thứ Sáu", "周五休闲场"),
    nextTitle: l("Full", "Đã đủ người", "已满员"),
    nextMeta: l("The waitlist moves up on its own", "Danh sách chờ tự đôn lên", "候补名单会自动递补"),
    paidChip: l("Payment recorded", "Đã ghi nhận thanh toán", "已记录付款"),
  },
  sports: {
    intro: l("Started with badminton. Open to every club that plays regularly.", "Bắt đầu từ cầu lông. Chào đón mọi câu lạc bộ chơi đều đặn.", "从羽毛球开始。欢迎每家定期打球的俱乐部。"),
  },
  features: {
    title: l("Built for the people who run the club.", "Làm ra cho những người điều hành câu lạc bộ.", "为经营俱乐部的人而做。"),
    lead: l(
      "Fewer spreadsheets, fewer reminders in the group chat, less chasing payments. Switch on what your club needs.",
      "Bớt bảng tính, bớt nhắc nhở trong nhóm chat, bớt đi đòi tiền. Bật đúng những gì câu lạc bộ cần.",
      "少点表格，少点群里的提醒，少点催款。需要什么，就打开什么。",
    ),
    items: [
      {
        key: "sessions",
        status: "live",
        title: l("Sessions that fill themselves", "Buổi chơi tự kín chỗ", "自动坐满的场次"),
        body: l(
          "Set the spots once. Members sign up, the waitlist moves up when someone can’t make it, and you know who’s coming.",
          "Đặt số chỗ một lần. Hội viên tự đăng ký, danh sách chờ tự đôn lên khi có người báo bận, và bạn biết ai sẽ đến.",
          "名额只需设置一次。会员自己报名，有人来不了时候补名单自动递补，谁会来你一清二楚。",
        ),
      },
      {
        key: "fees",
        status: "live",
        title: l("Fees, your way", "Thu phí theo cách của bạn", "收费，你说了算"),
        body: l(
          "Free play, cash or bank transfer, or online payments to your club’s own Stripe account. You can change it later.",
          "Chơi miễn phí, tiền mặt hoặc chuyển khoản, hay thanh toán trực tuyến vào tài khoản Stripe riêng của câu lạc bộ. Sau này vẫn đổi được.",
          "免费打球、现金或银行转账，或者把在线付款直接收到你俱乐部自己的 Stripe 账户。以后也可以改。",
        ),
      },
      {
        key: "memberships",
        status: "live",
        title: l("Memberships, no chasing", "Hội viên, không phải đi nhắc", "会员管理，不用追着催"),
        body: l(
          "Members join and renew in the app. Renewals are reminded for you, and you see who has paid at a glance.",
          "Hội viên tham gia và gia hạn ngay trong ứng dụng. Việc gia hạn được nhắc thay bạn, và bạn biết ngay ai đã đóng.",
          "会员在 App 里加入和续费。续费会替你提醒，谁交了费一眼就能看到。",
        ),
      },
      {
        key: "brand",
        status: "live",
        title: l("Your club’s name, not ours", "Tên câu lạc bộ, không phải tên chúng tôi", "用你俱乐部的名字，不是我们的"),
        body: l(
          "Your name, logo and words lead. Pick a tested colour scheme or bring your own, checked for contrast in light and dark.",
          "Tên, logo và cách gọi của bạn luôn đứng trước. Chọn một bộ màu đã kiểm thử hoặc dùng màu riêng, được kiểm tra độ tương phản cả giao diện sáng lẫn tối.",
          "你的名字、标志和用语排在最前。选一套测试过的配色，或用你自己的，浅色和深色下的对比度都检查过。",
        ),
      },
      {
        key: "admin",
        status: "live",
        title: l("One admin area", "Một khu quản trị", "一个管理后台"),
        body: l(
          "Sessions, members, payments and messages for everyone who helps run the club, in English and Vietnamese, with Chinese on the way.",
          "Lịch chơi, hội viên, thanh toán và tin nhắn cho mọi người cùng điều hành câu lạc bộ, bằng tiếng Việt và tiếng Anh, sắp có thêm tiếng Trung.",
          "场次、会员、付款和消息，所有帮忙管理俱乐部的人都能用，有英语和越南语版本，中文版即将推出。",
        ),
      },
      {
        key: "modules",
        status: "live",
        title: l("Add what you need", "Thêm thứ bạn cần", "需要什么就加什么"),
        body: l(
          "Sessions, members and messages are always on. Switch on challenges, rankings or a shop when you’re ready.",
          "Lịch chơi, hội viên và tin nhắn luôn có sẵn. Bật thách đấu, xếp hạng hay cửa hàng khi bạn sẵn sàng.",
          "场次、会员和消息始终开启。准备好了，再开启挑战、排名或商店。",
        ),
      },
    ],
    sessionRows: [
      { _key: "r1", name: l("Wed · Social play", "Thứ Tư · Chơi giao lưu", "周三 · 休闲打球"), meta: l("Evening · spots open", "Buổi tối · còn chỗ", "晚上 · 有名额"), action: l("Open", "Còn chỗ", "有名额") },
      { _key: "r2", name: l("Fri · Social play", "Thứ Sáu · Chơi giao lưu", "周五 · 休闲打球"), meta: l("Evening · waitlist on", "Buổi tối · có danh sách chờ", "晚上 · 有候补名单"), action: l("Full", "Đã đủ", "已满") },
    ],
    feeModes: [
      l("Free play", "Chơi miễn phí", "免费打球"),
      l("Cash or bank transfer", "Tiền mặt hoặc chuyển khoản", "现金或银行转账"),
      l("Online, through Stripe", "Trực tuyến qua Stripe", "在线支付，通过 Stripe"),
    ],
    schemesCaption: l("12 tested colour schemes", "12 bộ màu đã kiểm thử", "12 套测试过的配色"),
  },
  vision: {
    eyebrow: l("Luvallplay Vision", "Luvallplay Vision", "Luvallplay Vision"),
    title: l("Film your game. See every rally.", "Quay trận đấu. Xem lại từng pha bóng.", "拍下你的比赛，回看每个回合。"),
    lead: l(
      "Prop your phone behind the court and play. Vision tracks every shot, trims the waiting, and hands you stats and highlights.",
      "Dựng điện thoại sau sân rồi cứ chơi. Vision theo dõi từng cú đánh, cắt bỏ thời gian chờ, rồi gửi bạn số liệu và những pha hay.",
      "把手机架在球场后面，放心打球。Vision 追踪每一次击球，剪掉等待的时间，把数据和精彩片段交给你。",
    ),
    primaryCta: l("Read about Vision", "Tìm hiểu Vision", "了解 Vision"),
    secondaryCta: l("See how it works", "Xem cách hoạt động", "看看它怎么用"),
    note: l(
      "Vision works for badminton today, at the first club on Luvallplay. More sports and clubs are coming soon.",
      "Hiện Vision dùng cho cầu lông, tại câu lạc bộ đầu tiên trên Luvallplay. Các môn và câu lạc bộ khác sắp có.",
      "目前 Vision 可用于羽毛球，在 Luvallplay 上的第一家俱乐部使用。更多运动和俱乐部即将推出。",
    ),
    figureCaption: l("Illustration: a sample analysis, not a real game", "Minh hoạ: bản phân tích mẫu, không phải trận đấu thật", "插图：示例分析，不是真实比赛"),
    benefits: [
      { _key: "b1", title: l("One phone, no kit", "Một chiếc điện thoại, không cần thiết bị", "一部手机，不用别的设备"), body: l("Film in the app or upload a video you already have.", "Quay ngay trong ứng dụng hoặc tải lên video bạn đã có.", "在 App 里拍摄，或上传你已有的视频。") },
      { _key: "b2", title: l("Every shot tracked", "Theo dõi từng cú đánh", "每次击球都被记录"), body: l("Shot types, placement and rally length, player by player.", "Loại cú đánh, điểm rơi và độ dài pha bóng của từng người chơi.", "球种、落点和回合长度，按球员分别统计。") },
      { _key: "b3", title: l("Rallies, no waiting", "Chỉ còn pha bóng", "只看回合，不用等"), body: l("The breaks between points are cut for you.", "Thời gian nghỉ giữa các điểm được cắt sẵn cho bạn.", "两分之间的间歇已经替你剪掉。") },
      { _key: "b4", title: l("Highlights to keep", "Giữ lại pha hay", "精彩片段，留着慢慢看"), body: l("Your best points, ready to watch again and share.", "Những điểm đẹp nhất, sẵn sàng để xem lại và chia sẻ.", "你打得最漂亮的几分，随时回看和分享。") },
    ],
  },
  how: {
    eyebrow: l("For your members", "Cho hội viên của bạn", "给你的会员"),
    title: l("An app members open every week.", "Ứng dụng hội viên mở mỗi tuần.", "会员每周都会打开的 App。"),
    lead: l(
      "Players use Luvallplay free. They see the next game, book a spot and follow their ranking, so you answer fewer messages.",
      "Người chơi dùng Luvallplay miễn phí. Họ xem buổi chơi tới, giữ chỗ và theo dõi thứ hạng, nên bạn bớt phải trả lời tin nhắn.",
      "球员可免费使用 Luvallplay。他们能看到下一场、预订名额、关注自己的排名，你也就少回很多消息。",
    ),
    steps: [
      { _key: "s1", title: l("Book in two taps", "Giữ chỗ với hai lần chạm", "两下点击就能预订"), body: l("Grab a spot, join the waitlist or say they can’t make it.", "Giữ chỗ, vào danh sách chờ hoặc báo không đến được.", "占一个名额、加入候补名单，或者说一声来不了。") },
      { _key: "s2", title: l("Play, score, climb", "Chơi, ghi điểm, leo hạng", "打球、记分、往上爬"), body: l("A ladder per club and per sport, and challenges in the Arena.", "Bảng xếp hạng theo từng câu lạc bộ và từng môn, cùng thách đấu trong Arena.", "每家俱乐部、每项运动都有自己的天梯，还有竞技场里的挑战。") },
      { _key: "s3", title: l("Bring new players in", "Đón thêm người chơi mới", "带新球员进来"), body: l("Your club can appear in the club finder, so new players can try a casual session.", "Câu lạc bộ có thể xuất hiện trong mục tìm câu lạc bộ, để người mới chơi thử một buổi.", "你的俱乐部可以出现在“找俱乐部”里，新球员能先来试一场临时场次。") },
    ],
    storeNote: l(
      "The iPhone app is on the App Store. The Android app is coming soon; until then Luvallplay runs in your phone’s browser.",
      "Ứng dụng iPhone đã có trên App Store. Ứng dụng Android sắp ra mắt; trong lúc chờ, Luvallplay chạy ngay trên trình duyệt điện thoại.",
      "iPhone App 已在 App Store 上架。Android 版即将推出；在此之前，Luvallplay 可以在手机浏览器里使用。",
    ),
  },
  rankings: {
    eyebrow: l("Rankings", "Xếp hạng", "排名"),
    title: l("Climb the ladder at your level.", "Leo hạng ở đúng trình độ của bạn.", "在你的水平上，一路爬上天梯。"),
    lead: l(
      "Rankings are per club and per sport, so a beginner’s win counts as much as anyone’s.",
      "Xếp hạng tính theo từng câu lạc bộ và từng môn, nên chiến thắng của người mới cũng có giá trị như của bất kỳ ai.",
      "排名按俱乐部和运动分别计算，所以新手赢一场，和任何人赢一场一样算数。",
    ),
    note: l(
      "Illustration: how a club ladder looks. Real ladders belong to each club and its members.",
      "Minh hoạ: hình dáng một bảng xếp hạng. Bảng thật thuộc về từng câu lạc bộ và hội viên.",
      "插图：俱乐部天梯的样子。真实的榜单属于各家俱乐部及其会员。",
    ),
    cta: l("How the ladder works", "Bảng xếp hạng hoạt động thế nào", "天梯是怎么运作的"),
  },
  finder: {
    title: l("Looking for a game?", "Bạn đang tìm chỗ chơi?", "想找地方打球？"),
    lead: l("Pick a sport, type your city and try a casual session first.", "Chọn môn, nhập thành phố và chơi thử một buổi trước.", "选一项运动，输入你所在的城市，先来试一场临时场次。"),
  },
  story: {
    title: l(
      "Our first club is on court.",
      "Câu lạc bộ đầu tiên đã ra sân.",
      "我们的第一家俱乐部已经上场了。",
    ),
    body: l(
      "Three Wolves Badminton Club is the first club that uses Luvallplay. The same tools are opening to every club that plays regularly.",
      "Three Wolves Badminton Club là câu lạc bộ đầu tiên dùng Luvallplay. Những công cụ ấy đang được mở cho mọi câu lạc bộ chơi đều đặn.",
      "Three Wolves Badminton Club 是第一家使用 Luvallplay 的俱乐部。同样的工具正在向每家定期打球的俱乐部开放。",
    ),
    caption: l("Illustration. Real photos arrive with our founding clubs.", "Hình minh hoạ. Ảnh thật sẽ có cùng các câu lạc bộ sáng lập.", "插图。真实照片会随创始俱乐部一起到来。"),
  },
  clubs: {
    eyebrow: l("Founding clubs", "Câu lạc bộ sáng lập", "创始俱乐部"),
    title: l("Start free as a founding club.", "Bắt đầu miễn phí cùng các câu lạc bộ sáng lập.", "作为创始俱乐部，免费开始。"),
    lead: l(
      "We’re inviting clubs from the waitlist in small groups, starting in New Zealand. Founding clubs get every tool at no charge, and notice before anything changes.",
      "Chúng tôi mời các câu lạc bộ từ danh sách chờ theo từng nhóm nhỏ, bắt đầu ở New Zealand. Câu lạc bộ sáng lập có đủ mọi công cụ mà không mất phí, và được báo trước khi có bất kỳ thay đổi nào.",
      "我们会分小批从候补名单中邀请俱乐部，先从新西兰开始。创始俱乐部可免费使用所有工具，有任何变动也会提前通知。",
    ),
    primaryCta: l("Start your club", "Mở câu lạc bộ của bạn", "创建你的俱乐部"),
    secondaryCta: l("Book a walkthrough", "Hẹn buổi giới thiệu", "预约演示"),
    steps: [
      { _key: "c1", title: l("Join the waitlist", "Vào danh sách chờ", "加入候补名单"), body: l("Tell us your sport, your city and how your club plays.", "Cho chúng tôi biết môn, thành phố và cách câu lạc bộ đang chơi.", "告诉我们你的运动、城市，以及俱乐部怎么打球。") },
      { _key: "c2", title: l("Set up together", "Cùng thiết lập", "一起设置"), body: l("Your colours, your sessions, and members moved across from spreadsheets and chats.", "Màu sắc, lịch chơi, và hội viên được chuyển sang từ bảng tính và nhóm chat.", "你的配色、你的场次，还有从表格和群聊里搬过来的会员。") },
      { _key: "c3", title: l("Run your first session", "Chạy buổi chơi đầu tiên", "办好第一场"), body: l("Members sign up in the app. You watch the list fill.", "Hội viên đăng ký trong ứng dụng. Bạn chỉ việc xem danh sách kín dần.", "会员在 App 里报名，你看着名单一点点坐满。") },
    ],
  },
  pricing: {
    players: {
      eyebrow: l("For players", "Cho người chơi", "面向球员"),
      price: l("Free", "Miễn phí", "免费"),
      body: l("Find clubs, book sessions, track your games. Your club sets its own fees.", "Tìm câu lạc bộ, đặt buổi chơi, theo dõi các trận của bạn. Phí chơi do câu lạc bộ tự đặt.", "找俱乐部，预订场次，记录你的比赛。费用由你的俱乐部自己定。"),
      cta: l("Get the Luvallplay app for iPhone", "Tải ứng dụng Luvallplay cho iPhone", "下载 iPhone 版 Luvallplay App"),
    },
    clubs: {
      eyebrow: l("For clubs", "Cho câu lạc bộ", "面向俱乐部"),
      badge: l("Everything included", "Đã gồm mọi thứ", "全部功能都包含"),
      price: l("Free for founding clubs", "Miễn phí cho câu lạc bộ sáng lập", "创始俱乐部免费"),
      body: l("Every tool for your club, with members and organisers included.", "Mọi công cụ cho câu lạc bộ, đã gồm hội viên và người tổ chức.", "俱乐部的全部工具，会员和组织者都包含在内。"),
      note: l(
        "Paid plans come later. Clubs get notice before anything changes.",
        "Các gói trả phí sẽ có sau. Câu lạc bộ được báo trước khi có bất kỳ thay đổi nào.",
        "以后会有付费方案。有任何变动，会提前通知俱乐部。",
      ),
      cta: l("Start your club", "Mở câu lạc bộ của bạn", "创建你的俱乐部"),
    },
  },
};

// --- Inner pages -------------------------------------------------------------

const page = (key: string, title: L, lead: L, seoDescription: L, sections: [L, L, L[]?, string?][]): Page => ({
  _id: `page.${key}`,
  _type: "page",
  key,
  title,
  lead,
  seoTitle: l(`${title.en} · Luvallplay`, `${title.vi} · Luvallplay`, title.zh ? `${title.zh} · Luvallplay` : undefined),
  seoDescription,
  sections: sections.map(([heading, body, bullets, art], i) => ({ _key: `s${i + 1}`, heading, body, ...(bullets ? { bullets } : {}), ...(art ? { art } : {}) })),
});

export const pages: Page[] = [
  page(
    "vision",
    l("Vision: film your game, see every rally", "Vision: quay trận đấu, xem lại từng pha bóng", "Vision：拍下你的比赛，回看每个回合"),
    l(
      "Vision turns a phone video of your game into stats and highlights. It works for badminton today, at the first club on Luvallplay.",
      "Vision biến video quay bằng điện thoại thành số liệu và những pha bóng hay. Hiện Vision dùng cho cầu lông, tại câu lạc bộ đầu tiên trên Luvallplay.",
      "Vision 能把手机拍的比赛视频变成数据和精彩片段。目前可用于羽毛球，在 Luvallplay 上的第一家俱乐部使用。",
    ),
    l(
      "Luvallplay Vision analyses a phone video of your badminton game: players, shots, rallies and highlights. More sports are coming soon.",
      "Luvallplay Vision phân tích video cầu lông quay bằng điện thoại: người chơi, cú đánh, pha bóng và khoảnh khắc đẹp. Các môn khác sắp có.",
      "Luvallplay Vision 分析你用手机拍的羽毛球比赛视频：球员、击球、回合和精彩片段。更多运动即将推出。",
    ),
    [
      [
        l("How it works", "Cách hoạt động", "它是怎么运作的"),
        l(
          "You film from behind the court, or upload a video you already have. Vision finds the court lines, follows each player and the shuttle, and splits the video into rallies.",
          "Bạn quay từ phía sau sân, hoặc tải lên video đã có. Vision nhận ra vạch sân, theo dõi từng người chơi và quả cầu, rồi chia video thành từng pha bóng.",
          "你从球场后面拍，或上传已有的视频。Vision 会识别球场线，跟踪每位球员和羽毛球，并把视频切成一个个回合。",
        ),
        [
          l("Prop your phone behind the baseline, high enough to see the whole court.", "Dựng điện thoại sau vạch cuối sân, đủ cao để thấy trọn sân.", "把手机架在底线后面，高度要能看到整个球场。"),
          l("Play your game as usual.", "Chơi trận của bạn như bình thường.", "照常打你的比赛。"),
          l("Open the result: rallies without the waiting, shot counts, and your best points.", "Mở kết quả: các pha bóng đã bỏ thời gian chờ, số cú đánh và những điểm đẹp nhất.", "打开结果：没有等待的回合、击球次数，以及你最精彩的几分。"),
        ],
      ],
      [
        l("What you get", "Bạn nhận được gì", "你能得到什么"),
        l(
          "A clearer picture of how you play, without anyone keeping notes at the side of the court.",
          "Một cái nhìn rõ hơn về lối chơi của bạn mà không cần ai ngồi ghi chép bên sân.",
          "更清楚地看到自己怎么打球，不用有人在场边做记录。",
        ),
        [
          l("Shot types: clears, drops, smashes and net shots.", "Loại cú đánh: phông, bỏ nhỏ, đập và đánh lưới.", "球种：高远球、吊球、杀球和网前球。"),
          l("Where you played from on the court.", "Bạn đã đánh từ những vị trí nào trên sân.", "你在球场上从哪些位置击球。"),
          l("Rally lengths, and the longest rally of the game.", "Độ dài các pha bóng và pha dài nhất trận.", "回合长度，以及整场最长的回合。"),
          l("Highlights you can watch again.", "Những pha hay để xem lại.", "可以反复回看的精彩片段。"),
        ],
      ],
      [
        l("Who can use it today", "Hiện ai dùng được", "现在谁能用"),
        l(
      "Vision is real and in use, but it is early. Today it analyses badminton only, and it is open to members of the first club on Luvallplay. Other sports and other clubs are coming soon. Leave your email and we’ll tell you when it opens up.",
      "Vision là thật và đang được dùng, nhưng mới ở giai đoạn đầu. Hiện Vision chỉ phân tích cầu lông và dành cho hội viên của câu lạc bộ đầu tiên trên Luvallplay. Các môn và câu lạc bộ khác sắp có. Để lại email, chúng tôi sẽ báo khi Vision mở rộng.",
      "Vision 是真实可用的，但还处在早期。目前只分析羽毛球，并且只向 Luvallplay 上第一家俱乐部的会员开放。其他运动和其他俱乐部即将推出。留下你的邮箱，开放时我们会告诉你。",
    ),
      ],
      [
        l("Your video stays yours", "Video vẫn là của bạn", "你的视频仍然是你的"),
        l(
          "A video is analysed for the player who uploaded it. Luvallplay doesn’t use your game to advertise to you and doesn’t sell it to anyone.",
          "Video được phân tích cho chính người tải lên. Luvallplay không dùng trận đấu của bạn để quảng cáo và không bán cho ai.",
          "视频只为上传它的球员分析。Luvallplay 不会用你的比赛向你投放广告，也不会卖给任何人。",
        ),
      ],
    ],
  ),
  page(
    "for-clubs",
    l("For clubs: less admin, more play", "Cho câu lạc bộ: bớt sổ sách, thêm giờ ra sân", "面向俱乐部：少点杂事，多点打球"),
    l(
      "Luvallplay is one place to run your club: sessions and waitlists, members, fees, messages and your own brand. These tools already run every week at the first club on Luvallplay. Founding clubs use them free, and the waitlist is open.",
      "Luvallplay là một nơi để điều hành câu lạc bộ: buổi chơi và danh sách chờ, hội viên, thu phí, tin nhắn và thương hiệu riêng. Những công cụ này đã chạy hằng tuần tại câu lạc bộ đầu tiên trên Luvallplay. Câu lạc bộ sáng lập dùng miễn phí, và danh sách chờ đang mở.",
      "Luvallplay 是经营俱乐部的一个地方：场次和候补名单、会员、收费、消息，还有你自己的品牌。这些工具每周都在 Luvallplay 上的第一家俱乐部使用。创始俱乐部可免费使用，候补名单已开放。",
    ),
    l(
      "What Luvallplay does for club organisers: an admin home, sessions and waitlists, members and roles, three ways to handle fees, your own brand and modules.",
      "Luvallplay giúp gì cho người tổ chức: trang quản trị, buổi chơi và danh sách chờ, hội viên và vai trò, ba cách thu phí, thương hiệu riêng và mô-đun.",
      "Luvallplay 为俱乐部组织者做什么：管理首页、场次和候补名单、会员和角色、三种收费方式、你自己的品牌和功能模块。",
    ),
    [
      [
        l("Your admin home", "Trang quản trị của bạn", "你的管理首页"),
        l(
          "The first page an organiser sees answers three questions: what’s next, what needs me, and what do I usually do.",
          "Trang đầu tiên người tổ chức nhìn thấy trả lời ba câu hỏi: buổi tới là gì, việc gì cần tôi, và tôi hay làm gì.",
          "组织者看到的第一页回答三个问题：接下来是什么，什么需要我处理，我平时都做什么。",
        ),
        [
          l("Next play day: who’s signed up, spots left and the waitlist.", "Buổi chơi tới: ai đã đăng ký, còn bao nhiêu chỗ và danh sách chờ.", "下一个打球日：谁已报名、剩余名额和候补名单。"),
          l("Needs attention: unread messages, failed payments, disputed scores, shop orders and photos to check.", "Cần xử lý: tin nhắn chưa đọc, thanh toán lỗi, tỉ số bị khiếu nại, đơn hàng và ảnh cần duyệt.", "需要处理：未读消息、付款失败、有异议的比分、商店订单和待审核的照片。"),
          l("Quick actions: add a player to a day, add a member, message a player, record an expense.", "Lối tắt: thêm người chơi vào một buổi, thêm hội viên, nhắn cho người chơi, ghi một khoản chi.", "快捷操作：把球员加到某一天、添加会员、给球员发消息、记录一笔支出。"),
        ],
        "admin",
      ],
      [
        l("Sessions and sign-ups", "Buổi chơi và đăng ký", "场次和报名"),
        l(
          "Set your regular days once. Capacity follows the courts you’ve booked, and the list looks after itself.",
          "Đặt lịch chơi cố định một lần. Số chỗ theo số sân bạn đã đặt, và danh sách tự vận hành.",
          "固定的打球日只需设置一次。名额随你订的场地数量变化，名单自己运转。",
        ),
        [
          l("A waitlist that moves up when someone says they can’t make it.", "Danh sách chờ tự đôn lên khi có người báo không đến được.", "有人说来不了时，候补名单自动递补。"),
          l("Open or close sign-ups, pause a weekday, or add a one-off day.", "Mở hoặc đóng đăng ký, tạm dừng một ngày trong tuần, hoặc thêm một buổi riêng.", "开放或关闭报名，暂停某个工作日，或加一个一次性的打球日。"),
          l("A roster for each day, with attendance.", "Danh sách từng buổi, kèm điểm danh.", "每个打球日的名单，附出勤记录。"),
        ],
        "sessions",
      ],
      [
        l("Members and organisers", "Hội viên và người tổ chức", "会员和组织者"),
        l(
          "Your club decides who plays. Approve people who ask to join, keep details up to date, and message members from one inbox.",
          "Câu lạc bộ quyết định ai được chơi. Duyệt người xin tham gia, cập nhật thông tin, và nhắn cho hội viên từ một hộp thư.",
          "谁来打球，由你的俱乐部决定。批准申请加入的人，保持资料最新，并在一个收件箱里给会员发消息。",
        ),
        [
          l("Each organiser sees what their role needs. A coach sees the play pages, not the money.", "Mỗi người tổ chức thấy đúng phần vai trò của mình. Huấn luyện viên thấy các trang buổi chơi, không thấy phần tiền.", "每位组织者只看到自己角色需要的内容。教练能看到打球相关的页面，看不到钱的部分。"),
          l("Members sign in with an email code. No passwords to forget.", "Hội viên đăng nhập bằng mã gửi qua email. Không có mật khẩu để quên.", "会员用邮箱验证码登录。没有要忘记的密码。"),
        ],
        "members",
      ],
      [
        l("Three ways to handle fees", "Ba cách xử lý phí", "三种收费方式"),
        l(
          "When you set up your club you’ll choose how it charges. You can change your mind later.",
          "Khi lập câu lạc bộ, bạn sẽ chọn cách thu phí. Sau này vẫn đổi được.",
          "设置俱乐部时，你来选择怎么收费。以后也可以改主意。",
        ),
        [
          l("Free play: no prices anywhere. People just turn up.", "Chơi miễn phí: không có giá nào cả. Mọi người cứ đến chơi.", "免费打球：哪里都没有价格，来了就打。"),
          l("Cash or bank transfer: you record who has paid.", "Tiền mặt hoặc chuyển khoản: bạn ghi nhận ai đã đóng.", "现金或银行转账：由你记录谁已付款。"),
          l("Online payments: for incorporated clubs with their own Stripe account. Planned for New Zealand and Australia first.", "Thanh toán trực tuyến: cho câu lạc bộ có tư cách pháp nhân và tài khoản Stripe riêng. Dự kiến mở trước ở New Zealand và Úc.", "在线付款：适合有法人资格、并有自己 Stripe 账户的俱乐部。计划先在新西兰和澳大利亚推出。"),
        ],
        "fees",
      ],
      [
        l("Money, kept tidy", "Tiền bạc, gọn gàng", "账目，井井有条"),
        l(
          "For clubs that charge, the treasurer gets a ledger instead of a spreadsheet. Your club’s money stays with your club.",
          "Với câu lạc bộ có thu phí, thủ quỹ có sổ thu chi thay cho bảng tính. Tiền của câu lạc bộ vẫn ở lại với câu lạc bộ.",
          "对收费的俱乐部，财务可以用账本代替表格。俱乐部的钱仍然留在俱乐部。",
        ),
        [
          l("Income and expenses in one ledger, with receipts.", "Thu và chi trong một sổ, kèm biên lai.", "收入和支出在一本账里，并附收据。"),
          l("Bank lines matched to payments.", "Các dòng sao kê ngân hàng được đối chiếu với khoản thanh toán.", "银行流水与付款一一对应。"),
          l("A report ready for your annual meeting.", "Báo cáo sẵn sàng cho cuộc họp thường niên.", "为年度大会准备好的报告。"),
        ],
        "money",
      ],
      [
        l("Make it yours", "Mang dấu ấn riêng", "打上你的印记"),
        l(
          "Your club’s name, logo and words lead. Pick one of 12 tested colour schemes, or bring your own logo, fonts and colours. Luvallplay checks the contrast so everyone can read it, in light and dark. Everything works in English and Vietnamese.",
          "Tên, logo và cách gọi của câu lạc bộ luôn đứng trước. Chọn một trong 12 bộ màu đã kiểm thử, hoặc dùng logo, phông chữ và màu riêng. Luvallplay kiểm tra độ tương phản để ai cũng đọc được, cả giao diện sáng lẫn tối. Mọi thứ đều có tiếng Việt và tiếng Anh.",
          "你俱乐部的名字、标志和用语排在最前。从 12 套测试过的配色里选一套，或带上你自己的标志、字体和颜色。Luvallplay 会检查对比度，让每个人在浅色和深色下都看得清。一切都有英语和越南语版本。",
        ),
        undefined,
        "brand",
      ],
      [
        l("Add what you need", "Thêm thứ bạn cần", "需要什么就加什么"),
        l(
          "Play days, members, messages, a simple club page and settings are always included. Everything else is a module you switch on when your club is ready, and switching one off hides it without deleting anything.",
          "Buổi chơi, hội viên, tin nhắn, một trang câu lạc bộ đơn giản và phần cài đặt luôn có sẵn. Mọi thứ khác là mô-đun bạn bật khi câu lạc bộ sẵn sàng, và tắt một mô-đun chỉ ẩn nó đi chứ không xoá gì cả.",
          "打球日、会员、消息、一个简单的俱乐部页面和设置始终包含在内。其他一切都是功能模块，俱乐部准备好了再开启；关闭一个模块只是把它隐藏，不会删除任何东西。",
        ),
        [
          l("For sessions: casual play, a court board and round robins.", "Cho buổi chơi: chơi lẻ, bảng xoay sân và thi đấu vòng tròn.", "场次方面：临时场次、球场看板和循环赛。"),
          l("For money: memberships, payments to check, finance reports and a shop.", "Cho tài chính: hội viên trả phí, thanh toán cần kiểm tra, báo cáo tài chính và cửa hàng.", "钱的方面：会员方案、待核对付款、财务报告和商店。"),
          l("For players: the Arena with challenges and a ladder, and a photo gallery.", "Cho người chơi: Arena với thách đấu và bảng xếp hạng, cùng thư viện ảnh.", "球员方面：竞技场里的挑战和天梯，还有相册。"),
        ],
        "modules",
      ],
      [
        l("Getting started", "Bắt đầu thế nào", "如何开始"),
        l(
          "Founding clubs set up with us. The plan is a short setup: your club and sport, your look, how you charge, which modules you want, then inviting your organisers and bringing your members across from a spreadsheet.",
          "Câu lạc bộ sáng lập được chúng tôi cùng thiết lập. Dự kiến việc thiết lập rất ngắn: câu lạc bộ và môn chơi, giao diện, cách thu phí, các mô-đun bạn muốn, rồi mời người tổ chức và chuyển hội viên sang từ bảng tính.",
          "创始俱乐部与我们一起设置。计划是一个简短的设置流程：你的俱乐部和运动、外观、怎么收费、想要哪些功能模块，然后邀请你的组织者，并把会员从表格里迁过来。",
        ),
        undefined,
        "start",
      ],
      [
        l("Where we are", "Chúng tôi đang ở đâu", "我们目前的进度"),
        l(
          "Luvallplay isn’t open to new clubs yet. Join the waitlist and we’ll invite founding clubs in small groups, starting in New Zealand. Founding clubs use Luvallplay free. Paid plans come later, and you’ll get notice before anything changes.",
          "Luvallplay chưa mở cho câu lạc bộ mới. Hãy vào danh sách chờ, chúng tôi sẽ mời các câu lạc bộ sáng lập theo từng nhóm nhỏ, bắt đầu ở New Zealand. Câu lạc bộ sáng lập dùng Luvallplay miễn phí. Các gói trả phí sẽ có sau, và bạn được báo trước khi có thay đổi.",
          "Luvallplay 目前还没有向新俱乐部开放。加入候补名单，我们会分小批邀请创始俱乐部，先从新西兰开始。创始俱乐部可免费使用 Luvallplay。以后会有付费方案，有任何变动都会提前通知你。",
        ),
        undefined,
        "where",
      ],
    ],
  ),
  page(
    "find-a-club",
    l("Find a club", "Tìm câu lạc bộ", "找俱乐部"),
    l(
      "Clubs on Luvallplay, by sport and city. The list is short today and grows as founding clubs join.",
      "Các câu lạc bộ trên Luvallplay theo môn và thành phố. Danh sách hôm nay còn ngắn và sẽ dài thêm khi các câu lạc bộ sáng lập tham gia.",
      "Luvallplay 上的俱乐部，按运动和城市查找。目前名单不长，随着创始俱乐部加入会越来越多。",
    ),
    l(
      "Find a sports club on Luvallplay by sport and city, and book a casual session before you join.",
      "Tìm câu lạc bộ thể thao trên Luvallplay theo môn và thành phố, rồi đặt một buổi chơi thử trước khi tham gia.",
      "在 Luvallplay 上按运动和城市找体育俱乐部，加入前先预订一场临时场次。",
    ),
    [
      [
        l("Don’t see your club?", "Chưa thấy câu lạc bộ của bạn?", "没看到你的俱乐部？"),
        l(
          "Tell us about a club you’d like to see here. We’ll get in touch with the organiser, and we won’t list any club without its say-so.",
          "Hãy cho chúng tôi biết câu lạc bộ bạn muốn thấy ở đây. Chúng tôi sẽ liên hệ người tổ chức, và không đưa câu lạc bộ nào lên khi chưa được đồng ý.",
          "告诉我们你想在这里看到的俱乐部。我们会联系组织者，没有对方同意，不会列出任何俱乐部。",
        ),
      ],
    ],
  ),
  page(
    "pricing",
    l("Pricing", "Chi phí", "费用"),
    l(
      "Players use Luvallplay free. Founding clubs use it free too. There are no price lists to compare.",
      "Người chơi dùng Luvallplay miễn phí. Câu lạc bộ sáng lập cũng vậy. Không có bảng giá nào để so sánh.",
      "球员可免费使用 Luvallplay，创始俱乐部也一样免费。没有价目表可比。",
    ),
    l(
      "Luvallplay is free for players and free for founding clubs. Paid plans come later, with notice before any change.",
      "Luvallplay miễn phí cho người chơi và cho câu lạc bộ sáng lập. Các gói trả phí sẽ có sau và được báo trước.",
      "Luvallplay 对球员免费，对创始俱乐部也免费。以后会有付费方案，有任何变动都会提前通知。",
    ),
    [
      [
        l("What “free for founding clubs” means", "“Miễn phí cho câu lạc bộ sáng lập” nghĩa là gì", "“创始俱乐部免费”是什么意思"),
        l(
          "Founding clubs are the first clubs we invite from the waitlist. They get every tool, with members and organisers included, at no charge. Paid plans will come later. Before anything changes for your club you’ll hear from us, with time to decide.",
          "Câu lạc bộ sáng lập là những câu lạc bộ đầu tiên được mời từ danh sách chờ. Họ có đủ mọi công cụ, gồm cả hội viên và người tổ chức, mà không mất phí. Các gói trả phí sẽ có sau. Trước khi có thay đổi nào với câu lạc bộ của bạn, chúng tôi sẽ báo và để bạn đủ thời gian quyết định.",
          "创始俱乐部是我们从候补名单中最先邀请的俱乐部。他们可免费使用所有工具，会员和组织者都包含在内。以后会有付费方案。你的俱乐部有任何变动之前，我们会先告诉你，并留出时间让你决定。",
        ),
      ],
      [
        l("Your club’s own fees", "Phí riêng của câu lạc bộ", "你俱乐部自己的费用"),
        l(
          "What your club charges its members is up to your club. Luvallplay doesn’t set it. If your club takes online payments, its payment provider charges its usual card fees.",
          "Câu lạc bộ thu của hội viên bao nhiêu là do câu lạc bộ quyết định, Luvallplay không đặt mức phí đó. Nếu câu lạc bộ nhận thanh toán trực tuyến, đơn vị thanh toán sẽ tính phí thẻ thông thường của họ.",
          "俱乐部向会员收多少，由你的俱乐部决定，Luvallplay 不设定。如果你的俱乐部收在线付款，支付服务商会收取其通常的刷卡手续费。",
        ),
      ],
      [
        l("Clubs that play for free", "Câu lạc bộ chơi miễn phí", "完全免费打球的俱乐部"),
        l(
          "Some clubs never charge anything. In free-play mode there isn’t a single price on screen, and no payment account is needed.",
          "Có những câu lạc bộ không thu đồng nào. Ở chế độ chơi miễn phí, màn hình không hiện bất kỳ giá nào và cũng không cần tài khoản thanh toán.",
          "有些俱乐部从不收费。在免费打球模式下，屏幕上看不到任何价格，也不需要付款账户。",
        ),
      ],
    ],
  ),
  page(
    "about",
    l("About Luvallplay", "Về Luvallplay", "关于 Luvallplay"),
    l(
      "“Love all, play.” is the call that starts a game. Everyone equal at 0–0, everyone welcome.",
      "“Love all, play.” là tiếng hô mở đầu một trận đấu: 0–0, bắt đầu. Ai cũng ngang nhau, ai cũng được chào đón.",
      "“Love all, play.”是比赛开始时的口令：0–0，人人平等，人人欢迎。",
    ),
    l(
      "Luvallplay is a platform for sports clubs and their players: sessions, sign-ups, memberships, challenges and rankings, in English and Vietnamese, with Chinese in progress.",
      "Luvallplay là nền tảng cho câu lạc bộ thể thao và người chơi: lịch chơi, đăng ký, hội viên, thách đấu và xếp hạng, bằng tiếng Việt và tiếng Anh, tiếng Trung đang hoàn thiện.",
      "Luvallplay 是为体育俱乐部和球员打造的平台：场次、报名、会员、挑战和排名，有英语和越南语版本，中文版完善中。",
    ),
    [
      [
        l(
      "What it does",
      "Luvallplay làm gì",
      "它做什么",
    ),
        l(
      "Luvallplay answers the weekly question every organiser knows: who’s in, who has paid, and who’s on which court. Players book a spot, clubs fill their sessions, and everyone keeps score.",
      "Luvallplay trả lời câu hỏi hằng tuần mà người tổ chức nào cũng quen: ai đi, ai đã đóng tiền, ai đánh sân nào. Người chơi giữ chỗ, câu lạc bộ xếp đủ người, và ai cũng ghi được điểm.",
      "Luvallplay 回答每位组织者每周都会问的那个问题：谁来、谁交了钱、谁在哪块场。球员预订名额，俱乐部把场次坐满，大家都能记分。",
    ),
      ],
      [
        l("Where it’s going", "Hướng đi", "未来的方向"),
        l(
          "The same tools suit any club that plays regularly, whatever the sport. Badminton is live. Pickleball, tennis, futsal, netball, volleyball, squash and table tennis are coming soon, along with the Android app, social features and a marketplace.",
          "Những công cụ ấy hợp với mọi câu lạc bộ chơi đều đặn, bất kể môn nào. Cầu lông đã hoạt động. Pickleball, quần vợt, futsal, bóng lưới, bóng chuyền, bóng quần và bóng bàn sắp có, cùng với ứng dụng Android, tính năng kết nối và chợ đồ thể thao.",
          "同样的工具适合任何定期打球的俱乐部，不管哪项运动。羽毛球已上线。匹克球、网球、五人制足球、无板篮球、排球、壁球和乒乓球即将推出，还有 Android App、社交功能和市场。",
        ),
      ],
      [
        l("What we care about", "Điều chúng tôi coi trọng", "我们在意什么"),
        l("A few promises we build by.", "Vài lời hứa chúng tôi theo khi xây dựng.", "我们做产品时的几个承诺。"),
        [
          l("Your club comes first: its name, colours and words lead.", "Câu lạc bộ đứng trước: tên, màu sắc và cách gọi của câu lạc bộ luôn dẫn đầu.", "俱乐部第一：它的名字、颜色和用语排在最前。"),
          l("Everyone is welcome, at every level.", "Ai cũng được chào đón, ở mọi trình độ.", "人人欢迎，不分水平。"),
          l("English and Vietnamese, written with the same care, and Chinese on the way.", "Tiếng Việt và tiếng Anh được viết kỹ lưỡng như nhau, sắp có thêm tiếng Trung.", "英语和越南语同样用心撰写，中文版即将推出。"),
          l("No tracking cookies and no ads on this site.", "Trang này không có cookie theo dõi và không có quảng cáo.", "本网站没有跟踪 Cookie，也没有广告。"),
        ],
      ],
      [
        l("Who’s behind it", "Ai đứng sau", "幕后是谁"),
        l(
      "Luvallplay is a product of The GOAT Solution. Its first club is Three Wolves Badminton Club.",
      "Luvallplay là sản phẩm của The GOAT Solution. Câu lạc bộ đầu tiên là Three Wolves Badminton Club.",
      "Luvallplay 是 The GOAT Solution 的产品。第一家俱乐部是 Three Wolves Badminton Club。",
    ),
      ],
    ],
  ),
  page(
    "availability",
    l("What’s live", "Đã có gì", "已上线功能"),
    l(
      "What you can use on Luvallplay today, what is in early use at the first club, and what is still coming. The iPhone app is on the App Store, and the Android app is coming to Google Play; until then Luvallplay runs in your phone’s browser.",
      "Những gì bạn dùng được trên Luvallplay hôm nay, những gì đang dùng thử tại câu lạc bộ đầu tiên và những gì sắp có. Ứng dụng iPhone đã có trên App Store, ứng dụng Android sắp có trên Google Play; trong lúc chờ, Luvallplay chạy ngay trên trình duyệt điện thoại.",
      "今天你能用的功能、第一家俱乐部正在早期使用的功能，以及还在路上的功能。iPhone App 已在 App Store 上架，Android 版即将登陆 Google Play；在此之前，Luvallplay 可以在手机浏览器里使用。",
    ),
    l(
      "What is available on Luvallplay today, what is in early use, and what is coming soon, kept current as features ship.",
      "Những gì đã có trên Luvallplay hôm nay, những gì đang dùng thử và những gì sắp ra mắt, được cập nhật khi có tính năng mới.",
      "Luvallplay 目前有哪些功能可用、哪些在早期使用、哪些即将推出，随功能上线持续更新。",
    ),
    [],
  ),
  page(
    "help",
    l("Help centre", "Trung tâm trợ giúp", "帮助中心"),
    l(
      "Short, practical guides for organisers and players.",
      "Những hướng dẫn ngắn gọn, thiết thực cho người tổ chức và người chơi.",
      "写给组织者和球员的简短实用指南。",
    ),
    l(
      "Guides for club organisers and players on Luvallplay: starting a club, running sessions, bookings, challenges, Vision and privacy.",
      "Hướng dẫn cho người tổ chức và người chơi trên Luvallplay: lập câu lạc bộ, tổ chức buổi chơi, đặt chỗ, thách đấu, Vision và quyền riêng tư.",
      "面向 Luvallplay 上的俱乐部组织者和球员的指南：创建俱乐部、安排场次、预订、挑战、Vision 和隐私。",
    ),
    [],
  ),
  page(
    "contact",
    l("Contact us", "Liên hệ", "联系我们"),
    l(
      "A question, an idea or a problem with this site? Write to us. A person reads every message.",
      "Bạn có câu hỏi, ý tưởng hay gặp trục trặc với trang này? Hãy viết cho chúng tôi. Mọi tin nhắn đều có người đọc.",
      "对本站有问题、想法或遇到故障？写信给我们吧，每条消息都有真人阅读。",
    ),
    l("Get in touch with the Luvallplay team: questions, ideas, or a problem with this site.", "Liên hệ với đội ngũ Luvallplay: câu hỏi, ý tưởng hoặc trục trặc với trang này.", "联系 Luvallplay 团队：问题、想法，或本站出现的问题。"),
    [],
  ),
  page(
    "waitlist",
    l("Start your club", "Mở câu lạc bộ của bạn", "创建你的俱乐部"),
    l(
      "Luvallplay opens to founding clubs in small groups. Join the waitlist and we’ll write when there’s a place for your club. Players are welcome too.",
      "Luvallplay mở cho các câu lạc bộ sáng lập theo từng nhóm nhỏ. Hãy vào danh sách chờ, chúng tôi sẽ viết cho bạn khi có chỗ cho câu lạc bộ. Người chơi cũng được chào đón.",
      "Luvallplay 分小批向创始俱乐部开放。加入候补名单，有名额时我们会写信给你。也欢迎球员加入。",
    ),
    l("Join the Luvallplay waitlist for founding clubs and players.", "Vào danh sách chờ của Luvallplay dành cho câu lạc bộ sáng lập và người chơi.", "加入 Luvallplay 候补名单，面向创始俱乐部和球员。"),
    [],
  ),
  page(
    "walkthrough",
    l("Book a walkthrough", "Hẹn buổi giới thiệu", "预约演示"),
    l(
      "See Luvallplay with someone from the team, on a call, in English or Vietnamese. Tell us a little about your club and we’ll suggest a time.",
      "Xem Luvallplay cùng một thành viên trong đội qua cuộc gọi, bằng tiếng Việt hoặc tiếng Anh. Kể đôi chút về câu lạc bộ và chúng tôi sẽ đề xuất thời gian.",
      "和团队成员通过通话一起看看 Luvallplay，英语或越南语均可。简单介绍一下你的俱乐部，我们会建议一个时间。",
    ),
    l("Ask for a walkthrough of Luvallplay for your club.", "Đăng ký một buổi giới thiệu Luvallplay cho câu lạc bộ của bạn.", "为你的俱乐部预约 Luvallplay 演示。"),
    [],
  ),
  page(
    "invite-a-club",
    l("Invite a club", "Mời một câu lạc bộ", "邀请一家俱乐部"),
    l(
      "Know a club that should be here? Tell us which one. We’ll contact the organiser and mention you only if you want us to.",
      "Bạn biết một câu lạc bộ nên có mặt ở đây? Hãy cho chúng tôi biết. Chúng tôi sẽ liên hệ người tổ chức và chỉ nhắc đến bạn nếu bạn muốn.",
      "知道哪家俱乐部应该加入吗？告诉我们是哪一家。我们会联系组织者，只有你同意时才会提到你。",
    ),
    l("Suggest a sports club you would like to see on Luvallplay. We contact the organiser.", "Giới thiệu một câu lạc bộ thể thao bạn muốn thấy trên Luvallplay. Chúng tôi sẽ liên hệ người tổ chức.", "推荐一家你想在 Luvallplay 上看到的体育俱乐部，我们会联系组织者。"),
    [],
  ),
  page(
    "security",
    l("Security and encryption at Luvallplay", "Bảo mật và mã hóa tại Luvallplay", "Luvallplay 的安全与加密"),
    l(
      "Your club’s members, their phone numbers and their children’s details are protected by encryption, careful sign-in and short retention. Here is what we have built, in plain words.",
      "Thành viên câu lạc bộ, số điện thoại và thông tin của trẻ em được bảo vệ bằng mã hóa, đăng nhập cẩn trọng và thời hạn lưu giữ ngắn. Đây là những gì chúng tôi đã xây dựng, nói bằng lời giản dị.",
      "你俱乐部的会员、他们的手机号码和孩子的资料，都由加密、谨慎的登录和较短的保存期来保护。下面用平实的话说明我们做了什么。",
    ),
    l(
      "How Luvallplay protects data: encrypted connections, AES-256 encryption of sensitive details, hashed sign-in codes and sessions, Sign in with Apple, and no tracking cookies.",
      "Cách Luvallplay bảo vệ dữ liệu: kết nối được mã hóa, mã hóa AES-256 cho thông tin nhạy cảm, mã đăng nhập và phiên được băm, Đăng nhập bằng Apple và không cookie theo dõi.",
      "Luvallplay 如何保护数据：加密连接、敏感信息使用 AES-256 加密、登录验证码和会话经过哈希处理、使用 Apple 登录，且没有跟踪 Cookie。",
    ),
    [
      [
        l("Encrypted in transit", "Mã hóa khi truyền", "传输加密"),
        l(
          "Every connection to the Luvallplay website, app and API uses HTTPS (TLS). The website tells browsers to use HTTPS only (HSTS), and it limits what a page may load (a Content Security Policy), so a page can’t quietly pull in code from elsewhere.",
          "Mọi kết nối tới website, ứng dụng và API của Luvallplay đều dùng HTTPS (TLS). Website yêu cầu trình duyệt chỉ dùng HTTPS (HSTS) và giới hạn những gì một trang được tải (Content Security Policy), nên trang không thể âm thầm nạp mã từ nơi khác.",
          "与 Luvallplay 网站、App 和 API 的每一个连接都使用 HTTPS（TLS）。网站要求浏览器只使用 HTTPS（HSTS），并限制页面可以加载的内容（内容安全策略，Content Security Policy），所以页面无法悄悄从别处引入代码。",
        ),
        [
          l("HTTPS only, with HSTS", "Chỉ dùng HTTPS, kèm HSTS", "仅使用 HTTPS，并启用 HSTS"),
          l("A Content Security Policy on every page", "Content Security Policy trên mọi trang", "每个页面都有内容安全策略（Content Security Policy）"),
          l("No third-party advertising or tracking scripts", "Không có mã quảng cáo hay theo dõi của bên thứ ba", "没有第三方广告或跟踪脚本"),
        ],
      ],
      [
        l("Encrypted at rest, one key per purpose", "Mã hóa khi lưu, mỗi mục đích một khóa", "存储加密，每种用途一把密钥"),
        l(
          "The most sensitive details are sealed with AES-256-GCM before they reach the database. Each value gets its own fresh data key, which is wrapped by a separate key for that purpose, and the seal is tied to the club, person or device it belongs to. A leak of one key opens nothing else.",
          "Những thông tin nhạy cảm nhất được niêm phong bằng AES-256-GCM trước khi vào cơ sở dữ liệu. Mỗi giá trị có một khóa dữ liệu mới riêng, được bọc bởi một khóa tách biệt cho từng mục đích, và lớp niêm phong gắn với câu lạc bộ, người hoặc thiết bị mà nó thuộc về. Lộ một khóa không mở được gì khác.",
          "最敏感的信息在进入数据库之前，会用 AES-256-GCM 封存。每个值都有自己全新的数据密钥，由该用途专属的另一把密钥包裹，封存还与它所属的俱乐部、个人或设备绑定。一把密钥泄露，也打不开任何其他内容。",
        ),
        [
          l("Phone numbers, with a keyed index so they can still be looked up safely", "Số điện thoại, kèm chỉ mục có khóa để vẫn tra cứu an toàn", "手机号码，附带带密钥的索引，所以仍能安全查找"),
          l("A child’s medical note in Juniors", "Ghi chú y tế của trẻ trong Juniors", "青少年班中孩子的健康备注"),
          l("What a person writes in a report, and child-safety evidence", "Nội dung người dùng viết trong báo cáo và bằng chứng an toàn trẻ em", "用户在举报中写下的内容，以及儿童安全证据"),
          l("Notification addresses and Sign in with Apple tokens", "Địa chỉ nhận thông báo và mã Đăng nhập bằng Apple", "通知地址和使用 Apple 登录的令牌"),
        ],
      ],
      [
        l("Careful sign-in", "Đăng nhập cẩn trọng", "谨慎的登录"),
        l(
          "There is no password to steal or reuse. You sign in with a six-digit code sent to your email, or with Sign in with Apple. Codes are stored only as a keyed hash, last 10 minutes and allow five tries. Your session token lives in a protected cookie and is stored only as a hash, so a copy of the database can’t be used to sign in as you.",
          "Không có mật khẩu để bị đánh cắp hay dùng lại. Bạn đăng nhập bằng mã sáu chữ số gửi qua email hoặc bằng Đăng nhập bằng Apple. Mã chỉ được lưu dưới dạng băm có khóa, có hiệu lực 10 phút và cho thử năm lần. Mã phiên nằm trong cookie được bảo vệ và chỉ được lưu dưới dạng băm, nên bản sao cơ sở dữ liệu không dùng để đăng nhập thay bạn được.",
          "没有可被盗用或重复使用的密码。你用发到邮箱的六位数验证码登录，或使用 Apple 登录。验证码只以带密钥的哈希形式保存，有效期 10 分钟，可尝试五次。你的会话令牌存放在受保护的 Cookie 中，也只以哈希形式保存，所以拿到数据库副本也无法冒充你登录。",
        ),
      ],
      [
        l("Safe by design for juniors and communities", "An toàn từ thiết kế cho trẻ em và cộng đồng", "为青少年和社区而设计的安全"),
        l(
          "Social features are private to your club unless you choose otherwise. Reports go to moderators, and a child-safety report’s content is sealed. Requests are rate limited, and the apps send no personal details to our crash reports.",
          "Tính năng cộng đồng chỉ riêng tư trong câu lạc bộ của bạn trừ khi bạn chọn khác. Báo cáo được chuyển tới người kiểm duyệt, và nội dung báo cáo an toàn trẻ em được niêm phong. Số yêu cầu được giới hạn, và ứng dụng không gửi thông tin cá nhân vào báo cáo lỗi.",
          "除非你另行选择，社交功能仅限你的俱乐部内可见。举报会交给审核员，儿童安全举报的内容会被封存。请求有频率限制，App 也不会把个人信息发送到我们的崩溃报告中。",
        ),
      ],
      [
        l("You stay in control", "Bạn luôn kiểm soát được", "一切由你掌控"),
        l(
          "No ads, no tracking cookies and nothing sold. You can delete your account in the app or on this site, and your details go with it. Found a problem? Write to us and we will treat it as a priority.",
          "Không quảng cáo, không cookie theo dõi, không bán dữ liệu. Bạn có thể xóa tài khoản trong ứng dụng hoặc trên trang này và thông tin của bạn sẽ bị xóa theo. Phát hiện vấn đề? Hãy viết cho chúng tôi, chúng tôi sẽ ưu tiên xử lý.",
          "没有广告，没有跟踪 Cookie，不出售任何数据。你可以在 App 里或本网站上删除账号，你的资料也会随之删除。发现问题？写信给我们，我们会优先处理。",
        ),
      ],
    ],
  ),
  page(
    "get-the-app",
    l("Get the Luvallplay app for iPhone", "Tải ứng dụng Luvallplay cho iPhone", "下载 iPhone 版 Luvallplay App"),
    l(
      "Luvallplay is on the App Store for iPhone. Download it free, sign in with your email or Apple, and book your club’s next session. The Android app is coming soon: leave your email and we’ll tell you the day it’s out.",
      "Luvallplay đã có trên App Store cho iPhone. Tải miễn phí, đăng nhập bằng email hoặc Apple và giữ chỗ buổi chơi tới của câu lạc bộ. Ứng dụng Android sắp ra mắt: để lại email, chúng tôi sẽ báo ngay ngày phát hành.",
      "Luvallplay 已在 App Store 上架 iPhone 版。免费下载，用邮箱或 Apple 登录，预订你俱乐部的下一场。Android 版即将推出：留下邮箱，上线当天我们就告诉你。",
    ),
    l("Download the Luvallplay iPhone app from the App Store. Android is coming soon: be told the day it reaches Google Play.", "Tải ứng dụng Luvallplay cho iPhone trên App Store. Android sắp ra mắt: nhận tin khi có trên Google Play.", "在 App Store 下载 Luvallplay iPhone 版。Android 版即将推出：上架 Google Play 当天会通知你。"),
    [],
  ),
];
