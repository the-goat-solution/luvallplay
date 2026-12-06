// The three how-to guides for NZ badminton clubs (build sheet 3.5): a
// rotating-partner night, a club league and a social tournament. They are plain
// advice that works with or without Luvallplay, and each ends with "Run this in
// Luvallplay": a short list of features that exist in code today, each with a
// chip taken from the availability list (lib/guides.ts `weakest`), so a guide
// never promises more than the platform has. Pilot-only features (polls,
// lineups, open matches, skill ratings, Community) are not named as things to
// use. tests/seo-guides.test.ts checks this against packages/modules/src/registry.ts.
//
// No statistics, prices, testimonials or pictures here, and no named
// organisations or rules we have not checked.
import { messages } from "./messages.ts";
import { zh } from "./seo-guides.zh.ts";
import { originFor } from "./site.ts";
import type { Lang } from "./types";

export const GUIDES_PATH = "/guides";
export const GUIDE_SLUGS = ["rotating-partner-night", "club-league", "social-tournament"] as const;
export type GuideSlug = (typeof GUIDE_SLUGS)[number];
export const guidePath = (slug: GuideSlug) => `${GUIDES_PATH}/${slug}`;
export const isGuideSlug = (v: string): v is GuideSlug => (GUIDE_SLUGS as readonly string[]).includes(v);

/** When the words were last checked against the product. Shown on the page and in the schema. */
export const GUIDES_UPDATED = "2026-12-04";

export type GuideSection = { id: string; heading: string; body: string[]; bullets?: string[] };
export type GuideStep = { name: string; text: string };
export type GuideText = {
  title: string;
  seoTitle: string;
  seoDescription: string;
  lead: string;
  /** Short card text on the guides index. */
  card: string;
  sections: GuideSection[];
  stepsTitle: string;
  stepsLead: string;
  steps: GuideStep[];
  /** Sections after the steps. */
  after: GuideSection[];
  cta: {
    title: string;
    lead: string;
    items: Record<string, { name: string; body: string }>;
    honest: string;
  };
};

/**
 * What each guide's call to action points at: the id of the line in
 * `cta.items`, the availability keys it stands on (the weakest wins), and
 * where the link goes. Every key is checked against the availability list and
 * every target against the site's routes by the tests.
 */
export const GUIDE_CTA: Record<GuideSlug, readonly (readonly [id: string, keys: readonly string[], to: string])[]> = {
  "rotating-partner-night": [
    ["rotation", ["matchDay"], "/club-setup"],
    ["signups", ["sessions"], "/help/bookings-waitlists-and-cant-make-it"],
    ["tips", ["sessions"], "/help/run-a-great-social-session"],
  ],
  "club-league": [
    ["signups", ["sessions"], "/help/bookings-waitlists-and-cant-make-it"],
    ["ladder", ["challenges", "rankings"], "/help/challenges-and-the-ladder"],
    ["rotation", ["matchDay"], "/club-setup"],
  ],
  "social-tournament": [
    ["rotation", ["matchDay"], "/club-setup"],
    ["signups", ["sessions"], "/help/bookings-waitlists-and-cant-make-it"],
    ["tips", ["sessions"], "/help/run-a-great-social-session"],
  ],
};

