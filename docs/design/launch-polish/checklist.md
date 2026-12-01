# Launch polish checklist (W5): the signed-out screens, task 5.1

Sized as a set of four pages (SignIn, Welcome, Invite, Handover): the whole phase. Reference chosen (level 7, nobody named one): `screens/SignIn.tsx`, because Invite and Handover import `SignedOutPage` and `SignInForm` from it. Family: the signed-out screens (SignIn, Invite, Handover share the frame); Welcome is a shell screen but follows the same card/field/actions pieces. Files read: about 14; searches: about 12.

Tree of the reference:

```
SignedOutPage (div.signed-out)
  header.signed-out-head      hero in --primary-strong; h1 = club name or brand; p.tagline
  main.signed-out-main        column, max 28rem, overlaps the hero by 3rem
    form.card.stack           h2.title, p.muted, label.field > span + input, Notice, button.button-primary
  footer.signed-out-foot      OnLuvallplay (club look only)
```

| # | Position | Convention | Settled by |
|---|---|---|---|
| 1 | Page frame | `SignedOutPage` for every signed-out screen; copy that explains the screen goes in the hero (`lead`) or a `.card`, never loose in `.signed-out-main` (it overlaps the dark hero by 3rem) | level 4 (3 of 3 signed-out screens use the frame); the loose text was the drift |
| 2 | Heading | one `h1` (club name or brand) in the hero, card titles are `h2.title`; Welcome has its own `h1` (a shell screen) | level 4 |
| 3 | Form | `form.card.stack` with `noValidate`; fields are `label.field > span + input` | level 4 (SignIn, Welcome) |
| 4 | Primary action | `button.button-primary`, disabled while busy or the field is empty, busy label swaps ("Sending…") | level 4 |
| 5 | Secondary action | `button.button-quiet` (underlined link look), `a.button.button-quiet` for navigation | level 4 |
| 6 | Errors | shared `Notice tone="error"` (`role=alert`), message through `t()` keys; no inline field errors | level 4 |
| 7 | Status text | `role=status aria-live=polite`; on a card, never bare on the hero (Handover) | level 4 |
| 8 | Inputs | email: `type=email`, `autoComplete=email`, `inputMode=email`, `autoCapitalize=none`; code: `inputMode=numeric`, `one-time-code`, `maxLength=6`; Welcome: `given-name`/`family-name`; font >= 16px | level 4 |
| 9 | Tap targets | `.button` min-height 3rem, inputs min 3rem | tokens (app.css) |
| 10 | Colour and type | theme tokens only (`--primary-strong`, `--on-primary-strong`, `--ink`, `--ink-muted`, `--text-*`), no new literals; Apple's black/white button is the one allowed exception | theme (packages/ui) |
| 11 | Words | every string through `packages/i18n` en + vi; new strings: none (reused `getapp_later` "Not now" / "Để sau") | the first-screen JS budget has about 3 bytes of room |
| 12 | Safe areas | `env(safe-area-inset-*)` on head, main and foot | existing |

# Admin site (W7, task 7.5): `apps/web/app/admin/(console)`

Reference: the Admins page (`people/admins/page.tsx`), which already uses every kit piece. Family: every admin screen, in the frame of `components/admin/shell/AdminShell.tsx`.

| # | Position | Convention |
|---|---|---|
| 1 | Page frame | `div.page` (`admin.module.css`), `PageHeader` (title = menu label, one-sentence subtitle), then `Section`s |
| 2 | Words | every string through `adminText()` (server) or `useAdminText()` (client): `packages/i18n/src/admin.ts`, en + vi; the ratchet in `tests/admin-i18n.test.ts` is 0 |
| 3 | Tables | `DataTable` with a `caption`; cards on phones; an `EmptyState` that says what to do; filters are a GET form with the state in the URL; paging as `nav` with Previous / Next and "Page n of m" (see `audit/page.tsx`) |
| 4 | Forms | `TextField`/`SelectField` or `label.field`; one primary `kit.btn`; actions that change or remove ask first (`confirmMessage`) |
| 5 | Feedback | toast via `?toast=` / `?toastError=`; errors on the page with `Notice tone="error"` |
| 6 | Colour | the club's theme variables (`--primary`, `--accent`), never a club typed into a page; small text 4.5:1 or better |
| 7 | Frame accessibility | skip link to `#admin-main`, named menu landmark, the page's `lang`, closed phone menu out of the tab order, focus into and out of the phone menu, focus ring on every control (`tests/admin-shell-a11y.test.ts`) |
| 8 | Errors | 403 and 404 are admin pages inside the frame (`forbidden/page.tsx`, `not-found.tsx`, `[...missing]`) |
