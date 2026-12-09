# Play Console for 2.1.3: App access and user-generated content

These Play Console pages have no API, so the owner fills them in by hand from this sheet (the Store listing workflow covers only the listing, the build and the release). Written 9 Dec 2026 for 2.1.3, the first store version with the Marketplace.

## App content → App access

1. Choose **"All or some functionality is restricted"**.
2. **Add instructions**, one entry:

| Field | What to enter |
|---|---|
| Name | `Three Wolves review account` |
| Username, email address or phone number | The review address, the value of `REVIEW_SIGNIN_EMAIL` in Vercel Production (`luvallplay` project) |
| Password | The 6-digit review sign-in code, from the password manager. **Never** in this repository or in chat |
| Any other information required to access your app | The text below (under 500 characters) |
| "No other information is required" | Leave unticked |

```
Sign-in uses a one-time code. Enter the email above, tap to get a code, then type the 6-digit code above (no email is sent). The account is a member of Three Wolves Badminton Club. Marketplace: Home > Across Luvallplay > From players > Join the Marketplace (confirm 18+ and accept the rules). Community: second tab > Join. Please don't delete the account.
```

3. Tick **"Allow Android to use the credentials you provide for performance and app compatibility testing"** only if you are happy for Google's automated tests to sign in with it (fine: the account can't be an admin, `docs/plans/store/review-signin.md`).
4. Save.

## User-generated content

Play has **no separate "User-generated content" form**: the UGC policy is checked against the app itself, the content rating answers and the review notes. What it asks for is already in the app (terms accepted before posting, in-app report and block on every item, moderation, a way to remove people) and in the App Review notes (`app-store-en.md`, "USER-GENERATED CONTENT"). The form work is in the content rating questionnaire:

### App content → Content rating → Edit questionnaire

Change only these answers (the rest stay as in [`../plans/store/age-rating.md`](../plans/store/age-rating.md)), then submit. The rating should stay **Mature 17+**; take what the questionnaire gives.

| Question (wording varies) | Answer |
|---|---|
| Does the app allow users to interact or exchange content? | **Yes** (already): posts, comments, listings, listing photos, public questions and answers |
| Does the app share the user's personal information with other users? | **Yes**: only at the user's action. When a seller accepts a buyer's request, the two get each other's email address; the buyer is told before sending |
| Does the app share the user's current physical location with other users? | **No**: a listing has a town the seller types, never a location |
| Does the app allow users to purchase digital goods? | **No** |
| Can users buy physical goods? (if asked) | **No payment in the app.** Answer Yes only if the question is whether users can arrange to buy things from each other |
| Unrestricted internet access | **No**: links and contact details are refused in listings |

### Moderation (for the review notes and the policy)

- **Marketplace moderator: Timba (owner, 9 Dec 2026)**, covering the 24-hour response goal. Social's child-safety lead stays as in [`../plans/store/child-safety-process.md`](../plans/store/child-safety-process.md).
- The moderator's sign-in email must be in `PLATFORM_MODERATOR_EMAILS` (Vercel Production) to get report alerts and the platform moderation queue.

## Also on Play for 2.1.3

- **Data safety:** [`data-safety.md`](./data-safety.md) (the CSV is unchanged; widen the descriptions, Other info optional for Social or the Marketplace).
- **Release:** the Store listing workflow, `play_release` (staged or full), once these pages are saved.