const en: Record<GuideSlug, GuideText> = {
  "rotating-partner-night": {
    title: "How to run a rotating-partner badminton night",
    seoTitle: "How to run a rotating-partner badminton night",
    seoDescription: "A practical guide for NZ badminton clubs: plan courts and players, choose Americano or Mexicano, run the rounds and finish with a fair leaderboard.",
    lead: "A rotating-partner night gives everyone a new partner each round and ends with a table that ranks individuals, not pairs. It suits a mixed club night because nobody is stuck with the same partner, or the same opponents, all evening.",
    card: "Plan the courts and players, choose Americano or Mexicano, run the rounds and finish with a fair table.",
    sections: [
      {
        id: "what",
        heading: "What a rotating-partner night is",
        body: [
          "In doubles, the usual club night is whoever turns up, on whichever court is free. A rotating-partner night adds a little structure. Each round, the players are split into pairs and matched against other pairs, and the pairings change every round. Each player scores for themselves: your points are the points your side scored in each match, whoever you partnered.",
          "At the end the individual scores are added up. A player who was paired with the strongest players all night has no unfair advantage, because everyone gets a turn with everyone, or as close as the numbers allow.",
        ],
      },
      {
        id: "before",
        heading: "Before the night",
        body: ["Settle these four things before anyone picks up a racket."],
        bullets: [
          "Courts. How many are free for the whole night, and for how long. Each court takes four players at a time.",
          "Players. Count who is coming. When there are more players than four to a court, the extra players rest in turns, so work out how often that will be and tell people.",
          "Match length. Fixed-length matches keep the night moving. Pick a points target for each match, or a time limit, and stick to it. Shorter matches mean more rounds and more partners.",
          "Format. Americano or Mexicano, explained below.",
        ],
      },
      {
        id: "format",
        heading: "Americano or Mexicano",
        body: [
          "Americano plans the whole rotation up front. The aim is that everyone partners everyone once, and opponents are spread as evenly as possible. It is the simplest to explain and the fairest for a first night.",
          "Mexicano makes each round from the table as it stands. The first round is drawn at random, and from then on players near each other in the table meet, so the games get closer as the night goes on. It suits a club that wants tighter matches and does not mind that the pairings cannot be shown in advance.",
        ],
      },
    ],
    stepsTitle: "Step by step",
    stepsLead: "Follow these in order on the night.",
    steps: [
      { name: "Count courts and players", text: "Confirm how many courts you have and who is actually there. Rotating nights need at least four players, and a few more than four to a court means players rest in turns." },
      { name: "Choose the format and match length", text: "Pick Americano or Mexicano, and decide how many points each match is played to, or how long it runs. Write it where everyone can see it." },
      { name: "Explain the night in two minutes", text: "Tell players how pairings work, that the table ranks individuals, and that the night is for fun. Say how resting works, and when the night finishes." },
      { name: "Start round 1 and call the courts", text: "Announce each court with its two pairs. Give the players the same start signal so the round begins together." },
      { name: "Score every match before the next round", text: "Collect both sides' scores for each match, and check they add up to what the match was played to. Starting the next round only once the current one is scored keeps the table honest." },
      { name: "Keep the rounds moving", text: "Use a clock or a visible round number. Call the next round promptly, and give rested players their next court first." },
      { name: "Finish and share the table", text: "Add up the points, read out the top of the table, and thank everyone. Leave the full table where people can see how they went." },
    ],
    after: [
      {
        id: "problems",
        heading: "When things go wrong",
        body: ["Most problems on the night are small, and a clear rule settled in advance is the cure."],
        bullets: [
          "Someone arrives late. Decide beforehand whether late players join the next fresh round or sit the night out. Joining mid-night changes the pairings for everyone.",
          "Someone leaves early. Their remaining matches need a replacement or a rest. Tell players this can happen.",
          "A score is wrong. Fix it before the next round starts, with both sides present. After that, leave it unless it is clearly a mistake.",
          "Levels are very mixed. That is the point of the format. Keep matches short, and keep the table light-hearted.",
        ],
      },
    ],
    cta: {
      title: "Run this in Luvallplay",
      lead: "If your club is set up on Luvallplay, these are the parts of this guide the product handles today. Each one shows where it stands.",
      items: {
        rotation: { name: "Rotating partners", body: "In the admin, plan a night with the date, courts, points per match, Americano or Mexicano, and at least four players. Start each round and tell the players, save every score, then finish the night. Players follow a live table and their next match in the app." },
        signups: { name: "Sign-ups and waitlists", body: "Know who is coming before the night. Members sign up for play days, the waitlist fills the gaps, and members can say when they can't make it." },
        tips: { name: "Running a social session", body: "Practical tips on rotation, mixed levels and welcoming newcomers, from our help centre." },
      },
      honest: "Luvallplay is open to clubs by invitation in small groups. The rotating-partner night is in use at the first club on Luvallplay and is being opened to more clubs. Check what’s live for the current state.",
    },
  },

  "club-league": {
    title: "How to organise a badminton club league",
    seoTitle: "How to organise a badminton club league",
    seoDescription: "A practical guide for NZ badminton clubs: choose a format, write the rules down, open sign-ups, draw the schedule and keep results honest across a season.",
    lead: "A league gives club players a reason to turn up week after week, and a season to talk about. It takes more organising than a social night, so decide the format and the rules first, and keep the admin small enough for one volunteer.",
    card: "Choose a format, write the rules down, open sign-ups, draw the schedule and keep results honest over a season.",
    sections: [
      {
        id: "what",
        heading: "What a club league is",
        body: [
          "A league is a set of matches played over several weeks, with a table at the end. Players or pairs meet each other in turn, results are recorded, and the table decides who finishes where.",
          "Most club leagues use one of two shapes. In a round robin, every entry plays every other entry once, so the schedule is fixed and everyone knows what is coming. In a ladder, players challenge others near them and move up or down, so it needs less scheduling but more chasing. This guide is mostly about the round robin, and a ladder is covered at the end.",
        ],
      },
      {
        id: "decide",
        heading: "Decide these first",
        body: ["Settle the shape of the league before you open sign-ups. Changing it later annoys people."],
        bullets: [
          "Who plays. Men’s, women’s, mixed, or open. Singles or doubles. Fixed pairs, or players who are drawn together.",
          "Divisions. If skill levels differ a lot, two smaller leagues beat one lopsided one. Put people in by honest self-assessment and the organiser’s knowledge of the club.",
          "When. Pick a regular night, ideally an existing club night, and a season length that people can commit to.",
          "Who runs it. One named organiser with a backup. Ask for helpers early.",
        ],
      },
    ],
    stepsTitle: "Step by step",
    stepsLead: "A workable order for a season.",
    steps: [
      { name: "Choose the format and the divisions", text: "Decide singles or doubles, fixed pairs or drawn partners, and how many divisions. Keep each division small enough that every entry can play every other entry within the season." },
      { name: "Fix the season dates", text: "Pick the start date, the match night or nights, and the finish. Allow spare weeks for catch-up matches, public holidays and weather." },
      { name: "Write the rules down", text: "Cover how matches are scored, what happens if a pair does not show, how to reschedule, and how ties in the table are broken. Standard rally scoring, played to 21, is a safe default. Keep the rules to one page and share them with every entrant." },
      { name: "Open sign-ups with a deadline", text: "Set a closing date and a maximum number of entries. Keep a waitlist, because someone always drops out before the first match." },
      { name: "Draw the schedule", text: "In a single round robin with an even number of entries, each entry plays every other once, over one round fewer than the number of entries. Give each match a date and a court, and publish the whole schedule so people can plan." },
      { name: "Collect and check results", text: "Ask the winners to report the score, and the other side to confirm it. One person keeps the table so there is one source of truth. Update it soon after each match night." },
      { name: "Finish the season with an event", text: "Close the table on the date you announced, congratulate the winners of each division, and use the last night to run something social. A rotating-partner night is a good way to end a season." },
    ],
    after: [
      {
        id: "ladder",
        heading: "The ladder option",
        body: [
          "If a fixed schedule is too much for your club, a ladder is a lighter alternative. Players challenge someone a few places above them, agree a time, play, and confirm the score together. The winner moves up. It runs alongside normal club nights and needs no draw, but it relies on players actually making challenges, so the organiser needs to nudge it along.",
        ],
      },
      {
        id: "problems",
        heading: "Keeping it healthy",
        body: ["Leagues go wrong in a few predictable ways."],
        bullets: [
          "No-shows. Say in the rules what happens, and apply it kindly but consistently.",
          "Slow results. Set a deadline for reporting scores, such as the day after the match.",
          "Disputes. Both sides confirm the score. If they disagree, the organiser decides, and the rules say so.",
          "Fading interest. Short seasons finish before people lose interest. Run the next season soon after, with a short break between.",
        ],
      },
    ],
    cta: {
      title: "Run this in Luvallplay",
      lead: "Luvallplay does not currently build league fixtures or league tables. You would keep the schedule and the table yourself. What it does handle, for clubs set up on it, is the weekly running of the club around a league.",
      items: {
        signups: { name: "Sign-ups and waitlists", body: "Run the league night as a play day: members sign up, the waitlist covers drop-outs, and members can say when they can’t make it." },
        ladder: { name: "Challenges and the ladder", body: "Arena is a ladder for pairs. Pair up, throw down a challenge, play, and both sides confirm the score. Wins earn points that move you up your club’s ranks." },
        rotation: { name: "Rotating partners", body: "Close the season with a rotating-partner night. Plan it in the admin, score each round and finish with a live table." },
      },
      honest: "Luvallplay is open to clubs by invitation in small groups. These features are in use at the first club on Luvallplay and are being opened to more clubs. Check what’s live for the current state.",
    },
  },

  "social-tournament": {
    title: "How to run a social badminton tournament",
    seoTitle: "How to run a social badminton tournament",
    seoDescription: "A practical guide for NZ badminton clubs: choose a format that suits mixed levels, cap entries by court time, run the day to the clock and keep it friendly.",
    lead: "A social tournament is one day, or one evening, where everyone plays, nobody is knocked out in the first round and the prizes are small. The skill is in the planning: how many courts, how many players, how long each match, and a format that keeps everyone on court.",
    card: "Choose a format for mixed levels, cap entries by court time, run the day to the clock and keep it friendly.",
    sections: [
      {
        id: "what",
        heading: "What makes a tournament social",
        body: [
          "A knockout draw sends half the field home after one match. A social tournament avoids that. Everyone plays the whole time, partners and opponents are mixed, and the result is a table or a short list of winners rather than a final that most people watch from the side.",
          "The easiest format for this is a rotating-partner night, where each player gets a new partner every round and ranks as an individual. A round robin of fixed pairs also works if people want to enter with a friend. Either way, it is a social event first. Keep the competitive part light.",
        ],
      },
      {
        id: "plan",
        heading: "Work out what fits",
        body: ["The most common mistake is taking too many entries for the court time. Do this sum before you announce anything."],
        bullets: [
          "Court time. How many courts do you have, from what time to what time, once you subtract setup, a break and pack-down.",
          "Match length. Decide the points target or time limit, and allow a minute or two between matches.",
          "Rounds. Divide the playing time by the match length, plus the gap, to see how many rounds fit.",
          "Entries. Each court takes four players. Entries should be a sensible multiple of that, with a few spare players resting. If people want to enter, keep a waitlist rather than squeezing in extra players and shortening everyone’s court time.",
        ],
      },
    ],
    stepsTitle: "Step by step",
    stepsLead: "From first idea to the final thank-you.",
    steps: [
      { name: "Pick the date, the venue and the courts", text: "Book enough court time for the whole event, including setup and pack-down. Check the venue’s rules for food, drinks and noise, and ask about parking and access for people who need it." },
      { name: "Choose the format", text: "For mixed levels, a rotating-partner format is the simplest. For people who want to enter as a pair, use a round robin of fixed pairs, with divisions if the levels are far apart." },
      { name: "Set the match length and the timetable", text: "Decide the points target or time limit for each match and write a simple timetable: arrival, welcome, rounds, break, finish. Build in slack, because events run late." },
      { name: "Open entries and cap them", text: "Say what the event is, when, where, what it costs if you charge, and who it is for. Close entries when the courts are full and keep a waitlist for drop-outs." },
      { name: "Brief the players", text: "A day or two before, tell everyone the format, the match length, the start time, what to bring and how scores are reported. On the day, explain it again in two minutes." },
      { name: "Run the rounds to the clock", text: "Start each round together, score every match before the next round, and keep one person in charge of the timetable. Give resting players something to do, such as drinks or watching the table." },
      { name: "Announce the results and say thanks", text: "Read out the top of the table, keep prizes small and light-hearted, and thank volunteers and the venue by name. Share the full table so everyone can see how they went." },
    ],
    after: [
      {
        id: "kind",
        heading: "Keeping it friendly",
        body: ["The point is that people go home wanting to come back."],
        bullets: [
          "Welcome newcomers. Introduce them to two people, and put them in a first round with patient players.",
          "Keep scores honest and light. Both sides agree each score before it is recorded.",
          "Plan for the weather, the bus and the late arrival. A short grace period for round one is kinder than a hard cut-off.",
          "Look after juniors. If juniors take part, check your club’s own rules for them first.",
        ],
      },
    ],
    cta: {
      title: "Run this in Luvallplay",
      lead: "Luvallplay does not currently build knockout brackets. Its rotating-partner format is a good fit for a social tournament, and the sign-up side of the club is already there.",
      items: {
        rotation: { name: "Rotating partners", body: "Plan the event as a night in the admin: the date, courts, points per match, Americano or Mexicano and the players. Start each round and tell the players, save the scores and finish the night. Players follow the live table in the app." },
        signups: { name: "Sign-ups and waitlists", body: "Cap entries by court time and let the waitlist fill any gaps. Members can say when they can’t make it." },
        tips: { name: "Running a social session", body: "Practical tips on rotation, mixed levels and welcoming newcomers, from our help centre." },
      },
      honest: "Luvallplay is open to clubs by invitation in small groups. The rotating-partner night is in use at the first club on Luvallplay and is being opened to more clubs. Check what’s live for the current state.",
    },
  },
};

