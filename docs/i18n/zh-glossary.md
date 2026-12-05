# Chinese (Simplified) glossary

> **EVERY TERM HERE IS A FIRST DRAFT** chosen by an AI assistant, not a fluent speaker. A fluent Mandarin speaker (ideally one who plays at a New Zealand club) must review this list before Chinese is promoted to players: build plan phase Z6. Until then, use these terms everywhere (the app, the admin, the website) so one reviewer's correction fixes every screen.

Script: **Simplified Chinese** (`zh`, BCP-47 `zh-Hans`). Whether to add Traditional (`zh-Hant`) is an open question: see `docs/i18n/zh-chinese.md`.

How to use it: before translating a new namespace (Z2-Z4), search this file. A term that is missing goes in here first, in the same pull request, with a one-line reason. Keep every `{placeholder}` exactly as in English. Use full-width Chinese punctuation (，。！？：（）). Put a space between a number or Latin word and Chinese text only where the English had a space around the placeholder, as in `{n} 个名额`.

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
| Ladder | 阶梯榜 | The club ladder (a ranking you climb by challenging). |
| Leaderboard | 排行榜 | |
| Challenge | 挑战 | |
| Round | 轮 (`第 {n} 轮`) | |
| Mexicano, Americano | **keep as is** | Format names, used as they are in Chinese-speaking clubs. |
| Arena | 竞技场 | The challenge/match area of the app (`nav_arena`, `compete_challenges`). Chosen over 挑战 so the tab 挑战 (`nav_compete`) and the Arena stay distinct. |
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
- Dates and times: formatted by the browser in the `zh-CN` locale (`2026年12月12日`), never written by hand in a string.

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
| Arena | Arena (kept) | A product feature name, kept as in Vietnamese; a reviewer may prefer a Chinese name. |
## Z2-D additions

New terms from onboarding, profile, playerProfile, jersey, membershipCash and signinApple (`packages/i18n/src/zh-ns-d.ts`). All first drafts.

| English | Chinese | Why / notes |
|---|---|---|
| Arena | 竞技场 | The challenges and ranks area (a tab). |
| Gallery | 相册 | The club website's photo gallery. |
| Tier (a Wolf Points level) | 段位 | The level reached by all-time points. Titles named by `{alphaName}` / `{silverName}` stay as given. |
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
| Waiting list | 等位名单 | |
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
## Z3-1 additions (club admin, slice 1)

| English | Chinese | Why / notes |
|---|---|---|
| Sign-up (a spot on a play day) | 报名 | Casual sign-up = 临时报名. |
| Waitlist | 候补名单 | |
| Roster | 名单 | The list of players on one play day. |
| Stand-in (fill-in) | 替补 | A player covering for a member who can't come. |
| Mini game (day) | 迷你赛 | Capped-size round robin day. |
| Tier (round robin) | 组别 (`第 1 组`) | |
| Court board | 球场看板 | |
| Attendance | 出勤 | Who actually played. |
| Bank transfer / cash / card | 银行转账 / 现金 / 银行卡 | |
| Match to the bank (reconcile) | 与银行对账 | |
| Billing period | 计费周期 | |
| Auto-renew | 自动续费 | |
| Inbox | 收件箱 | Admin conversations with players. |
| Ledger | 账本 | |
| Arena | 竞技场 | A club feature name; reviewer may prefer keeping "Arena". |
| Moderation | 内容审核 | |
| Juniors | 青少年 | |
| Merge accounts | 合并账号 | |
| Points (club points) | 积分 | Not 等级分 (that is the skill rating). |
## Z3-2 additions

First-draft club-admin terms (members, Today, admins, audit log, ledger). Fragment keys are written to join in Chinese word order.

| English | Chinese | Notes |
|---|---|---|
| Ledger | 账本 | Finance page. |
| Reconcile (bank line) | 对账 | |
| Owner / Admin / Coach | 所有者 / 管理员 / 教练 | Club admin roles. |
| Audit log | 审计日志 | |
| Waitlist | 候补名单 | |
| Arena | 竞技场 | Product feature name; reviewer may prefer keeping "Arena". |
| Juniors | 青少年班 | |
| Schedule (admin page) | 日程 | |
| Jersey | 球衣 | |
| Cash to collect | 待收现金 | |
| Membership (a booked entitlement) | 会员资格 | 会员 for the person or tab. |
| Financial year to date | 本财年至今 | |
| Receipt / Invoice | 收据 / 发票 | |
| Stop renewing / End now | 停止续费 / 立即结束 | |
| Give free month | 赠送一个月 | |
## Z3-3 additions

First draft terms from the club admin, slice 3 (finance forms, cover, audit log, challenges, photos, settings, modules, system check, shop).

| English | Chinese | Notes |
|---|---|---|
| Ledger | 账目 | The club's money records. |
| Ledger entry | 条目 | |
| Bank line | 银行流水 | One line of a bank statement. |
| Match (a bank line to entries) | 匹配 | Reconciling; "unmatched" is 未对账. |
| Money in / Money out | 收入 / 支出 | Filter labels. |
| Received / spent / net | 收款 / 支出 / 净额 | |
| Audit log | 审计日志 | |
| Club cover | 俱乐部封面 | The banner picture on the club's page. |
| Arena | 擂台 | Where pairs challenge each other. |
| Void (a result) | 作废 | |
| Dispute | 争议 | |
| Tarnish (a rank) | 黯淡 | A rank slipping from lack of points. |
| Gallery | 相册 | The club's shared photos. |
| Feature / Unfeature (a photo) | 设为精选 / 取消精选 | |
| Block (a photo) | 屏蔽 | |
| Module | 功能模块 | A feature the club switches on or off. |
| Lock (a module) | 锁定 | Set by Luvallplay staff. |
| Platform admin | 平台管理员 | Luvallplay staff. |
| Pickup / hand over (shop) | 提货 / 交付 | |
| One size | 均码 | |
| Men's / Women's | 男款 / 女款 | |
| Stock (shop) | 库存 | |
## Z3-4 additions

Admin shop, jersey registrations, juniors, bank and annual report (first drafts).

| English | Chinese | Notes |
|---|---|---|
| Registration (jersey) | 报名 | |
| Early bird | 早鸟价 / 早鸟 | |
| Flagged | 已标记 | A possible duplicate or problem. |
| Guardian | 监护人 | |
| Safeguarding policy | 儿童保护政策 | |
| Police vet / Working with children check | 警方背景审查 / 儿童工作资格审查 | Generic wording, not a New Zealand legal term of art. |
| Safety check | 安全审查 | |
| Waiver / Consent form | 免责声明 / 同意书 | |
| Audit log | 审计日志 | |
| Reconcile / reconciling | 对账 | |
| Bank line | 银行流水 | |
| Ledger | 账本 | |
| Stripe payout | Stripe 打款 | |
| Held by Stripe | Stripe 代管 | |
| Opening balance | 期初余额 | |
| Statement of Receipts and Payments | 收付表 | Cash-basis report. |
| Receipts / Payments | 收入 / 支出 | |
| Surplus / Deficit | 盈余 / 亏损 | |
| Financial year | 财年 | |
| AGM | 年度大会（AGM） | |
| Webhook | Webhook | Kept in Latin script. |
| ANZ, Akahu, GST, PBE SFR-C (NFP) | unchanged | Proper names and standards. |
