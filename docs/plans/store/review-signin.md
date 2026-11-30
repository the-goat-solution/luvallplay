# Store review sign-in code

Build plan §4.3, Apple 2.1 (completeness): App Review and Play review need to sign in. We sign in with emailed codes, and reviewers can't read our email. So one **review address** can sign in with a **fixed code** that works only for that address.

Code: `apps/web/lib/review-signin.ts`. Tests: `apps/web/tests/review-signin.test.ts`.

## How it works

- Two environment variables:
  - `REVIEW_SIGNIN_EMAIL`: the review account's address.
  - `REVIEW_SIGNIN_CODE_SHA256`: the hex SHA-256 of the code (64 hex characters). The code itself is never stored anywhere.
- **The feature is off unless both are set and well formed.** If either is missing, or the hash isn't 64 hex characters, nothing changes.
- The reviewer uses the normal sign-in screen: enter the review address, tap to get a code, then type the fixed code.
  - Asking for a code for the review address sends **no email**. The request is still recorded and limited like any other.
  - The typed code is checked by the normal code check (`verifyEmailCode` in `lib/player-auth.ts`). The try is counted **before** the code is compared, so the usual limits apply: 5 tries per code, 20 per hour and 50 per day per address, 3 code requests per 15 minutes, and the per-IP limits on the routes. The real emailed code also still works.
  - The fixed code works only for the review address, after the address and the code are normalised (case and spaces ignored). The comparison runs in constant time (`crypto.timingSafeEqual`).
- **The review account can never be an admin or owner.** Granting it a club role (owner, admin or coach) or platform admin is refused. Any role row it has anyway gives no access, and a pending admin invite for its address is never applied. This holds only while `REVIEW_SIGNIN_EMAIL` is set. Once you turn the feature off, the address is an ordinary account again.

## Setting it up (Vercel Production)

1. **Choose the address.** Use an address we control and nobody else uses, for example a dedicated `appreview@` mailbox or alias on our domain. Don't use a staff member's own address. That account can't hold admin, so a real admin would lose access.
2. **Choose a code.** The sign-in screen takes **6 digits**, so the code must be exactly 6 digits. Pick it at random, not `123456` or a date:

   ```sh
   node -e 'console.log(String(require("crypto").randomInt(0, 1e6)).padStart(6, "0"))'
   ```

   Keep the code only in the store consoles' review fields (App Store Connect → App Review Information → Sign-in information; Play Console → App content → App access) and the team's password manager. Don't put it in this repository, in chat or in a ticket.
3. **Hash the code.** Run this on your own machine, typing the code in place of `NNNNNN`. Use `printf`, not `echo`, so no newline is hashed:

   ```sh
   printf '%s' 'NNNNNN' | shasum -a 256 | cut -d' ' -f1    # macOS
   printf '%s' 'NNNNNN' | sha256sum | cut -d' ' -f1        # Linux
   ```

   You get 64 hex characters. To keep the code out of your shell history, put a space before the command, or run `read -s CODE; printf '%s' "$CODE" | shasum -a 256` instead.
4. **Set both variables in Vercel, Production only.** Open Project → Settings → Environment Variables. Add `REVIEW_SIGNIN_EMAIL` (the address) and `REVIEW_SIGNIN_CODE_SHA256` (the hash), and tick **Production** only. Mark both **Sensitive**. Or use the CLI:

   ```sh
   vercel env add REVIEW_SIGNIN_EMAIL production
   vercel env add REVIEW_SIGNIN_CODE_SHA256 production
   ```

   Then **redeploy production**. Environment variables only take effect on a new deployment.
5. **Create the account and seed its data.** Sign in once with the address and the code, and fill in the profile. Then add the demo data and club memberships the review notes describe. Don't grant it any admin role; the app refuses anyway.
6. **Check it.** Sign in on a production build with the address and the code. Then type a wrong code and check it's refused. Then try the code with any other address and check that it's refused too.
7. **Fill in the store consoles.** Enter the address and the code, plus a note: "Sign-in uses a one-time code. For this review account, enter the fixed code above instead of waiting for an email."

## Changing the code

Choose a new code, hash it (steps 2–3), replace `REVIEW_SIGNIN_CODE_SHA256` in Vercel, redeploy, then update the store consoles. The old code stops working once the new deployment is live.

## Turning it off

Remove **either** variable (removing both is clearer) from Vercel Production, then **redeploy**. The fixed code stops working and the address goes back to ordinary email codes. Do this when review is finished if no further review is expected, or straight away if the code may have leaked.

Turning it off also lifts the admin guard for that address. If the account should stay locked down, delete it or leave it without any role.

## Where to look

- Each sign-in with the review code logs `[auth] store review sign-in code used` (neither the code nor the address is logged).
- Attempts are counted in `auth_codes.attempts`, the same as for every other address.
