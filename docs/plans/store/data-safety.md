# Data safety and App Privacy with Social on (lane S)

What Social adds to **Play Console → App content → Data safety** and to **App Store Connect → App Privacy**. The sheet for everything the app already collects is lane N's [`docs/store/data-safety.md`](../../store/data-safety.md) (the Android app as built on 26 Nov 2026). This file does not repeat it: it lists the rows Social adds or widens. **The two must be submitted as one form**, so lane N's sheet is updated in the same release that puts Social in the build (a `[lane N]` change).

Written 27 Nov 2026 from the Social plan and the code built so far (migrations `0022`–`0024`, `apps/web/lib/social`, `apps/web/lib/moderation`); checked again on 30 Nov 2026 against the built screens (Tasks 4–8c) and the iOS privacy manifest. Re-check each row against the build before submitting.

## The short answer

Social adds **user content: posts, photos and comments**. It is **linked to the account**, **not used for tracking**, **not shared** with anyone but our own service providers, and used for **app functionality** only. Nothing is sold; there are no ads and no advertising id.

**Photos, in this build.** The app's composer posts words only (Social Task 8c: photo posts from the app wait on the photo store's handshake). The server can hold a post photo and the feed shows one, so the declaration below includes them; photos are already declared for the Gallery, so the photo rows only widen.

## What Social stores

| Data | Where | Who sees it | Deleted with the account? |
|---|---|---|---|
| Display name (chosen by the person, 1–40 characters), bio (≤160), a random public id, who may see the profile | `social_profiles` | Members of a shared club, or followers too if the person chose "Everyone" | Yes |
| "I am 18 or older" and the rules version accepted, each with its time | `social_profiles` | Nobody; kept as the record of consent | Yes |
| Posts (≤500 characters), and automatic posts for a confirmed match or a rank-up | `social_posts` | As the profile | Yes |
| Post photos | `player_photos` with `purpose = 'social'`, the file in our photo store | With the post, once the image check has approved it | Yes, the file too |
| Comments (≤300), replies (one level, with which comment they answer) and kudos; whether and when an author edited their post or comment (the earlier words are not kept) | `social_comments`, `social_kudos`, `social_posts` | Whoever can see the post | Yes (a reply someone else wrote to you stays, with the link to your comment cleared) |
| Follows | `social_follows` | Counts on a profile | Yes, both ways |
| Tags (who is tagged in a post or comment) | `social_tags` | The tagged person and whoever can see the post | Yes (deleted with the account; export lists the tags you were given) |
| Blocks | `user_blocks` | Only the person who blocked | Yes, both ways |
| A club switching a person off in its space | `social_club_bans` | That club's admins | Yes (the row about them; a ban they made as an admin stays, without their id) |
| Reports a person files: the reason, and optional details (≤1,000) | `content_reports`; the details are stored only sealed (`MODERATION_KEKS`) | Moderators | The report stays with no reporter and no details |
| What a moderator did | `moderation_actions` (ids and a short reason, never the content) | Platform moderators | **Kept** |
| A suspension, with keyed fingerprints of the email and phone (not the values) | `player_suspensions` | Platform moderators | **Kept**, so signing up again stays suspended |
| For a child-safety report only: a sealed copy of the reported words and the author's account id | `moderation_evidence` | Opened only by a platform moderator | **Kept** |

Not collected by Social: location, contacts, private messages (there are none), a new profile photo (Community shows the profile picture the person already set in their account, never a separate one), a date of birth (the 18+ answer is a yes, not a date).

## Google Play: Data safety rows

Add or widen these in lane N's table. "Shared" uses Google's definition, which leaves out service providers working for us.

| Category → type | Collected | Shared | Required or optional | Purposes | Note |
|---|---|---|---|---|---|
| **App activity → Other user-generated content** | Yes | No | Optional (only if the person joins Social) | App functionality | **Widen** the existing row: posts, comments, kudos, bio, reports. Lane N's row covers match statistics from Vision |
| **Photos and videos → Photos** | Yes | No | Optional | App functionality | **Widen**: add "photos attached to posts". Videos stay No |
| **Personal info → Name** | Yes | No | Optional | App functionality | Add "a display name chosen for Social". Real names are not shown in Social |
| **Personal info → User IDs** | Yes | No | Required | App functionality, account management | Add "a random public id for the social profile" |
| **App activity → App interactions** | Yes | No | Optional | App functionality | Add "follows, kudos, blocks" |
| **Personal info → Other info** (the 18+ confirmation) | **To confirm with lane N**: a yes with a time is not an age or a birth date. If Play's reviewer reads it as "other personal info", declare it: collected, not shared, required to join Social, app functionality | | | | |
| **Messages → Other in-app messages** | Unchanged | | | | Social has no messages. Comments are public to whoever sees the post and are declared as user-generated content |

