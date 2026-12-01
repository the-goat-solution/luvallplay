# 5 Foxes: a made-up second club for testing (copies only)

`apps/web/scripts/db/seed-five-foxes.mjs` makes "5 Foxes Badminton Club" (slug `five-foxes`, Whanganui). It looks like a real club: play days, 25 made-up members on `@foxes.example`, memberships, Arena games and ranks, a shop, inbox threads, Social and the Marketplace. It is for testing several clubs, Social and the Marketplace. The script's header lists everything it makes.

## The Marketplace

5 Foxes has the Marketplace on, and ten of its made-up members have joined it. They sell seven things, each with a town in or near Whanganui:

- "Victor Thruster K 9900, 3U, strung at 26 lbs" (Whanganui) and "Beginner racquet, light, with cover" (Whanganui);
- "Li-Ning court shoes, women's size 39" (Marton);
- "Yonex Pro racket bag, holds 9 racquets" (Whanganui);
- "Aerosensa 30 feather shuttles, 3 tubes" (Whanganui);
- "BG80 string reel, about half left" (Bulls) and "Towel grips, pack of 4, never opened" (Hāwera).

The club sells "Spare club racquets, set of 4" with the Club badge; a buyer the club accepts gets the club's address, `hello@foxes.example`. Two listings have a question with its answer, and one made-up member has asked to buy the shuttles (the seller hasn't answered yet).

With `--market-for three-wolves`, the script also switches the Marketplace and Moderation on for Three Wolves and makes **three made-up members of Three Wolves** (`wolves.<name>@foxes.example`, kept off the club's boards), each with one listing: "Yonex Nanoflare 700, 4U, light and fast" (Christchurch), "Victor court shoes, size 44, one season old" (Rolleston) and "Overgrips, bundle of 12, mixed colours" (Rangiora). No listing is ever made for a real person's account, the owners' included. For another club, `--market-for <slug>` switches it on and makes nobody.

Listings last 30 days from the day the Marketplace part was first made, as everyone's do. To start them again, remove and re-run the seed. A 5 Foxes seeded before the Marketplace existed gets its listings on the next `--apply`, once.

The photos are rows only: approved listing photos holding a flat drawing as a `data:` URL, with no file anywhere. The app shows only `https` photos, so the listings show the picture placeholder.

## The rule

No second club's rows go in the shared production database until Phase 3 step 11 is live and quiet: `TENANT_SCOPE=enforce` with `APP_DATABASE_URL` set (audit C1, C6, C7; `phase-3-runbook.md` §11). Production runs `TENANT_SCOPE=shadow` today, so **run this only on a copy**: a Neon branch of production, or a preview's own database. The script exits with code 2, having written nothing, when the target looks like production:

- `VERCEL_ENV=production`;
- the host is production's endpoint (`ep-shiny-rain-a76n3kg6`, pooled or direct), for `POSTGRES_URL` or `APP_DATABASE_URL`;
- `PRODUCTION_DATABASE_HOSTS` is not set, or the host is in it. This is the preview rule from `lib/db-switch.ts`: the copy has to prove it isn't production;
- the database has no copy marker (see step 2 below).

Production is allowed only with `TENANT_SCOPE=enforce`, `APP_DATABASE_URL` set and `--production-ok-step-11-live`. Even then the owner approves the run first.

## Running it on a Neon branch

1. In the Neon console, make a branch of `main` (for example `five-foxes-test`) and copy its **direct** connection string.
2. In the Neon SQL editor, **on that branch**, add the copy marker:
   ```sql
   INSERT INTO player_settings (key, value) VALUES ('database_copy', 'five-foxes-test branch, <date>, <who>');
   ```
3. From `apps/web`, do a dry run first. It writes nothing and prints what it would make:
   ```bash
   export POSTGRES_URL='<the branch's direct connection string>'
   export PRODUCTION_DATABASE_HOSTS='ep-shiny-rain-a76n3kg6.ap-southeast-2.aws.neon.tech'
   node --import ./tests/register.mjs scripts/db/seed-five-foxes.mjs \
     --member-email '<owner 1 email>' --member-email '<owner 2 email>' --social-for three-wolves --market-for three-wolves
   ```
4. Run the same command again with `--apply` added. A second `--apply` changes nothing.
5. The script prints `SOCIAL_PILOT_TENANTS=<ids>` and `MARKET_PILOT_TENANTS=<ids>`. Set both on the preview deployment that uses the branch, then redeploy. To serve 5 Foxes, give that preview `TENANT_SLUG=five-foxes`; for Three Wolves, keep `three-wolves`.

Add `DB_DRIVER=neon-ws` when the machine can only reach Neon through an HTTPS proxy.

## How the owners sign in

The owners sign in with their own accounts, exactly as they do now. The script finds them by email and adds a 5 Foxes club membership and an active Thursday membership. It never creates or changes their accounts. An owner who already has a Social profile sees 5 Foxes posts straight away. One without a profile joins Social in the app as usual.

The made-up members can't sign in: they have no password and no session, and their addresses can't receive mail. The script sends nothing (no email, text or push) and puts nothing in any outbox table.

## Removing it

```bash
node --import ./tests/register.mjs scripts/db/seed-five-foxes.mjs --remove          # dry run
node --import ./tests/register.mjs scripts/db/seed-five-foxes.mjs --remove --apply
```

This removes the club and everything in it, including the owners' 5 Foxes memberships, plus the 25 made-up accounts, the made-up Three Wolves members, their Social and Marketplace rows, and every listing they made. Anything people did with those listings (questions, requests to buy, reports, the record of a Contact press) goes too; if a moderator acted on a report about one, the script stops and removes nothing. Other clubs' Social, Moderation and Marketplace switches go back to how they were. A real account's own Marketplace membership (if an owner joined) stays, as their Social profile does. Nothing else is touched. Deleting the Neon branch also removes all of it.
