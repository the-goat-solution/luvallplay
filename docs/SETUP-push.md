# Setting up push notifications (for the owner)

Push notifications go to the store app through Firebase Cloud Messaging. Until every step below is done, nothing is sent and nothing breaks: each missing piece simply leaves push off.

**Never paste a key or a key file into a chat, an email or a pull request.** Each one goes straight into the settings page named below.

## 1. The key that seals phone addresses: `PUSH_KEKS`

A phone's push address is encrypted before it is stored. This is the key for that. You make it yourself:

1. On your own computer, open a terminal and run:

   ```
   node -e "console.log('k1:' + require('crypto').randomBytes(32).toString('base64'))"
   ```

   It prints one line that starts with `k1:`.
2. Vercel → the **website project** (the one that serves the API) → **Settings → Environment Variables** → add:
   - Name: `PUSH_KEKS`
   - Value: the whole line, including `k1:`
   - Environment: **Production** only
3. Keep a copy in your password manager. If this key is lost, phones simply register again the next time the app opens; nothing else is affected.

To change the key later, put the new one first and keep the old one after a comma (`k2:…,k1:…`): old addresses still open, new ones use the new key.

## 2. The key that lets the server send: `FCM_SERVICE_ACCOUNT`

1. Firebase console → the **Luvallplay** project → ⚙️ **Project settings → Service accounts → Generate new private key**. A `.json` file downloads.
2. Vercel → the same website project → **Settings → Environment Variables** → add:
   - Name: `FCM_SERVICE_ACCOUNT`
   - Value: the **whole contents** of that `.json` file, pasted as they are
   - Environment: **Production** only
3. Delete the downloaded file from your computer once it is saved in Vercel (or keep it only in your password manager).
4. Redeploy the website project so it picks the settings up.

Without this setting the server has no sender: the push channel reports "unavailable" and other channels (email) carry on as before.

## 3. iPhone and iPad: the Apple side (Firebase)

Android needs nothing more than steps 1 and 2. For iPhones, Firebase hands notifications to Apple, so it needs two more things from you:

1. **The iOS app in Firebase.** Firebase console → the **Luvallplay** project → ⚙️ **Project settings → General → Your apps → Add app → iOS**, using the iOS app's bundle ID (the same one as in the Apple Developer account). Download the **`GoogleService-Info.plist`** file it offers, then open it in a text editor and paste its **whole contents** into a GitHub secret named `GOOGLE_SERVICE_INFO_PLIST` (repository → **Settings → Secrets and variables → Actions → New repository secret**). The iOS build uses it; it is never committed to the repository.
2. **An APNs key, so Firebase may send through Apple.** Apple Developer account → **Certificates, Identifiers & Profiles → Keys → +**, tick **Apple Push Notifications service (APNs)**, create it and download the **`.p8`** file (Apple only lets you download it once; keep it in your password manager, with its Key ID and your Team ID). Then Firebase console → **Project settings → Cloud Messaging → Apple app configuration → APNs authentication key → Upload**, and give it the `.p8` file, the Key ID and the Team ID.

Without these, Android phones still get notifications and iPhones simply get none.

## What each person can choose

Push is only one of three ways a person can be told. In **Settings → How you're notified** each person chooses, for their whole account:

- **Email** (on by default; as before),
- **Messages in the app** (on by default): reminders and notices appear in a "Notifications" conversation in their Inbox,
- **Push on this phone** (off until they turn it on, then per kind as above; Community's kind is on until switched off).

How notifications are built, and what to do when a new feature needs one: `docs/NOTIFICATIONS.md`.

Nothing is sent from a preview or test deployment: push only goes out from production.

## What is still switched off after this

- Club announcements only go out on the new channels when `MESSAGE_CHANNELS` is `on`, which is a separate decision of yours.
- The store app itself needs its Firebase file at build time (the Android build's own step; see `apps/native/README.md`).