const vi: Record<GuideSlug, GuideText> = {
  "rotating-partner-night": {
    title: "Cách tổ chức đêm cầu lông đổi cặp luân phiên",
    seoTitle: "Cách tổ chức đêm cầu lông đổi cặp luân phiên",
    seoDescription: "Hướng dẫn thực tế cho câu lạc bộ cầu lông: sắp sân và người chơi, chọn Americano hoặc Mexicano, chạy từng vòng và kết thúc bằng bảng xếp hạng công bằng.",
    lead: "Đêm đổi cặp luân phiên cho mỗi người một bạn đánh đôi mới ở mỗi vòng, và kết thúc bằng bảng xếp hạng từng cá nhân chứ không phải theo cặp. Cách này hợp với buổi chơi có nhiều trình độ, vì không ai phải đánh cùng một người cả buổi.",
    card: "Sắp sân và người chơi, chọn Americano hoặc Mexicano, chạy từng vòng và kết thúc bằng một bảng xếp hạng công bằng.",
    sections: [
      {
        id: "what",
        heading: "Đêm đổi cặp luân phiên là gì",
        body: [
          "Buổi chơi đôi thông thường là ai đến thì vào sân nào đang trống. Đêm đổi cặp luân phiên thêm một chút cấu trúc. Mỗi vòng, người chơi được chia thành các cặp và gặp các cặp khác, và cách chia thay đổi sau mỗi vòng. Mỗi người tính điểm cho riêng mình: điểm của bạn là số điểm bên bạn ghi được trong từng trận, dù bạn đánh cùng ai.",
          "Cuối đêm, điểm của từng người được cộng lại. Người được ghép với những người giỏi nhất cả đêm cũng không có lợi thế không công bằng, vì ai cũng lần lượt đánh cùng mọi người, hoặc gần như vậy tuỳ số người.",
        ],
      },
      {
        id: "before",
        heading: "Trước buổi chơi",
        body: ["Chốt bốn việc này trước khi ai cầm vợt."],
        bullets: [
          "Sân. Có bao nhiêu sân trống suốt buổi, và trong bao lâu. Mỗi sân chơi bốn người một lúc.",
          "Người chơi. Đếm số người sẽ đến. Khi có nhiều người hơn bốn người mỗi sân, số người dư sẽ nghỉ lần lượt, nên hãy tính xem bao lâu nghỉ một lần và báo trước cho mọi người.",
          "Độ dài trận. Trận có độ dài cố định giúp buổi chơi trôi chảy. Chọn số điểm mỗi trận, hoặc giới hạn thời gian, và giữ nguyên. Trận ngắn hơn nghĩa là nhiều vòng hơn và nhiều bạn đánh cùng hơn.",
          "Thể thức. Americano hoặc Mexicano, giải thích bên dưới.",
        ],
      },
      {
        id: "format",
        heading: "Americano hay Mexicano",
        body: [
          "Americano lên kế hoạch cả buổi từ trước. Mục tiêu là ai cũng đánh cặp với mọi người một lần, và đối thủ được phân đều nhất có thể. Đây là thể thức dễ giải thích nhất và công bằng nhất cho buổi đầu tiên.",
          "Mexicano lập từng vòng dựa trên bảng xếp hạng hiện tại. Vòng đầu được bốc ngẫu nhiên, sau đó những người ở gần nhau trên bảng sẽ gặp nhau, nên các trận càng về sau càng cân tài. Cách này hợp với câu lạc bộ muốn trận sát nút hơn và chấp nhận việc không thể công bố trước các cặp đấu.",
        ],
      },
    ],
    stepsTitle: "Từng bước",
    stepsLead: "Làm theo thứ tự này vào đêm chơi.",
    steps: [
      { name: "Đếm sân và người chơi", text: "Xác nhận có bao nhiêu sân và ai thực sự có mặt. Đêm đổi cặp cần ít nhất bốn người chơi, và nếu nhiều hơn bốn người mỗi sân thì mọi người sẽ nghỉ lần lượt." },
      { name: "Chọn thể thức và độ dài trận", text: "Chọn Americano hoặc Mexicano, và quyết định mỗi trận chơi đến bao nhiêu điểm, hoặc kéo dài bao lâu. Viết ra ở nơi ai cũng thấy." },
      { name: "Giải thích buổi chơi trong hai phút", text: "Nói cho mọi người cách ghép cặp, rằng bảng xếp hạng tính theo từng cá nhân, và buổi chơi chủ yếu để vui. Nói rõ cách nghỉ lượt và giờ kết thúc." },
      { name: "Bắt đầu vòng 1 và gọi sân", text: "Xướng từng sân cùng hai cặp của sân đó. Cho mọi người cùng một tín hiệu bắt đầu để cả vòng khởi động cùng lúc." },
      { name: "Ghi điểm mọi trận trước khi sang vòng sau", text: "Lấy điểm của cả hai bên cho từng trận và kiểm tra tổng có đúng bằng số điểm của trận hay không. Chỉ bắt đầu vòng mới khi vòng hiện tại đã ghi xong điểm thì bảng xếp hạng mới đáng tin." },
      { name: "Giữ nhịp các vòng", text: "Dùng đồng hồ hoặc bảng số vòng dễ thấy. Gọi vòng tiếp theo kịp thời, và ưu tiên xếp người vừa nghỉ vào sân trước." },
      { name: "Kết thúc và chia sẻ bảng xếp hạng", text: "Cộng điểm, đọc phần đầu bảng, và cảm ơn mọi người. Để bảng đầy đủ ở nơi mọi người xem được mình đã chơi thế nào." },
    ],
    after: [
      {
        id: "problems",
        heading: "Khi có chuyện không như ý",
        body: ["Phần lớn vấn đề trong đêm chơi đều nhỏ, và một quy tắc rõ ràng đặt ra từ trước là cách giải quyết tốt nhất."],
        bullets: [
          "Có người đến muộn. Quyết định từ trước là người đến muộn sẽ vào vòng mới hay nghỉ cả đêm. Vào giữa chừng sẽ làm thay đổi cách ghép cặp của mọi người.",
          "Có người về sớm. Các trận còn lại của họ cần người thay hoặc được nghỉ. Hãy báo trước để mọi người biết có thể xảy ra.",
          "Ghi sai điểm. Sửa trước khi vòng sau bắt đầu, khi cả hai bên đều có mặt. Sau đó thì giữ nguyên, trừ khi rõ ràng là nhầm.",
          "Trình độ chênh lệch. Đó chính là điểm của thể thức này. Giữ trận ngắn và giữ bảng xếp hạng nhẹ nhàng.",
        ],
      },
    ],
    cta: {
      title: "Chạy việc này trong Luvallplay",
      lead: "Nếu câu lạc bộ của bạn đã được thiết lập trên Luvallplay, đây là những phần của hướng dẫn mà sản phẩm xử lý được hiện nay. Mỗi mục cho biết tình trạng hiện tại.",
      items: {
        rotation: { name: "Rotating partners", body: "Trong trang quản trị, lên kế hoạch một đêm với ngày, số sân, số điểm mỗi trận, Americano hoặc Mexicano, và ít nhất bốn người chơi. Bắt đầu từng vòng và báo cho người chơi, lưu từng điểm số, rồi kết thúc đêm. Người chơi theo dõi bảng xếp hạng trực tiếp và trận kế tiếp của mình trong ứng dụng." },
        signups: { name: "Đăng ký và danh sách chờ", body: "Biết trước ai sẽ đến. Thành viên đăng ký buổi chơi, danh sách chờ lấp chỗ trống, và thành viên có thể báo khi không đến được." },
        tips: { name: "Tổ chức buổi chơi xã hội", body: "Mẹo thực tế về luân phiên, nhiều trình độ và đón người mới, trong trung tâm trợ giúp của chúng tôi." },
      },
      honest: "Luvallplay hiện mở cho các câu lạc bộ theo lời mời, từng nhóm nhỏ. Đêm đổi cặp luân phiên đang được dùng tại câu lạc bộ đầu tiên trên Luvallplay và đang được mở cho thêm câu lạc bộ. Xem trang Đã có gì để biết tình trạng hiện tại.",
    },
  },

  "club-league": {
    title: "Cách tổ chức giải đấu nội bộ cho câu lạc bộ cầu lông",
    seoTitle: "Cách tổ chức giải đấu nội bộ cho câu lạc bộ cầu lông",
    seoDescription: "Hướng dẫn thực tế cho câu lạc bộ cầu lông: chọn thể thức, viết quy định, mở đăng ký, lập lịch thi đấu và giữ kết quả minh bạch suốt một mùa giải.",
    lead: "Một giải đấu nội bộ cho người chơi lý do để có mặt tuần nào cũng đến, và một mùa giải để cùng bàn tán. Nó cần nhiều công tổ chức hơn một buổi chơi xã hội, nên hãy chốt thể thức và quy định trước, và giữ phần việc đủ nhỏ để một tình nguyện viên làm được.",
    card: "Chọn thể thức, viết quy định, mở đăng ký, lập lịch thi đấu và giữ kết quả minh bạch suốt một mùa giải.",
    sections: [
      {
        id: "what",
        heading: "Giải đấu nội bộ là gì",
        body: [
          "Giải đấu nội bộ là một chuỗi trận đấu diễn ra trong nhiều tuần, với một bảng xếp hạng ở cuối. Các cá nhân hoặc cặp lần lượt gặp nhau, kết quả được ghi lại, và bảng xếp hạng quyết định ai đứng ở đâu.",
          "Phần lớn giải nội bộ theo một trong hai kiểu. Với vòng tròn, mỗi bên đấu với mọi bên khác một lần, nên lịch cố định và ai cũng biết trước điều sắp tới. Với bảng thang (ladder), người chơi thách đấu những người gần mình và lên hoặc xuống bậc, nên ít phải lập lịch hơn nhưng cần thúc đẩy nhiều hơn. Hướng dẫn này chủ yếu nói về vòng tròn, còn bảng thang được nhắc ở cuối.",
        ],
      },
      {
        id: "decide",
        heading: "Quyết định những điều này trước",
        body: ["Chốt hình dạng của giải trước khi mở đăng ký. Đổi về sau sẽ làm mọi người khó chịu."],
        bullets: [
          "Ai chơi. Nam, nữ, đôi nam nữ hoặc mở rộng. Đánh đơn hay đánh đôi. Cặp cố định, hay bốc thăm ghép cặp.",
          "Bảng đấu. Nếu trình độ chênh lệch nhiều, hai giải nhỏ tốt hơn một giải lệch. Xếp người theo tự đánh giá trung thực và hiểu biết của người tổ chức về câu lạc bộ.",
          "Khi nào. Chọn một buổi cố định, tốt nhất là buổi chơi sẵn có của câu lạc bộ, và độ dài mùa giải mà mọi người cam kết được.",
          "Ai điều hành. Một người tổ chức có tên, và một người dự phòng. Nhờ người giúp sớm.",
        ],
      },
    ],
    stepsTitle: "Từng bước",
    stepsLead: "Một thứ tự khả thi cho một mùa giải.",
    steps: [
      { name: "Chọn thể thức và các bảng đấu", text: "Quyết định đánh đơn hay đôi, cặp cố định hay bốc thăm, và có bao nhiêu bảng. Giữ mỗi bảng đủ nhỏ để mỗi bên đấu được với mọi bên khác trong mùa giải." },
      { name: "Chốt ngày của mùa giải", text: "Chọn ngày bắt đầu, buổi thi đấu, và ngày kết thúc. Chừa vài tuần dự phòng cho trận bù, ngày lễ và thời tiết." },
      { name: "Viết quy định ra giấy", text: "Nêu cách tính điểm trận, điều gì xảy ra nếu một cặp vắng mặt, cách dời lịch, và cách phân định khi bằng điểm. Tính điểm theo từng pha cầu, chơi đến 21, là mặc định an toàn. Giữ quy định trong một trang và gửi cho mọi người tham gia." },
      { name: "Mở đăng ký có hạn chót", text: "Đặt ngày đóng và số lượng tối đa. Giữ một danh sách chờ, vì luôn có người rút trước trận đầu." },
      { name: "Lập lịch thi đấu", text: "Trong vòng tròn một lượt với số bên chẵn, mỗi bên đấu với mọi bên khác một lần qua số vòng ít hơn số bên một đơn vị. Gán cho mỗi trận một ngày và một sân, và công bố toàn bộ lịch để mọi người sắp xếp." },
      { name: "Thu thập và kiểm tra kết quả", text: "Nhờ bên thắng báo tỷ số, và bên kia xác nhận. Một người giữ bảng để chỉ có một nguồn thông tin duy nhất. Cập nhật sớm sau mỗi buổi thi đấu." },
      { name: "Khép lại mùa giải bằng một sự kiện", text: "Chốt bảng vào ngày đã báo, chúc mừng đội thắng ở mỗi bảng, và dùng buổi cuối để tổ chức điều gì đó vui vẻ. Đêm đổi cặp luân phiên là cách hay để kết thúc mùa giải." },
    ],
    after: [
      {
        id: "ladder",
        heading: "Lựa chọn bảng thang",
        body: [
          "Nếu lịch cố định là quá nhiều với câu lạc bộ, bảng thang là lựa chọn nhẹ hơn. Người chơi thách đấu người xếp trên mình vài bậc, hẹn giờ, chơi, và cùng xác nhận tỷ số. Người thắng lên bậc. Nó chạy song song với các buổi chơi bình thường và không cần bốc thăm, nhưng phụ thuộc vào việc người chơi thực sự thách đấu, nên người tổ chức cần thúc đẩy.",
        ],
      },
      {
        id: "problems",
        heading: "Giữ giải luôn lành mạnh",
        body: ["Giải đấu thường trục trặc theo vài cách dễ đoán."],
        bullets: [
          "Vắng mặt. Ghi trong quy định điều gì xảy ra, và áp dụng tử tế nhưng nhất quán.",
          "Báo kết quả chậm. Đặt hạn báo tỷ số, chẳng hạn ngày hôm sau sau trận.",
          "Tranh chấp. Cả hai bên xác nhận tỷ số. Nếu không đồng ý, người tổ chức quyết định, và quy định nói rõ điều đó.",
          "Hứng thú giảm dần. Mùa giải ngắn kết thúc trước khi mọi người hết hứng. Mở mùa tiếp theo sớm, sau một khoảng nghỉ ngắn.",
        ],
      },
    ],
    cta: {
      title: "Chạy việc này trong Luvallplay",
      lead: "Luvallplay hiện không tạo lịch thi đấu hay bảng xếp hạng giải đấu. Bạn sẽ tự giữ lịch và bảng. Những gì sản phẩm xử lý, với câu lạc bộ đã được thiết lập, là việc vận hành hằng tuần xung quanh giải đấu.",
      items: {
        signups: { name: "Đăng ký và danh sách chờ", body: "Chạy buổi thi đấu như một buổi chơi: thành viên đăng ký, danh sách chờ lấp chỗ người rút, và thành viên có thể báo khi không đến được." },
        ladder: { name: "Thách đấu và bảng thang", body: "Đấu Trường (Arena) là bảng thang dành cho các cặp. Ghép cặp, thách đấu, chơi, và cả hai bên xác nhận tỷ số. Trận thắng cho điểm giúp bạn lên hạng trong câu lạc bộ." },
        rotation: { name: "Rotating partners", body: "Khép lại mùa giải bằng một đêm đổi cặp luân phiên. Lên kế hoạch trong trang quản trị, ghi điểm từng vòng và kết thúc với bảng xếp hạng trực tiếp." },
      },
      honest: "Luvallplay hiện mở cho các câu lạc bộ theo lời mời, từng nhóm nhỏ. Các tính năng này đang được dùng tại câu lạc bộ đầu tiên trên Luvallplay và đang được mở cho thêm câu lạc bộ. Xem trang Đã có gì để biết tình trạng hiện tại.",
    },
  },

  "social-tournament": {
    title: "Cách tổ chức giải cầu lông giao lưu",
    seoTitle: "Cách tổ chức giải cầu lông giao lưu",
    seoDescription: "Hướng dẫn thực tế cho câu lạc bộ cầu lông: chọn thể thức hợp nhiều trình độ, giới hạn số người theo thời gian sân, chạy theo đồng hồ và giữ không khí thân thiện.",
    lead: "Giải giao lưu diễn ra trong một ngày, hoặc một buổi tối, nơi ai cũng được chơi, không ai bị loại ngay vòng đầu và phần thưởng chỉ mang tính vui. Điều khó nằm ở khâu lập kế hoạch: bao nhiêu sân, bao nhiêu người, mỗi trận dài bao lâu, và một thể thức giữ mọi người luôn có trận.",
    card: "Chọn thể thức hợp nhiều trình độ, giới hạn số người theo thời gian sân, chạy theo đồng hồ và giữ không khí thân thiện.",
    sections: [
      {
        id: "what",
        heading: "Điều gì làm giải đấu mang tính giao lưu",
        body: [
          "Thể thức loại trực tiếp đuổi một nửa số người về sau một trận. Giải giao lưu tránh điều đó. Ai cũng chơi suốt buổi, bạn đánh cùng và đối thủ được trộn lẫn, và kết quả là một bảng xếp hạng hoặc danh sách ngắn người thắng thay vì một trận chung kết mà đa số chỉ đứng xem.",
          "Thể thức dễ nhất cho việc này là đêm đổi cặp luân phiên, nơi mỗi người có bạn đánh cùng mới ở mỗi vòng và xếp hạng theo cá nhân. Vòng tròn với cặp cố định cũng được nếu mọi người muốn đăng ký cùng bạn bè. Dù chọn cách nào, đây trước hết là một sự kiện giao lưu. Giữ phần thi đấu nhẹ nhàng.",
        ],
      },
      {
        id: "plan",
        heading: "Tính xem điều gì vừa",
        body: ["Sai lầm phổ biến nhất là nhận quá nhiều người so với thời gian sân. Hãy làm phép tính này trước khi thông báo."],
        bullets: [
          "Thời gian sân. Có bao nhiêu sân, từ mấy giờ đến mấy giờ, sau khi trừ thời gian dựng sân, nghỉ giải lao và dọn dẹp.",
          "Độ dài trận. Chọn số điểm hoặc giới hạn thời gian, và chừa một hai phút giữa các trận.",
          "Số vòng. Lấy thời gian chơi chia cho độ dài trận cộng khoảng nghỉ để biết có bao nhiêu vòng.",
          "Số người. Mỗi sân chơi bốn người. Số người nên là bội số hợp lý của số đó, cộng vài người dư để nghỉ lượt. Nếu còn người muốn tham gia, hãy giữ danh sách chờ thay vì nhét thêm người làm giảm thời gian sân của mọi người.",
        ],
      },
    ],
    stepsTitle: "Từng bước",
    stepsLead: "Từ ý tưởng đầu tiên đến lời cảm ơn cuối cùng.",
    steps: [
      { name: "Chọn ngày, địa điểm và sân", text: "Đặt đủ thời gian sân cho cả sự kiện, gồm cả dựng và dọn sân. Kiểm tra quy định của nhà thi đấu về đồ ăn, thức uống và tiếng ồn, và hỏi về chỗ đỗ xe và lối vào cho người cần hỗ trợ." },
      { name: "Chọn thể thức", text: "Với nhiều trình độ, thể thức đổi cặp luân phiên là đơn giản nhất. Với người muốn đăng ký theo cặp, dùng vòng tròn cặp cố định, chia bảng nếu trình độ chênh lệch xa." },
      { name: "Đặt độ dài trận và lịch trình", text: "Quyết định số điểm hoặc giới hạn thời gian cho mỗi trận và viết một lịch đơn giản: đến sân, chào mừng, các vòng, nghỉ giải lao, kết thúc. Chừa thời gian dự phòng vì sự kiện thường trễ." },
      { name: "Mở đăng ký và giới hạn số lượng", text: "Nói rõ sự kiện là gì, khi nào, ở đâu, phí bao nhiêu nếu có thu, và dành cho ai. Đóng đăng ký khi sân đã đủ và giữ danh sách chờ cho người rút." },
      { name: "Phổ biến cho người chơi", text: "Một hai ngày trước, cho mọi người biết thể thức, độ dài trận, giờ bắt đầu, cần mang gì và cách báo điểm. Vào ngày chơi, giải thích lại trong hai phút." },
      { name: "Chạy các vòng theo đồng hồ", text: "Bắt đầu mỗi vòng cùng lúc, ghi điểm mọi trận trước vòng sau, và để một người phụ trách lịch trình. Cho người đang nghỉ việc để làm, như lấy nước hoặc xem bảng xếp hạng." },
      { name: "Công bố kết quả và cảm ơn", text: "Đọc phần đầu bảng, giữ phần thưởng nhỏ và vui, và cảm ơn tình nguyện viên cùng nhà thi đấu bằng tên. Chia sẻ bảng đầy đủ để mọi người thấy mình chơi ra sao." },
    ],
    after: [
      {
        id: "kind",
        heading: "Giữ không khí thân thiện",
        body: ["Mục đích là để mọi người ra về và muốn quay lại."],
        bullets: [
          "Đón người mới. Giới thiệu họ với hai người, và xếp họ vào vòng đầu cùng những người kiên nhẫn.",
          "Giữ điểm số trung thực và nhẹ nhàng. Cả hai bên đồng ý tỷ số trước khi ghi lại.",
          "Lường trước thời tiết, xe buýt và người đến muộn. Cho phép trễ ngắn ở vòng đầu thì tử tế hơn là cắt cứng.",
          "Quan tâm các bạn thiếu niên. Nếu có thiếu niên tham gia, hãy xem quy định riêng của câu lạc bộ dành cho các em trước.",
        ],
      },
    ],
    cta: {
      title: "Chạy việc này trong Luvallplay",
      lead: "Luvallplay hiện không tạo sơ đồ loại trực tiếp. Thể thức đổi cặp luân phiên rất hợp với giải giao lưu, và phần đăng ký của câu lạc bộ đã có sẵn.",
      items: {
        rotation: { name: "Rotating partners", body: "Lên kế hoạch cho sự kiện như một đêm trong trang quản trị: ngày, số sân, số điểm mỗi trận, Americano hoặc Mexicano và người chơi. Bắt đầu từng vòng và báo cho người chơi, lưu điểm số và kết thúc đêm. Người chơi theo dõi bảng xếp hạng trực tiếp trong ứng dụng." },
        signups: { name: "Đăng ký và danh sách chờ", body: "Giới hạn số người theo thời gian sân và để danh sách chờ lấp chỗ trống. Thành viên có thể báo khi không đến được." },
        tips: { name: "Tổ chức buổi chơi xã hội", body: "Mẹo thực tế về luân phiên, nhiều trình độ và đón người mới, trong trung tâm trợ giúp của chúng tôi." },
      },
      honest: "Luvallplay hiện mở cho các câu lạc bộ theo lời mời, từng nhóm nhỏ. Đêm đổi cặp luân phiên đang được dùng tại câu lạc bộ đầu tiên trên Luvallplay và đang được mở cho thêm câu lạc bộ. Xem trang Đã có gì để biết tình trạng hiện tại.",
    },
  },
};

