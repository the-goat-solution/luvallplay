# Chinese (Simplified) glossary

> **EVERY TERM HERE IS A FIRST DRAFT** chosen by an AI assistant, not a fluent speaker. A fluent Mandarin speaker (ideally one who plays at a New Zealand club) must review this list before Chinese is promoted to players: build plan phase Z6. Until then, use these terms everywhere (the app, the admin, the website) so one reviewer's correction fixes every screen.

Script: **Simplified Chinese** (`zh`, BCP-47 `zh-Hans`), decided Dec 2026 on census evidence; Traditional (`zh-Hant`) only if a club asks, as a separate language with its own regional wording (see `docs/i18n/zh-review-2026-12.md`, section 3).

How to use it: before translating a new namespace (Z2-Z4), search this file. A term that is missing goes in here first, in the same pull request, with a one-line reason. Keep every `{placeholder}` exactly as in English. Use full-width Chinese punctuation (，。！？：（）). Put a space between a number or Latin word and Chinese text only where the English had a space around the placeholder, as in `{n} 个名额`.

## Settled in the December 2026 review

The audit script (`pnpm --filter @luvallplay/i18n zh:glossary`, `packages/i18n/scripts/zh-glossary-audit.ts`) found competing wordings for these concepts and they were made one; reasons in `docs/i18n/zh-review-2026-12.md`. Still first drafts for the Z6 reviewer, but one change here now changes one word everywhere: keep the script's concept list in step with this table.

| Concept | Use | Never |
|---|---|---|
| Arena | 竞技场 | 擂台, Latin "Arena" in Chinese text (first mention may be 竞技场（Arena）) |
| Waitlist / waiting list | 候补名单 (moved up: 递补) | 等位名单, 等位 |
| Ladder | 天梯 (pairs ladder 双人天梯, ladder points 天梯积分) | 阶梯榜 |
| Social play / social session / social club | 休闲打球 / 休闲场 / 休闲俱乐部 | 联谊场, 社交俱乐部 |
| Social tournament / social event | 联谊赛 / 联谊活动 | 社交赛, 社交活动 |
| Tier | 段位 | 等级 |
| Jersey | 球衣 | 队服 |
| Badminton | 羽毛球 | 羽球 (Taiwan/HK) |
| Poll answers | 可以 / 待定 / 不行 | 是 / 也许 / 否 |
| You | 你 | 您 (in UI; a future legal translation may use 您 in the legal documents only) |
| Pairs ladder words | pair 组合, partner 搭档, pair up 组队, forfeit win 不战而胜 | |

## Sport and play

| English | Chinese | Why / notes |
|---|---|---|
| Badminton | 羽毛球 | Standard. |
| Shuttle (shuttlecock) | 羽毛球 / 球 | In a badminton club the context makes "球" clear; use 羽毛球 where the sport itself is meant. |
| Racket | 球拍 | |
| Court | 球场 | |
| Play day / session | 打球日 (a day), 场次 (one booked session) | 打球日 for the calendar's day; 场次 for a booking. |
| Casual session | 临时场次 | The one-off "book a casual spot" booking, as opposed to a membership day. |
| Spot / spots left | 名额 / 剩余名额 | A place in a session. |
| Book / booked | 预订 / 已预订 | |
| Can't make it | 来不了 | Friendly and short. |
| Singles / Doubles | 单打 / 双打 | |
| Round robin | 循环赛 | Everyone plays everyone. |
| Rotation (rotating partners) | 轮换搭档 | The partner changes each round. |
| Ladder | **天梯** | The club ladder (a ranking you climb by challenging). The pairs ladder is 双人天梯, its points 天梯积分. Settled Dec 2026 (was 阶梯榜). |
| Pairs ladder (module `polls`, item 2.8) | 双人天梯 | The feature's name (admin menu `nav_pairs_ladder`). English keeps "ladder" and Vietnamese says "bảng thách đấu" (not "bảng xếp hạng", the leaderboard): `docs/plans/pairs-ladder-rules.md`. |
| Place (on the ladder) | 名次 | "You are 3rd" = 你排第 3 名. |
| Leaderboard | 排行榜 | |
| Challenge | 挑战 | |
| Round | 轮 (`第 {n} 轮`) | |
| Mexicano, Americano | **keep as is** | Format names, used as they are in Chinese-speaking clubs. |
| Arena | **竞技场** | The challenge/match area of the app (`nav_arena`, `compete_challenges`). Chosen over 挑战 so the tab 挑战 (`nav_compete`) and the Arena stay distinct. Settled Dec 2026: never 擂台, never Latin "Arena" inside Chinese text (except a first mention 竞技场（Arena）). |
| Rally | 回合 | One exchange until the shuttle is down; used in match labelling. |
| Hit | 击球 | |
| Gallery (club photo gallery) | 相册 | Photos shown on the club website. |
| Inbox | 收件箱 | |
| Pair name | 搭档名称 | The name a doubles pair plays under. |
| Check-in | 签到 | |
| Poll (availability poll) | 调查 (`时间调查` in full) | |
| Auto-renew | 自动续费 | Monthly / Quarterly: 月付 / 季付. |
| WP | **keep as `WP`** | Short form of Wolf Points, kept as in English and Vietnamese. |

