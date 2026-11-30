import { notFound } from "next/navigation";
import { PageHeader, Section } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import { mt } from "@luvallplay/i18n/moderation";
import { currentAdmin } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { sql } from "@/lib/database";
import { moderationAnywhere } from "@/lib/moderation/menu";
import { platformQueue } from "@/lib/moderation/queue";
import { QueueTable } from "../../moderation/queue-view";
import { moderate } from "../../moderation/act";

// Platform → Moderation (all clubs) (Social plan, Task 7): Luvallplay's own
// review queue. Serious reports (due within 12 hours: child safety, sexual
// content, self-harm, violence, hate), reports about a club's owners and
// admins, reports in no one club, and every report past its deadline, from
// every club. Moderators can hide, restore, remove for good, dismiss, and
// suspend a person from every club for 7 days, 30 days or for good (and lift
// it). Never a report about the moderator looking.
//
// Platform staff only (packages/auth adminPathAllowed keeps /admin/platform
// to them). Not in the menu, and not served, while Moderation can't be on
// for any club here (lib/moderation/menu.ts). Every action needs a fresh
// sign-in code (../../moderation/act.ts). The process for child-safety
// reports: docs/plans/store/child-safety-process.md.

export const dynamic = "force-dynamic";

const PATH = "/admin/platform/moderation";

async function run(formData: FormData) {
  "use server";
  if (!moderationAnywhere()) notFound();
  await moderate(formData, { path: PATH, platform: true, tenantId: null, lang: await adminLang() });
}

export default async function PlatformModerationPage() {
  if (!moderationAnywhere()) notFound();
  const lang = await adminLang();
  const ctx = await currentAdmin();
  const who = { viewerId: ctx?.player.id ?? 0, platform: ctx?.access.platformAdmin === true };
  const [open, handled] = await Promise.all([platformQueue(sql, who), platformQueue(sql, who, { handled: true })]);
  return (
    <div className={adminStyles.page}>
      <PageHeader title={mt(lang, "platform_title")} subtitle={mt(lang, "platform_subtitle")} />
      <Section title={mt(lang, "open_section", { n: open.length })} id="open">
        <QueueTable items={open} lang={lang} platform handled={false} action={run} empty={mt(lang, "open_empty")} />
      </Section>
      <Section title={mt(lang, "handled_section")} id="handled">
        <QueueTable items={handled} lang={lang} platform handled action={run} empty={mt(lang, "handled_empty")} />
      </Section>
    </div>
  );
}
