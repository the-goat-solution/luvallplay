// Home's Messages card: the latest conversations (2 on a phone, 3 with more
// room), the unread count and "Open inbox" in its header; each opens in the
// inbox. With several clubs each row carries its club's quiet tag and opens
// in that club.
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { ClubTag } from "../../components/ClubTag.tsx";
import type { Club, ClubConfig } from "../../hooks.tsx";
import type { Me } from "./data.ts";
import { usePlace } from "./parts.tsx";

type Thread = Me["inbox"]["latest"][number];
export type ThreadRow = { thread: Thread; club?: { club: Club; config: ClubConfig | null } };

export function MessagesCard({ rows, unread, none }: { rows: ThreadRow[]; unread: number; none?: string }) {
  const { t } = usePlace();
  const id = useId();
  return (
    <section className="card stack" aria-labelledby={id}>
      <div className="card-head">
        <div className="card-title-line">
          <h2 id={id}>{t("me_inbox_preview")}</h2>
          {unread > 0 && <span className="muted small">{t("me_inbox_unread", { n: unread })}</span>}
        </div>
        <Link to="/inbox" className="button button-quiet button-small">{t("me_inbox_open")}</Link>
      </div>
      {rows.length === 0 ? (
        <>
          <p className="muted">{none ?? t("me_inbox_none")}</p>
          <div><Link to="/inbox/new" className="button">{t("home_inbox_write")}</Link></div>
        </>
      ) : (
        <ul className="threads">
          {rows.map(({ thread: th, club }) => (
            <li key={`${club?.club.slug ?? ""}:${th.id}`} className={th.unread ? "thread unread" : "thread"}>
              <Link className="thread-link" to="/inbox/$id" params={{ id: String(th.id) }} search={club ? { club: club.club.slug } : {}}>
                {club && <ClubTag club={club.club} config={club.config} quiet />}
                <strong>
                  {th.unread && <span className="unread-dot" aria-hidden="true" />}
                  {th.subject}
                  {th.unread && <span className="visually-hidden"> ({t("msg_new_badge")})</span>}
                </strong>
                <span className="muted small thread-preview">{th.preview}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One club's Messages card. */
export function InboxPreview({ inbox, limit }: { inbox: Me["inbox"]; limit: number }) {
  return <MessagesCard rows={inbox.latest.slice(0, limit).map((thread) => ({ thread }))} unread={inbox.unread} />;
}