Overview questions: unchanged. Deletion: the in-app delete and the public web page also remove Social data (the "Deleted with the account?" column above is what the page must say). **To confirm with lane N:** that the public deletion page's text lists the three things kept (the moderation record, a suspension, child-safety evidence) and why.

## Apple: App Privacy labels

| Data type | Collected | Linked to the user | Used for tracking | Purposes |
|---|---|---|---|---|
| **User Content → Photos or Videos** | Yes (post photos) | Yes | No | App Functionality |
| **User Content → Other User Content** (posts, comments, bio, reports) | Yes | Yes | No | App Functionality |
| **Contact Info → Name** (the display name) | Yes | Yes | No | App Functionality |
| **Identifiers → User ID** (the public id) | Yes | Yes | No | App Functionality |
| **Usage Data → Product Interaction** (follows, kudos) | **To confirm with lane N** how the existing bookings and match rows are declared; declare these the same way | Yes | No | App Functionality |

"Data Used to Track You": **none**. No App Tracking Transparency prompt.

**The privacy manifest** (`apps/native/ios/App/App/PrivacyInfo.xcprivacy`, lane N's) already listed email address, name, photos or videos and device id. Social's lines were added on 30 Nov 2026 (a `[lane N]` commit): `NSPrivacyCollectedDataTypeOtherUserContent` (posts, comments, bio, reports) and `NSPrivacyCollectedDataTypeUserID` (the public id), each linked, not tracking, purpose `NSPrivacyCollectedDataTypePurposeAppFunctionality`. Photos or videos and the name were there already. Product interaction (follows, kudos) is left out of the manifest until lane N decides how the existing bookings and match rows are declared (the table above).

## Service providers that touch Social data

| Provider | What it gets | Declared as shared? |
|---|---|---|
| The database and hosting providers | Everything above | No (service provider) |
| The photo store | Post photo files | No (service provider) |
| Google Cloud Vision SafeSearch (`lib/photo-moderation.ts`), when `GOOGLE_VISION_ENABLED=1` | Each post photo, for the automated check | No (service provider). **To confirm with lane H**: that the privacy policy names it, and that Google's terms for the Vision API keep it a processor |
| The email sender | An alert to the platform moderators: a reason and a link, never the content | No |

## The privacy policy must say the same

The app's privacy policy isn't published yet (the website's notice covers the website only and says the apps' policy comes before clubs go live). When it is written it needs, for Social: what the table "What Social stores" lists; that a display name and posts are seen by other players; the image check and its provider; that reports are confidential and their details sealed; what is kept after deletion and why; the safety contact (`SAFETY_CONTACT_EMAIL`). **To confirm with the owner and counsel.**

## The Marketplace

Added 30 Nov 2026 (Marketplace plan Task 7b), from the built screens (Task 7a), the tables (`0031`–`0035`, numbered `0028`–`0032` before the merge) and the delete path (`forgetMarket`, Task 5). Re-check against the build before submitting.

**The short answer.** The Marketplace adds **user content: listings, listing photos, public questions and answers**, and **requests to buy**. All of it is **linked to the account**, **not used for tracking**, used for **app functionality** only, and nothing is sold. **No payment goes through the app.** One thing is new in kind: **a person's email address is given to one other person**, the buyer or seller they agreed a sale with, and only after both have acted (the buyer sends a request after reading "If the seller accepts, they'll get your email address, and you'll get theirs", and the seller accepts). On a club's listing the buyer's email goes to the club's owners and admins, and the buyer gets the club's contact address.

| Data | Where | Who sees it | Deleted with the account? |
|---|---|---|---|
| A Marketplace name (1–40), a random public id, "I am 18 or older" and the rules version, each with its time | `market_members` | The name and id: members of the person's clubs, with each listing and question | Yes |
| Listings: title, description, price, category, condition, sport, a town typed by the person (never an address or a device location) | `market_listings` | Members of the club it was listed in, while it is active | Yes |
| Listing photos | `player_photos` with `purpose = 'market'`, the file in our photo store | With the listing, once approved | Yes, the file too |
| Public questions (≤300) and the seller's answers (≤600) | `market_questions` | Whoever can see the listing | Yes (their questions, and every question on their listings) |
| Requests to buy, with the time the buyer agreed to share their email | `market_commitments` | The seller (the buyer's Marketplace name) and the buyer | Yes |
| In-app notices (ids and a kind, no words) | `market_notices` | The person | Yes |
| **The email address**, given to the confirmed buyer or seller when they press Contact | Read from the account at that moment, not copied | The one other person (or the club's admins) | The address goes with the account; a copy the other person already has in their email app is theirs |
| A record of each Contact press: the listing id, who pressed, whose email or which club's (ids and a time, no email) | `market_contact_reveals` | Platform moderators | **Kept** (to trace misuse of someone's email), ids only |
| Reports and what moderators did | As for Social | Moderators | As for Social |

Not collected by the Marketplace: payment details (there are no payments), a delivery address, a device location, messages (there is no chat).

**Google Play rows** (add or widen in lane N's table, with Social's above):

| Category → type | Collected | Shared | Required or optional | Purposes | Note |
|---|---|---|---|---|---|
| **App activity → Other user-generated content** | Yes | No | Optional (only if the person joins the Marketplace) | App functionality | **Widen**: listings, questions, answers, requests to buy |
| **Photos and videos → Photos** | Yes | No | Optional | App functionality | **Widen**: "photos of items listed for sale" |
| **Personal info → Email address** | Yes (already declared for the account) | **To confirm with lane N**: Google's "shared" leaves out transfers "initiated by the user" that they reasonably expect. The email goes to one person only after the user sends a request (buyer) or accepts one (seller), with the sentence shown first, so we read it as user-initiated and **not shared**; say so in the form's notes. If lane N or counsel read it otherwise, declare it shared, purpose app functionality | Required | App functionality | The rows' wording: "given to the person you agree a sale with" |
| **Personal info → Name** | Yes | No | Optional | App functionality | Widen: "a name chosen for the Marketplace" |
| **Personal info → User IDs** | Yes | No | Required | App functionality | Widen: "a random public id for the Marketplace" |
| **Location** | **No** | | | | The town is typed by the person as part of a listing (user content); the app never reads the device's location for it |
| **Financial info → Purchase history** | **To confirm with lane N**: a request to buy is not a purchase made in or through the app, and no payment is recorded. Declare it only if lane N reads requests as purchase history | | | | |

**Apple App Privacy labels** (with Social's above):

| Data type | Collected | Linked | Tracking | Purposes |
|---|---|---|---|---|
| **User Content → Photos or Videos** | Yes (listing photos) | Yes | No | App Functionality |
| **User Content → Other User Content** (listings, questions, answers, requests) | Yes | Yes | No | App Functionality |
| **Contact Info → Email Address** | Yes (the account's; given to the agreed trade partner at the user's action) | Yes | No | App Functionality |
| **Contact Info → Name**, **Identifiers → User ID** | Yes (the Marketplace name and id) | Yes | No | App Functionality |
| **Purchases → Purchase History** | **To confirm with lane N**, as above | | | |

"Data Used to Track You": still **none**.

**The privacy manifest** (`apps/native/ios/App/App/PrivacyInfo.xcprivacy`) needs **no new line**: email address, name, photos or videos, other user content and user ID are all there already, each linked, not tracking, for app functionality. The manifest lists types collected, not who sees them, so the email given to a trade partner adds nothing there. If lane N declares purchase history (above), `NSPrivacyCollectedDataTypePurchaseHistory` is added then, in a `[lane N]` commit.

**Service providers:** the same as Social's (database and hosting, the photo store, the image check when `GOOGLE_VISION_ENABLED=1`). The Marketplace sends no email; an email between buyer and seller is sent by them, from their own email app.

**The privacy policy**, when written, must also say: that a Marketplace name, listings, photos, questions and answers are seen by members of the person's clubs; that the email is given to the confirmed trade partner and when; that the Contact record is kept, ids only, and why; and that Luvallplay is not a party to the sale and takes no payment.

## To confirm

- **Lane N (Marketplace):** the email "shared" reading, purchase history, and that `docs/store/data-safety.md` gains the Marketplace lines in the release that puts it in the build.
- **Lane N:** the rows marked above; that `docs/store/data-safety.md` gains these lines in the Social release; the privacy manifest.
- **Lane H:** the Vision SafeSearch line.
- **Before submitting:** the delete path (`forgetSocial`, Task 6) was built after this sheet was first written; check its tables against "What Social stores" before submitting.
