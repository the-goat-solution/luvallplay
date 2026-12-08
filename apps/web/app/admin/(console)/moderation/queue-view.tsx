import { isTakenDownInPlace } from "@luvallplay/core/social";
import { mct } from "@luvallplay/i18n/moderation-community";
import type { Lang } from "@luvallplay/i18n";
import { mt, type ModerationKey } from "@luvallplay/i18n/moderation";
import { Badge, ConfirmButton, DataTable, kit } from "@/components/admin/kit";
import type { QueueItem } from "@/lib/moderation/queue";

// One review queue as a table: the club's (/admin/moderation) and the
// platform's (/admin/platform/moderation) share it. Server component; each
// row is one form whose buttons name the action (`op`), so a note typed
// once goes with whichever is pressed. People appear by their social name
// only. A serious report's content, and a child-safety report's sealed copy,
// stay folded away until the moderator chooses to look.

function dueText(lang: Lang, item: QueueItem): string {
  const left = item.minutesLeft;
  if (item.overdue) return left <= -60 ? mt(lang, "overdue_hours", { n: Math.floor(-left / 60) }) : mt(lang, "overdue");
  return left >= 60 ? mt(lang, "due_in_hours", { n: Math.floor(left / 60) }) : mt(lang, "due_in_minutes", { n: Math.max(1, left) });
}

/** A kind of target's name: the queues' own words, and Community's newer kinds (C7) from their own namespace. */
function typeLabel(lang: Lang, type: QueueItem["target"]["type"]): string {
  if (type === "tag") return mct(lang, "type_tag");
  if (type === "club_cover") return mct(lang, "type_club_cover");
  return mt(lang, `type_${type}` as ModerationKey);
}

const STATE: Record<string, ModerationKey | null> = { visible: null, held: "state_held", hidden: "state_hidden", removed: "state_removed" };

export function QueueTable({
  items,
  lang,
  platform,
  handled,
  action,
  empty,
}: {
  items: QueueItem[];
  lang: Lang;
  /** The platform's page: club column, remove and suspend, the content folded for serious reports. */
  platform: boolean;
  /** Reports already handled: only putting a decision right is offered. */
  handled: boolean;
  action: (formData: FormData) => Promise<void>;
  empty: string;
}) {
  const t = (key: ModerationKey, vars?: Record<string, string | number>) => mt(lang, key, vars);
  return (
    <DataTable
      rows={items}
      rowKey={(i) => i.reportId}
      empty={empty}
      columns={[
        {
          key: "report",
          label: t("col_report"),
          render: (i) => (
            <>
              <strong>{t(`reason_${i.reason}` as ModerationKey)}</strong> {i.severity === "serious" && <Badge tone="bad">{t("serious")}</Badge>}
              {i.urgent && <Badge tone="bad">{t("urgent")}</Badge>}
              <span className={kit.sub}>
                {typeLabel(lang, i.target.type)} · #{i.reportId}
                {platform && <> · {i.clubName ?? t("no_club")}</>}
              </span>
              {i.reports > 1 && <span className={kit.sub}>{t("more_reports", { n: i.reports })}</span>}
              {i.details !== null && (
                <details>
                  <summary>{t("their_words")}</summary>
                  <p>{i.details}</p>
                </details>
              )}
            </>
          ),
        },
        {
          key: "content",
          label: t("col_content"),
          render: (i) => {
            const state = i.target.state ? STATE[i.target.state] : null;
            const shown =
              i.target.preview === null ? (
                <span className={kit.muted}>{t("removed_content")}</span>
              ) : (
                <>
                  <p>{i.target.preview}</p>
                  {i.target.photoUrl && (
                    <a href={i.target.photoUrl} target="_blank" rel="noreferrer noopener">
                      {t("photo")}
                    </a>
                  )}{" "}
                  {i.target.morePhotoUrls?.map((url, n) => (
                    <span key={url}>
                      <a href={url} target="_blank" rel="noreferrer noopener">
                        {mct(lang, "photo_n", { n: n + 2 })}
                      </a>{" "}
                    </span>
                  ))}
                  {i.target.link && (
                    <a href={i.target.link} target="_blank" rel="noreferrer noopener">
                      {t("open_listing")}
                    </a>
                  )}
                </>
              );
            return (
              <>
                {i.target.author && <span className={kit.sub}>{t("by", { name: i.target.author.displayName })}</span>}
                {state && <Badge tone="warn">{t(state)}</Badge>}
                {platform && i.severity === "serious" && i.target.preview !== null ? (
                  <details>
                    <summary>{t("show_content")}</summary>
                    {shown}
                  </details>
                ) : (
                  shown
                )}
                {(i.target.type === "tag" || i.target.type === "club_cover") && !handled && (
                  <span className={kit.sub}>{mct(lang, i.target.type === "tag" ? "tag_hint" : "cover_hint")}</span>
                )}
                {i.evidence !== null && (
                  <details>
                    <summary>{t("evidence")}</summary>
                    <p>{i.evidence}</p>
                  </details>
                )}
              </>
            );
          },
        },
        {
          key: "due",
          label: t("col_due"),
          render: (i) =>
            handled ? (
              <span className={kit.muted}>{t(i.status === "dismissed" ? "status_dismissed" : "status_actioned")}</span>
            ) : i.overdue ? (
              <Badge tone="bad">{dueText(lang, i)}</Badge>
            ) : (
              dueText(lang, i)
            ),
        },
        {
          key: "actions",
          label: t("col_actions"),
          render: (i) => <Actions item={i} lang={lang} platform={platform} handled={handled} action={action} />,
        },
      ]}
    />
  );
}

