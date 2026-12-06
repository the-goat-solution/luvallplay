// Everyone who reacted to a post: a sheet with their pictures and names, the reader first as "You", each name a link to
// their profile where it is open to the reader, and each person's reaction as its icon with its word for a screen
// reader (build sheet C8a). With more than one type given, a row of filters above the list: All, then each type with its
// count, most given first. Read when the sheet opens, so the first screen carries none of it.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { readReaction, reactionCounts, topReactions, type Reaction } from "@luvallplay/core/social";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useKudosList } from "./data.ts";
import { Avatar } from "./PostHeader.tsx";
import { REACTION_ICON, REACTION_WORD } from "./reactions.ts";
import { useSocialT } from "./words.ts";

export default function KudosSheet({ postId, counts, onClose }: { postId: number; counts?: Record<string, number>; onClose: () => void }) {
  const { t } = useSocialT();
  const list = useKudosList(postId, true);
  const [only, setOnly] = useState<Reaction | null>(null);
  const data = list.data;
  // The post's own counts (every reaction that counts for the reader); an older server sends none: the list's.
  const byType = counts ? reactionCounts(counts) : reactionCounts(Object.fromEntries(countsOf(data?.people ?? [])));
  const total = data?.total ?? Object.values(byType).reduce((a, b) => a + (b ?? 0), 0);
  const types = topReactions(byType, total, 5);
  const people = (data?.people ?? []).filter((p) => only === null || readReaction(p.reaction) === only);
  return (
    <Dialog label={t("reactions_list_title")} onClose={onClose} className="sheet kudos-sheet">
      <h2>{t("reactions_list_title")}</h2>
      {types.length > 1 && (
        <div className="chips reaction-filters" role="group" aria-label={t("reactions_list_title")}>
          <button type="button" className="chip-button reaction-filter" aria-pressed={only === null} onClick={() => setOnly(null)}>
            {t("reactions_all", { n: total })}
          </button>
          {types.map((r) => (
            <button key={r} type="button" className="chip-button reaction-filter" data-reaction={r} aria-pressed={only === r} aria-label={t("reaction_filter", { name: t(REACTION_WORD[r]), n: byType[r] ?? 0 })} onClick={() => setOnly(only === r ? null : r)}>
              <Icon name={REACTION_ICON[r]} size={16} />
              <span aria-hidden="true">{byType[r] ?? 0}</span>
            </button>
          ))}
        </div>
      )}
      {data ? (
        <>
          <ul className="kudos-people">
            {people.map((p) => {
              const type = readReaction(p.reaction);
              const inside = (
                <>
                  <Avatar name={p.displayName} src={p.avatarUrl} />
                  <span className="kudos-name">{p.displayName}</span>
                  {p.mine && <span className="muted small">{t("kudos_you")}</span>}
                  <span className="kudos-person-reaction" data-reaction={type}>
                    <Icon name={REACTION_ICON[type]} size={18} label={t(REACTION_WORD[type])} />
                  </span>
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
          {only === null && data.total > data.people.length && <p className="muted small">{t("kudos_list_more", { n: data.people.length, total: data.total })}</p>}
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

/** How many of each type the list itself names (only when the post gave no counts: an older server). */
function countsOf(people: { reaction?: string }[]): [string, number][] {
  const n = new Map<string, number>();
  for (const p of people) n.set(readReaction(p.reaction), (n.get(readReaction(p.reaction)) ?? 0) + 1);
  return [...n];
}