/**
 * The guides by language. Chinese (`zh`, lib/seo-guides.zh.ts) has the same shape as `en`, every field. A guide
 * missing from `zh` gives Chinese readers the whole English guide (`guideText`), and the page is not "complete"
 * in Chinese (lib/zh.ts).
 */
export const GUIDES: { en: Record<GuideSlug, GuideText>; vi: Record<GuideSlug, GuideText>; zh?: Record<GuideSlug, GuideText> } = { en, vi, zh };

/** One guide in a language; Chinese falls back to the English guide as a whole (a half-translated guide would read badly). */
export function guideText(lang: Lang, slug: GuideSlug): GuideText {
  return (lang === "zh" ? GUIDES.zh?.[slug] : GUIDES[lang][slug]) ?? GUIDES.en[slug];
}

/** Article, HowTo and BreadcrumbList for one guide, as one JSON-LD graph. */
export function guideSchema(lang: Lang, slug: GuideSlug) {
  const g = guideText(lang, slug);
  const m = messages[lang];
  const origin = originFor(lang);
  const url = `${origin}/${lang}${guidePath(slug)}`;
  const publisher = { "@type": "Organization", name: "Luvallplay", url: `${origin}/${lang}` };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: g.title,
        description: g.seoDescription,
        inLanguage: lang,
        datePublished: GUIDES_UPDATED,
        dateModified: GUIDES_UPDATED,
        mainEntityOfPage: url,
        url,
        author: publisher,
        publisher,
      },
      {
        "@type": "HowTo",
        "@id": `${url}#howto`,
        name: g.title,
        description: g.seoDescription,
        inLanguage: lang,
        step: g.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.name, text: s.text, url: `${url}#step-${i + 1}` })),
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: m.guides.home, item: `${origin}/${lang}` },
          { "@type": "ListItem", position: 2, name: m.nav.guides, item: `${origin}/${lang}${GUIDES_PATH}` },
          { "@type": "ListItem", position: 3, name: g.title, item: url },
        ],
      },
    ],
  };
}

