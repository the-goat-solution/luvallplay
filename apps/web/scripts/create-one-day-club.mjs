// One-off: creates "One day or day one" through the wizard's own createClub
// (lib/onboarding/create-club.ts), as the app's role under row-level security,
// the same way tests/onboarding-db.test.ts does. Run once; a second run changes nothing.
//   OWNER_URL=<direct owner url> node --import ./tests/register.mjs scripts/create-one-day-club.mjs [--apply]
import { dbClient } from "./db-client.mjs";
import { MODULES } from "@luvallplay/modules";
import { readDraft } from "@luvallplay/core/onboarding";
import { createClub } from "../lib/onboarding/create-club.ts";
import { slugAvailable, startOnboarding, saveAnswers, getOnboarding } from "../lib/onboarding/store.ts";
import { scopeClient } from "../lib/tenant-scope.ts";
import { setRoleByEmail } from "../lib/admin-roles.ts";

const apply = process.argv.includes("--apply");
const c = await dbClient(process.env.OWNER_URL, "create-one-day-club");
await c.connect();
const one = async (t, p = []) => (await c.query(t, p)).rows[0];
const MODS = MODULES.map((m) => ({ id: m.id, core: m.core, requires: m.requires, payments: m.payments, paymentModes: m.paymentModes, availability: m.availability }));
const draft = readDraft({
  club: { name: "One day or day one", shortName: "One day or day one", slug: "one-day-or-day-one", sport: "badminton", country: "VN", city: "Quận 3, Thành phố Hồ Chí Minh", timezone: "Asia/Ho_Chi_Minh", languages: ["vi"] },
  owner: { name: "Nguyễn Phong Thái", email: "kemmie.xd@gmail.com" },
  look: { scheme: "court-green" },
  setup: { preset: "social", paymentMode: "free", memberships: false, playDays: [] },
});
const existing = await one(`SELECT id, status FROM tenants WHERE slug = $1`, [draft.club.slug]);
console.log("club exists:", existing ?? "no");
const admin = await one(`SELECT player_id FROM platform_admins ORDER BY player_id LIMIT 1`);
console.log("platform admin player:", admin?.player_id ?? "none");
if (!apply) { console.log("dry run: nothing written"); await c.end(); process.exit(0); }
const ACTOR = { kind: "player", playerId: Number(admin.player_id), access: { role: "owner", platformAdmin: true } };
const tenantIdOf = async (slug) => Number((await one(`SELECT id FROM tenants WHERE slug = $1`, [slug])).id);
const asApp = (id) => scopeClient(c, id);
let id = (await one(`SELECT id FROM club_onboardings WHERE answers->'club'->>'slug' = $1 AND status <> 'abandoned' ORDER BY id LIMIT 1`, [draft.club.slug]))?.id;
if (!id) { id = await startOnboarding(asApp(1), ACTOR.playerId, readDraft({})); await saveAnswers(asApp(1), id, draft, 4); }
const result = await createClub(
  {
    db: asApp(1),
    withClub: async (slug, fn) => fn(asApp(await tenantIdOf(slug))),
    modules: MODS,
    today: () => new Intl.DateTimeFormat("en-CA", { timeZone: draft.club.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
    inviteOwner: async (slug, email) => {
      const r = await setRoleByEmail(asApp(await tenantIdOf(slug)), ACTOR, { email, role: "owner" });
      return r.kind === "invited" ? "invited" : "granted";
    },
  },
  (await getOnboarding(c, Number(id))),
  { scheme: "court-green" },
);
console.log(JSON.stringify(result));
await c.end();
