import { PageHeader, Section } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import { mt } from "@luvallplay/i18n/moderation";
import { currentAdmin } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { sql } from "@/lib/database";
import { clubQueue } from "@/lib/moderation/queue";
import { defaultTenantSlug } from "@/lib/tenant-members";
import { QueueTable } from "./queue-view";
import { deploymentClubId, moderate } from "./act";

// Admin → People → Moderation (Social plan, Task 7): the club's review queue.
//
// Reports about posts, comments and profiles in this club's space (and, from
// the store launch, Arena notes, pair names and players' photos), soonest
// deadline first, with the content shown in place. The club's owners and
// admins can hide, restore, dismiss, and switch a person off in the club;
// removing for good and suspending from every club are Luvallplay's
// moderators' (/admin/platform/moderation). A report about the person
// looking, or about the club's owners and admins, is never shown here: it
// goes to the platform's queue (lib/moderation/queue.ts).
//
// The page stops while Moderation is off for the club (packages/modules/src/
// routes.ts); coaches can't open it (packages/auth adminPathAllowed). Every
// action needs a fresh sign-in code (./act.ts).

export const dynamic = "force-dynamic";

const PATH = "/admin/moderation";

async function run(formData: FormData) {
  "use server";
  await moderate(formData, { path: PATH, platform: false, tenantId: await deploymentClubId(defaultTenantSlug()), lang: await adminLang() });
}

export default async function ModerationPage() {
  const lang = await adminLang();
  const ctx = await currentAdmin();
  const tenantId = await deploymentClubId(defaultTenantSlug());
  const viewerId = ctx?.player.id ?? 0;
  const [open, handled] = tenantId === null ? [[], []] : await Promise.all([clubQueue(sql, { tenantId, viewerId }), clubQueue(sql, { tenantId, viewerId }, { handled: true })]);
  return (
    <div className={adminStyles.page}>
      <PageHeader title={mt(lang, "club_title")} subtitle={mt(lang, "club_subtitle")} />
      <Section title={mt(lang, "open_section", { n: open.length })} id="open">
        <QueueTable items={open} lang={lang} platform={false} handled={false} action={run} empty={mt(lang, "open_empty")} />
      </Section>
      <Section title={mt(lang, "handled_section")} id="handled">
        <QueueTable items={handled} lang={lang} platform={false} handled action={run} empty={mt(lang, "handled_empty")} />
      </Section>
    </div>
  );
}