function Actions({ item, lang, platform, handled, action }: { item: QueueItem; lang: Lang; platform: boolean; handled: boolean; action: (formData: FormData) => Promise<void> }) {
  const t = (key: ModerationKey, vars?: Record<string, string | number>) => mt(lang, key, vars);
  const name = item.target.author?.displayName ?? t("someone");
  // A club's own content (an Arena note, a pair's name, a photo): Hide takes it down; nothing to restore or remove after, and no Social switch-off.
  const clubContent = isTakenDownInPlace(item.target.type);
  const content = item.target.type !== "profile" && !clubContent;
  // A listing hidden by three reports is confirmed with Hide (or brought back with Restore); an answer has no state to restore.
  const hideable =
    (content && (item.target.state === "visible" || item.target.state === "held" || (item.target.type === "listing" && item.target.state === "hidden"))) ||
    (clubContent && item.target.state === "visible");
  const hidden = content && item.target.state === "hidden" && item.target.type !== "answer";
  const removable = platform && content && item.target.state !== null && item.target.state !== "removed";
  const button = (op: string, key: ModerationKey) => (
    <button type="submit" name="op" value={op} className={kit.btnSecondary}>
      {t(key)}
    </button>
  );
  if (handled && !hidden && !platform) return null;
  return (
    <form action={action} className={kit.rowActions}>
      <input type="hidden" name="id" value={item.reportId} />
      <input className={kit.input} name="note" maxLength={200} aria-label={t("note")} placeholder={t("note")} title={t("note_hint")} autoComplete="off" />
      {hidden && button("restore", "act_restore")}
      {!handled && hideable && button("hide", "act_hide")}
      {!handled && button("dismiss", "act_dismiss")}
      {!handled && removable && (
        <ConfirmButton name="op" value="remove" confirm={t("act_remove_confirm")}>
          {t("act_remove")}
        </ConfirmButton>
      )}
      {!handled && !platform && item.authorKnown && !clubContent && (
        <ConfirmButton name="op" value="club_ban" confirm={t("act_club_ban_confirm", { name })}>
          {t("act_club_ban")}
        </ConfirmButton>
      )}
      {platform && item.authorKnown && !handled && (
        <>
          <select name="days" className={kit.select} aria-label={t("act_suspend")} defaultValue="30">
            <option value="7">{t("days_7")}</option>
            <option value="30">{t("days_30")}</option>
            <option value="forever">{t("days_forever")}</option>
          </select>
          <ConfirmButton name="op" value="suspend" confirm={t("act_suspend_confirm", { name })}>
            {t("act_suspend")}
          </ConfirmButton>
        </>
      )}
      {platform && item.authorKnown && handled && (
        <ConfirmButton name="op" value="unsuspend" tone="secondary" confirm={t("act_unsuspend_confirm", { name })}>
          {t("act_unsuspend")}
        </ConfirmButton>
      )}
    </form>
  );
}
