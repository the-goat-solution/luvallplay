// Everyone who gave kudos to a post: a sheet with their pictures and names, the reader first as "You", each name a link to
// their profile where it is open to the reader. Read when the sheet opens, so the first screen carries none of it.
import { Link } from "@tanstack/react-router";
import { Dialog } from "../../components/Dialog.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useKudosList } from "./data.ts";
import { Avatar } from "./PostHeader.tsx";
import { useSocialT } from "./words.ts";

export default function KudosSheet({ postId, onClose }: { postId: number; onClose: () => void }) {
  const { t } = useSocialT();
  const list = useKudosList(postId, true);
  const data = list.data;
  return (
    <Dialog label={t("kudos_list_title")} onClose={onClose} className="sheet kudos-sheet">
      <h2>{t("kudos_list_title")}</h2>
      {data ? (
        <>
          <ul className="kudos-people">
            {data.people.map((p) => {
              const inside = (
                <>
                  <Avatar name={p.displayName} src={p.avatarUrl} />
                  <span className="kudos-name">{p.displayName}</span>
                  {p.mine && <span className="muted small">{t("kudos_you")}</span>}
                </>
              );
              return (
                <li key={p.publicId}>
                  {p.profile === false ? (
                    <span className="kudos-person">{inside}</span>
                  ) : (
                    <Link to="/community/people/$id" params={{ id: p.publicId }} className="kudos-person">{inside}</Link>
                  )}
                </li>
              );
            })}
          </ul>
          {data.total > data.people.length && <p className="muted small">{t("kudos_list_more", { n: data.people.length, total: data.total })}</p>}
        </>
      ) : list.isError ? (
        <LoadError compact onRetry={() => void list.refetch()} />
      ) : (
        <Bones spec="B112" />
      )}
      <div><button type="button" className="button button-quiet" onClick={onClose}>{t("close")}</button></div>
    </Dialog>
  );
}
