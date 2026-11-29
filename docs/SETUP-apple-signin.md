# Setting up Sign in with Apple (the iOS store app)

App Review asks for Sign in with Apple because the app offers another way to sign in (the email code). The code is in place (build plan §4.8, Phase 5 step 12) and **stays off until every step below is done**: until then the server tells the app it isn't available, the iOS app shows no Apple button, and nothing about signing in changes for anyone.

What switches it on, all three together:

1. the Apple settings below are in the hosting environment;
2. migration `0021_player_identities` has run on the production database (lane T's queue, with your go-ahead);
3. an iOS build made after this change (it has the Sign in with Apple capability).

A browser and the Android app never show the button, whatever is set.

## 1. Apple Developer: the capability and a key (once)

You need the Apple developer account of team `75XLUPLLJ9`.

1. [developer.apple.com/account](https://developer.apple.com/account) → **Certificates, Identifiers & Profiles → Identifiers** → `com.luvallplay.app` → tick **Sign In with Apple** → leave "Enable as a primary App ID" → **Save**. (The iOS release workflow signs automatically, so the next build's profile includes it.)
2. **Keys → +** → name it `Luvallplay Sign in with Apple` → tick **Sign in with Apple** → **Configure** → primary App ID `com.luvallplay.app` → **Save → Continue → Register**.
3. **Download** the key (`AuthKey_XXXXXXXXXX.p8`). Apple lets you download it **once**: keep it in your password manager. The 10 characters in the file name are the **Key ID**.

Never paste the key into a chat or commit it.

## 2. Apple Developer: email to hidden addresses

People may choose **Hide My Email**: their account's address is then `…@privaterelay.appleid.com`, and Apple forwards mail only from senders you register. Without this, sign-in codes and club emails to those people are dropped.

**Certificates, Identifiers & Profiles → Services → Sign in with Apple for Email Communication → Configure** → add the sending domain (the domain of the `EMAIL_FROM` address, e.g. the club's or Luvallplay's) and that exact from-address. The domain's SPF must pass (Resend's DNS records already do this for a verified domain).

## 3. The hosting environment's settings (production)

Vercel → the web project → **Settings → Environment Variables**, environment **Production**:

| Name | Value |
|---|---|
| `APPLE_SIGNIN_CLIENT_IDS` | `com.luvallplay.app` (**set in production, 29 Nov 2026**) |
| `APPLE_TEAM_ID` | `75XLUPLLJ9` (**set in production, 29 Nov 2026**) |
| `APPLE_SIGNIN_KEY_ID` | the Key ID from step 1.3 (10 characters) |
| `APPLE_SIGNIN_PRIVATE_KEY` | the whole text of the `.p8` file, including the `BEGIN`/`END` lines |
| `APPLE_TOKEN_KEKS` | `apple1:` followed by 32 random bytes in base64: run `openssl rand -base64 32` and paste its output after `apple1:` |

Mark them **Sensitive**. Then redeploy production (Deployments → the latest → Redeploy) so the server reads them.

What each is for: the client id is who Apple's sign-in token must be for; the team, key id and key sign the short "client secret" Apple asks for when the server swaps a sign-in's code for a refresh token and when it revokes that token on account deletion (App Review guideline 5.1.1(v)); `APPLE_TOKEN_KEKS` seals that refresh token before it is stored, with its own key. If any is missing or malformed, Sign in with Apple stays off.

**Hanoi:** leave all of them unset. The regional services check (`packages/core/src/regional-services.ts`) keeps Sign in with Apple switched off there until there is a written decision.

## 4. Try it (TestFlight)

Actions → **iOS release** → Run workflow → tick **upload**. On a phone with the TestFlight build: the sign-in screen shows **Sign in with Apple** above the email. Sign in, then in Settings delete the account: Apple's **Settings → [your name] → Sign-In & Security → Sign in with Apple** no longer lists Luvallplay.

In App Store Connect's review notes, say that Sign in with Apple is offered next to the email code on the first screen.

## How it works (for the record)

- The app asks Apple with a fresh random nonce (Apple gets its SHA-256); the server checks Apple's signed token (Apple's keys, issuer, audience, expiry, age under 10 minutes, nonce), and uses each token once.
- The account: the one already linked to that Apple ID; otherwise the account with the email Apple vouches for (a hidden relay address matches only an account that already has it); otherwise a new account, which joins the club as an email-code sign-in does. An email Apple doesn't vouch for is never used. Apple sends the name only the first time; it fills an empty name only.
- Deleting the account (in the app or on the website) revokes the link with Apple and removes it.
- Code: `apps/web/lib/apple-signin/`, `apps/web/lib/app-apple.ts`, `apps/app/src/screens/signin/AppleSignIn.tsx`, `apps/native/ios/App/App/SignInWithApple.swift`.