## Rating: 等级分 (not 评分)

| English | Chinese |
|---|---|
| Skill rating / rating | **等级分** |
| Rank | 排名 |
| Win rate | 胜率 |
| Streak | 连胜 |

**Why 等级分 and not 评分:** 评分 reads as "give a score or review" (a star rating, a mark for an essay), and in app copy it would suggest players are rating each other or a venue. 等级分 is the established word for an Elo-type rating (as in chess and Go), so it means "a number that moves as you win and lose" and still reads naturally ("你的等级分"). Where a plain word for level is enough (not the number), 水平 is fine: "你的水平". The reviewer may prefer 评分 or 积分; change this one line and the rest follows.

## Club, membership and people

| English | Chinese | Notes |
|---|---|---|
| Club | 俱乐部 | |
| Membership | 会员 (the title and the thing), 会员方案 (a plan) | Short, as a tab or title. |
| Member | 会员 | |
| Player | 球员 | |
| Family | 家庭 | |
| Community | 社区 | |
| Marketplace | 市场 | The second-hand listings. A reviewer may prefer 二手市场. |
| Announcements | 公告 | |
| Messages | 消息 | |
| Notifications | 通知 | |
| Settings | 设置 | |
| Sign in / Sign out | 登录 / 退出登录 | |
| Email | 邮箱 | In sentences, 电子邮件 or 邮件 is also fine; 邮箱 is the field's name. |
| Home / Me | 首页 / 我的 | |
| Play / Shop (a club's sections) | 打球 / 商店 | |

## Never translated

- **Luvallplay**, **Wolf Vision**, **Wolf Points**, **Three Wolves**, any club's own name and any club's own names for things. They arrive as `{brand}`, `{pointsName}`, `{visionName}`, `{alphaName}`, `{silverName}` from the club's terms, exactly as for English and Vietnamese. A test rejects the Chinese for "wolf" (狼) in a Chinese string.
- **Mexicano** and **Americano**.
- Product names of other companies (Apple, Google, Stripe, Zalo).

## Style

- Friendly and direct, second person 你 (not 您): the club is a community, not a bank. A reviewer may prefer 您 for formal screens (payments, legal).
- Short. Chinese is about 40% shorter than English, but a tab label should be two to four characters.
- No spaces between Chinese words; digits and Latin words keep a space from the characters beside them (`6 位验证码`).
- Quotes: “ ” (curly, double), as in `在“设置”中修改`.
- Dates and times: formatted by the browser in the `zh-CN` locale (`2026年12月12日`). Where a fixed date must be written in a string (a closing date copied from the English), write it the same way, without spaces inside it (`2027年3月31日`, `10月21日`); a count keeps its space (`{n} 天`).
- Money: through `formatMoney` in the club's currency. An amount written by hand says **NZ$** (`NZ$15`), never a bare `$`, which a reader from China takes for US dollars.
- Check with `pnpm --filter @luvallplay/i18n zh:glossary` (add `--where` for lines, `--length` for labels wider than the English).

## Z2-C additions (Community, moderation, Marketplace)

| English | Chinese | Notes |
|---|---|---|
| Report (verb and noun) | 举报 | Serious wording on purpose; not 报告. |
| Block / Unblock | 屏蔽 / 取消屏蔽 | Works both ways; 拉黑 is too casual for a safety action. |
| Moderator | 审核员 | Luvallplay's own moderators. A club's admin is 俱乐部管理员 / 管理员, never 审核员. |
| Moderation | 审核 | The queue and the page. |
| Take down / Remove for good | 删除 / 永久删除 | Hide = 隐藏, Restore = 恢复, Dismiss (a report) = 驳回. |
| Suspend / Lift the suspension | 暂停 / 解除暂停 | "Suspended from every club" = 在所有俱乐部暂停. |
| Switch off in this club | 在本俱乐部关闭权限 | Club-level ban of Community. |
| Kudos / Give kudos | 点赞 / 个赞 | |
| Reaction / Reactions (kudos and the other types, C8a) | 回应 | First draft. The types: Well played 打得好, On fire 火热, Brilliant 精彩, Funny 好笑. Not 表情 (no emoji are used). |
| Follow / Following / Followers | 关注 / 已关注 / 关注者 | |
| Post / Comment / Reply | 帖子 / 评论 / 回复 | |
| Tag (someone with @) / Remove my tag | 标记 / 移除我的标记 | |
| Feed | 动态 | |
| Gallery | 相册 | The club's photo gallery. |
| Display name | 显示名称 | |
| Community rules / Marketplace rules | 社区规则 / 市场规则 | |
| Listing | 商品 | A Marketplace item for sale (not 清单). |
| Seller / Buyer | 卖家 / 买家 | |
| Reserved / Sold / Expired | 已预留 / 已售出 / 已过期 | |
| Condition (of an item) | 成色 | Like new = 几乎全新. |
| Racquets / Shoes / Bags | 球拍 / 球鞋 / 球包 | Categories; strings and grips = 球线和握把胶. |
| Pickleball / Tennis / Squash / Table tennis | 匹克球 / 网球 / 壁球 / 乒乓球 | |
| Arena | 竞技场 | Superseded (Dec 2026): was "kept in English" here; see the main table. |
## Z2-D additions

New terms from onboarding, profile, playerProfile, jersey, membershipCash and signinApple (`packages/i18n/src/zh-ns-d.ts`). All first drafts.

| English | Chinese | Why / notes |
|---|---|---|
| Arena | 竞技场 | The challenges and ranks area (a tab). |
| Gallery | 相册 | The club website's photo gallery. |
| Tier (a Wolf Points level) | 段位 | The level reached by all-time points. Titles named by `{alphaName}` / `{silverName}` stay as given. Never 等级 (it collides with 等级分). The list of tiers is 段位一览. |
| Week streak | 连续周数 | Weeks in a row played; 连胜 stays for wins. |
| Round robin points / days | 循环赛积分 / 循环赛天数 | |
| Mini game name | 迷你游戏名称 | The name an admin links a player to in round robin imports. |
| WP | WP | Wolf Points abbreviation, kept as is (brand). |
| Level (playing) | 水平 | Beginner 新手, Improver 进步中, Intermediate 中级, Advanced 高级, Competitive 竞技. |
| Preferred side | 习惯站位 | Left 左侧 / Right 右侧 / Either 都可以. |
| Playing style | 打法风格 | Attacking 进攻型, Defensive 防守型, All-round 全面型, Net player 网前型. |
| Mixed (doubles) | 混双 | |
| Pickleball / Squash / Futsal | 匹克球 / 壁球 / 五人制足球 | |
| Pay cash at the club | 到俱乐部付现金 | Cash membership payment; the pending state is 待确认. |
| Withdraw (a request) | 撤回 | |
| Auto-renew | 自动续费 | Renew once: 续费. Resume: 恢复. |
| Monthly / Quarterly | 月度 / 季度 | |
| Reference code (bank transfer) | 参考码 | The jersey's 5-digit payment code. |
| Early-bird | 早鸟 | |
| Sign in with Apple | 通过 Apple 登录 | Apple's own Chinese title for the button is 通过 Apple 登录. |
| Add to Home Screen / Install app | 添加到主屏幕 / 安装应用 | iOS and Android's own Chinese labels. |
| Web app | 网页 App | |
| Access key / Webhook / MCP | 访问密钥 / Webhook / MCP | Technical names kept. |
| Club owner / admin (platform console) | 所有者 / 管理员 | |
| Sign-in link | 登录链接 | |
## Z2-B additions

Terms chosen while translating Compete, ratings, open matches, rotation, phone sign-in, the Arena, the lineup, match results, the recap, joining a club, the club page and Family (`packages/i18n/src/zh-ns-b.ts`). All first drafts for the Z6 reviewer.

| English | Chinese | Why / notes |
|---|---|---|
| Game (one game to 21 / a set within a match) | 局 (`第 {n} 局`) | A game inside a match. A whole match is 比赛; a count of games a player played (ratings) is 场. |
| Match / games played (a count) | 比赛 / 场 (`{n} 场`) | |
| Best of {n} | 最多 {n} 局 | The count is a variable, so not 三局两胜. |
| Win / loss / draw (record) | 胜 / 负 / 平 | `{w} 胜 {l} 负 {d} 平`. |
| Reliability (of a rating) | 可信度 | |
| Still settling / provisional | 定级中 | Players with too few games to be ranked. |
| Pair (a doubles team in the Arena) | 组合 | 搭档 is the person you team up with. |
| Team up / pair up | 组队 | |
| Throw down a challenge | 发起挑战 | |
| Take on (a challenge) | 应战 | |
| Giant-killer (bonus) | 以弱胜强 | |
| Hot streak (bonus) | 连胜 | |
| New rival (bonus) | 新对手 | |
| The Crown | 王冠 | |
| Pack Leader | 领军人物 | "Pack" is the club's wolf theme; 狼 may not appear in Chinese (test), so the meaning is kept without it. |
| Join the pack | 加入我们 | Same reason. |
| Check in (we're here) | 到场确认 / 我们到了 | |
| Kit bag | 装备包 | |
| Tarnish (rank loses its shine) | 失去光泽 | |
| Lineup (who plays a time) | 上场名单 | |
| Waiting list | 候补名单 | Settled Dec 2026 (was 等位名单, a restaurant word). |
| Take off (the lineup) | 移除 | |
| Moved up (from the waiting list) | 递补 | |
| Open match | 公开比赛 | |
| Level: Beginner, Improver, Intermediate, Advanced, Competitive | 入门, 进阶中, 中级, 高级, 竞技 | |
| Mixed (doubles) | 混双 | |
| Rotating partners | 轮换搭档 | As in the main glossary. |
| Sit out (a round) / Sitting out | 轮空 | |
| King of the Court | **keep as is**; 王者场 for "the King court" | Format name, like Mexicano and Americano. |
| Dispute (a score) | 异议 (`提出异议`) | Not 争议. |
| Void / withdrawn (a score) | 作废 / 已撤回 | |
| Invite only / Ask to join / Public | 仅限邀请 / 申请加入 / 公开 | Club join levels. |
| Request (to join) | 申请 | |
| Approve / Decline | 批准 / 拒绝 | |
| Guardian | 监护人 | Family. |
| Waiver | 免责声明 | `表格和免责声明`. |
| Medical notes | 健康备注 | |
| Rank names (Plastic Shuttle ... Diamond Racket, Precious, Wooden Racket+) | **keep as is** (English) | They come from the ladder in `packages/core` (`rankName`, en and vi only), so the badges show English. Translate both together later, or keep. |
| WP (abbreviation of Wolf Points) | **keep as is** | |
| `wv_live` ("WOLF VISION · LIVE") | **not translated yet** | The Chinese tests forbid "Wolf" in a Chinese string, and the string has no `{visionName}` placeholder to use instead. Reads in English. |

## Z4a additions

Terms chosen for the website's navigation, footer, language switcher, home hero and 404 (`apps/site/lib/messages.zh.ts`, `apps/site/content/site-content.ts`). All first drafts for the Z6 reviewer.

| English | Chinese | Why / notes |
|---|---|---|
| Start your club | 创建你的俱乐部 | The main call to action. 创建 (create) over 开办 (open): short, and it matches creating a club in the product. |
| Book a walkthrough | 预约演示 | A booked live demo for a club organiser. |
| For clubs | 面向俱乐部 | Nav label for the club organiser pages. |
| What's live (the availability page) | 已上线功能 | Nav label. 已上线 = live; the badges use 已上线 / 抢先体验 (early access) / 即将推出 (coming soon). |
| Early access | 抢先体验 | The badge for a feature in limited release. |
| Coming soon | 即将推出 | |
| Demo / Sample / Illustration (badges) | 示例 / 样例 / 插图 | |
| Pricing (nav) | 费用 | Like Vietnamese "Chi phí": the page says what it costs, not a price list. |
| Log in / Sign up | 登录 / 注册 | |
| Founding clubs | 创始俱乐部 | The first clubs, which use Luvallplay free. |
| Waitlist (a club's, and the founding clubs') | 候补名单 | As a session's waiting list (Dec 2026). |
| Less admin. More play. | 少点杂事，多点打球。 | The hero. 杂事 (chores) is lighter than 行政. Set without a space before the accent word (打球。 is the accent). |
| Friday social | 周五休闲场 | A casual club night; 休闲 for "social" (Dec 2026, was 联谊场). |
| Out! (the 404 title) | 出界！ | A badminton line call, as the English and Vietnamese pun on the court. |
| Theme: Auto / Light / Dark | 自动 / 浅色 / 深色 | |
| Skip to content | 跳到正文 | |
| Footer sentence stop | 。 | `footer.sep`: the sentence stop after the company name, so the Chinese reads with a full-width stop. |
| This page is shown in English (legal banner) | 本页暂以英文显示，以英文版本为准。中文版本经审核后会补上。 | Shown above English legal text until `ZH_LEGAL_APPROVED`. |
| Child safety | 儿童安全 | |
| Tracking cookies | 跟踪 Cookie | Kept as "Cookie". |
| Language switcher names | English / Tiếng Việt / 简体中文 | Always in the language's own name, never translated. |

## Z4b-2 additions

Terms chosen for the website's page content (`apps/site/content/site-content.ts`, `availability.ts`). First drafts for the Z6 reviewer.

| English | Chinese | Why / notes |
|---|---|---|
| Social play | 休闲打球 | A relaxed club night; same 休闲 as "Friday social" (休闲场). |
| Organiser (of a club) | 组织者 | The people who run a club; 管理员 is kept for the admin role in the app. |
| Admin area / admin home | 管理后台 / 管理首页 | The organiser's pages. |
| Ladder (club ladder) | 天梯 | As in the main glossary; the Arena is 竞技场. |
| Ranking(s) (the ladder position) | 排名 | Skill rating stays 等级分. |
| Module | 功能模块 | As Z3-3. |
| Availability poll | 时间调查 | The glossary's 调查, in full. |
| Netball | 无板篮球 | The usual Chinese name for netball; a reviewer may prefer 投球 or 女子篮球. |
| Futsal | 五人制足球 | Same as the ticker. |
| Pickleball | 匹克球 | Same as the ticker. |
| Squash / Volleyball / Table tennis | 壁球 / 排球 / 乒乓球 | |
| Kudos | 点赞 | The Community's thumbs-up. |
| Merch | 周边 | Club merchandise. |
| Annual meeting | 年度大会 | As AGM in Z3-4. |
| Ledger / bank lines | 账本 / 银行流水 | As Z3-4. |
| Treasurer | 财务 | The person who keeps the club's money; short and natural. |
| Hash (a stored code) | 哈希 | The security page's wording. |
| Content Security Policy | 内容安全策略（Content Security Policy） | The English name stays in brackets so it can be searched. |
| What's live | 已上线功能 | The page title, as the nav label. |
| Founding club | 创始俱乐部 | As Z4a. |
| Pricing (page title) | 费用 | As Z4a. |
## Z4b-3 additions

Terms chosen for the help articles and the FAQ (`apps/site/content/help/*.zh.md`, `apps/site/content/faq.json`). All first drafts for the Z6 reviewer.

| English | Chinese | Why / notes |
|---|---|---|
| Organiser | 组织者 | The volunteer(s) who run a club's sessions. A club's app admin stays 管理员; 组织者 is the plain-language word for the person. Co-organiser = 共同组织者. |
| Casual player | 临时球友 | One who books single sessions (matches 临时场次). |
| Social session | 休闲场 | As in 周五休闲场. |
| Play day (a club's regular day) | 打球日 | Includes 固定的打球日 for a member's regular day. |
| Host (of a session) | 主持人 | The one person looking after the session. |
| Capacity (of a session) | 人数上限 | |
| Double opt-in | 双重确认 | Confirming the email from your own inbox. |
| Email me a code / Send a new code | 给我发验证码 / 重新发送验证码 | Sign-in buttons. |
| Text me a code | 短信发我验证码 | |
| Can't make it / I can come after all | 来不了 / 我又能来了 | |
| Included / Booked (calendar labels) | 已包含 / 已预订 | |
| Book a casual spot | 预订临时名额 | |
| Invite a club | 邀请俱乐部 | Button on the club finder page. |
| Get the app | 下载应用 | As `nav.getApp`. |
| Presets (module starting points) | 预设 | Free social club 免费休闲俱乐部, Social club 休闲俱乐部, Competitive club 竞技俱乐部, Coaching academy 教练学院. |
| Module names | 打球日 / 成员 / 消息 / 网站 / 设置; 临时场次 / 球场看板 / 循环赛 / 多个场馆; 会员 / 待核对付款 / 财务和报表 / 商店 / 捐款; 竞技场 / 相册 / Vision / 青少年 | Vision stays in Latin script (it stands for the club's `{visionName}`); the Arena is 竞技场 and the ladder 天梯 (Dec 2026). |
| Throw down / Take one on (a challenge) | 发起挑战 / 应战 | As Z2-B. |
| Retire (from a game) | 中途退赛 | |
| Ranks (named levels on the ladder) | 段位 | As Z2-D "Tier"; leaderboard 排行榜 stays. |
| Safeguarding (policy / check) | 儿童保护 / 安全审查 | As Z3-4. |
| Privacy Commissioner (NZ) | 新西兰隐私专员 | Generic wording, check with a legal reviewer. |
| Tracking cookie / Cookie banner | 跟踪 Cookie / Cookie 提示条 | |
| Fingerprint (one-way hash of an address) | 指纹 | `被打乱的、单向的指纹`; privacy article, review. |
## Z4b-4 additions

Terms chosen for the three SEO guides (`apps/site/lib/seo-guides.zh.ts`). All first drafts for the Z6 reviewer. The guides are search articles, so they use the words an organiser would type.

| English | Chinese | Why / notes |
|---|---|---|
| Rotating-partner night | 轮换搭档之夜 | 轮换搭档 (glossary) plus 之夜 for an evening event; the title says "羽毛球轮换搭档". |
| Club league | 俱乐部联赛 | The search phrase. 联赛 (league) over 联盟. |
| Social tournament | 联谊赛 | Dec 2026 (was 社交赛, not a Chinese idiom): 羽毛球联谊赛 is what Chinese community groups call a friendly tournament, so it is also the search phrase. A one-off social event is 联谊活动; a regular social night is 休闲场. |
| Round robin (single) | 循环赛 / 单循环赛 | As in the glossary. |
| Ladder | 天梯 | As in the glossary. |
| Division | 分组 | A league's skill group. 组别 is also fine. |
| Knockout (draw, bracket) | 淘汰赛 / 对阵表 | |
| Fixtures (league schedule) | 赛程 | |
| League table | 积分榜 | The table of points in a league; 排行榜 stays for the leaderboard of a night. |
| Rally scoring | 每球得分制 | "Standard rally scoring, played to 21". |
| No-show | 不到场 | |
| Catch-up match | 补赛 | |
| Organiser | 组织者 | A person running a night or league (not 管理员, which is a Luvallplay admin). |
| Rest in turns | 轮流休息 / 轮空 | 轮空 for the formal word, 轮流休息 in prose. |
| Run this in Luvallplay | 在 Luvallplay 里办这场活动 | The call-to-action title; avoids an awkward "运行". |
| Check what's live | 查看“已上线功能” | Points at the "What's live" page (nav 已上线功能). |
## Z4b-1 additions

Website interface words (`apps/site/lib/messages.zh.ts`). First drafts. The app's own Chinese labels are reused for anything a reader taps in the app (时间调查, 新调查, 结束调查, 发布调查, 生成名单, 发布名单, 俱乐部管理, 复制链接); admin page names stay English in the text (the admin has no Chinese yet).

| English | Chinese | Notes |
|---|---|---|
| Availability poll | 时间调查 | As in the app (`polls_title`). Yes / Maybe / No = 可以 / 待定 / 不行 (Dec 2026, was 是 / 也许 / 否 on the buttons only). |
| Lineup / Waiting list | 上场名单 / 候补名单 | One word for players and the admin (Dec 2026). |
| Organiser | 组织者 | The person who runs club nights; owner/admin = 所有者/管理员. |
| Admin (the web console) | 管理后台 | |
| Playbook | 管理手册 | |
| Recap (weekly) | 每周回顾 | |
| Switched on club by club | 逐个俱乐部开通 | |
| Clear / Drop / Smash / Net (shots) | 高远球 / 吊球 / 杀球 / 网前球 | |
| Winner (a shot) | 制胜球 | |
| Rating profile | 等级分档案 | |
| Still settling | 定级中 | As in Z2-B. |
| Encryption at rest | 静态加密 | |
| Hash (of a code) | 哈希值 | |
| Walkthrough (a demo call) | 演示讲解 | |
| Love all, play (the score opener) | 双方零分，开球 | Only `score.start`; the footer tagline stays "Love all, play." |
| Sample numbers | 示例 | Same as `badge.sample`/`demo`. |
