// The words box with the "@" picker (build sheet item C4), fetched only when a post or comment box is shown
// (LazyTagBox.tsx), so the first screen carries none of it.
//
// Typing "@" and some letters searches the people this person may tag (social.tagSearch: the server decides, and
// answers only people who share a Social club, can see the words and may be tagged). The list is a combobox with a
// listbox: arrow keys move, Enter or Tab picks, Escape closes, and a tap on a row picks. The box holds "@Name";
// what is sent is made when sending (core's toTokens), from the people picked. At most 10 may be picked.
import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { MAX_TAGS, type Picked } from "@luvallplay/core/social";
import { api } from "../../app.ts";
import { useWho } from "../../hooks.tsx";
import { activeMention, applyPick, type PostVisibility } from "./logic.ts";
import { useTagsT } from "./words.ts";
import "../../styles/social-tags.css";

/** Where the words are going: a new post in a club (for its members or everyone), or a comment on a post. */
export type TagScope = { clubId: number; visibility: PostVisibility } | { postId: number };

export type TagBoxProps = {
  value: string;
  onChange: (value: string) => void;
  picks: readonly Picked[];
  onPicks: (picks: Picked[]) => void;
  scope: TagScope;
  id?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  placeholder?: string;
  rows?: number;
  required?: boolean;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
};

const WAIT_MS = 200;

export default function TagBox({ value, onChange, picks, onPicks, scope, id, inputRef, placeholder, rows, required, "aria-invalid": invalid, "aria-describedby": describedBy }: TagBoxProps) {
  const tt = useTagsT();
  const who = useWho();
  const listId = useId();
  const hintId = useId();
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [said, setSaid] = useState("");

  const full = picks.length >= MAX_TAGS;
  const mention = useMemo(() => (full ? null : activeMention(value, caret)), [value, caret, full]);
  const open = !!mention && dismissed !== mention.start;

  // A pause after the last letter, so a search isn't asked for every key.
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open || !mention) return setQuery("");
    const timer = window.setTimeout(() => setQuery(mention.query), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, mention]);

  const scopeKey = "postId" in scope ? `post:${scope.postId}` : `club:${scope.clubId}:${scope.visibility}`;
  const search = useQuery({
    queryKey: ["social", who, "tag-search", scopeKey, query.toLocaleLowerCase()],
    queryFn: ({ signal }) => api.social.tagSearch({ q: query, ..."postId" in scope ? { postId: scope.postId } : { clubId: scope.clubId, visibility: scope.visibility } }, { signal }).then((r) => r.people),
    enabled: !!who && open && !!query,
    staleTime: 30_000,
    retry: false,
  });
  // Someone already picked isn't offered again.
  const people = (search.data ?? []).filter((p) => !picks.some((k) => k.publicId === p.publicId));
  const shown = open && !!query && search.isSuccess;

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    if (!open || !query) return setSaid("");
    if (search.isFetching) return setSaid(tt("picker_searching"));
    if (search.isSuccess) setSaid(people.length === 0 ? tt("picker_none") : tt(people.length === 1 ? "picker_found_one" : "picker_found", { n: people.length }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- announce when the answer changes, not on every render
  }, [open, query, search.isFetching, search.isSuccess, people.length]);

  const setBox = (node: HTMLTextAreaElement | null) => {
    box.current = node;
    if (typeof inputRef === "function") inputRef(node);
    else if (inputRef) (inputRef as { current: HTMLTextAreaElement | null }).current = node;
  };

  const pick = (p: Picked) => {
    if (!mention) return;
    const next = applyPick(value, caret, mention, p.displayName);
    onPicks([...picks, p]);
    onChange(next.text);
    setSaid(tt("picker_tagged", { name: p.displayName }));
    // The caret follows the inserted name once the box has its new words.
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(next.caret, next.caret);
      setCaret(next.caret);
    });
  };

  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!shown || people.length === 0) {
      if (e.key === "Escape" && open && mention) {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(mention.start);
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + people.length) % people.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      const p = people[active];
      if (p) pick({ publicId: p.publicId, displayName: p.displayName });
    } else if (e.key === "Escape" && mention) {
      e.preventDefault();
      e.stopPropagation();
      setDismissed(mention.start);
    }
  };

  const changed = (e: ChangeEvent<HTMLTextAreaElement>) => {
    onChange(e.target.value);
    setCaret(e.target.selectionStart);
  };

  return (
    <div className="tag-box">
      <textarea
        id={id}
        ref={setBox}
        value={value}
        onChange={changed}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={keys}
        placeholder={placeholder}
        rows={rows}
        required={required}
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={shown && people.length > 0}
        aria-controls={listId}
        aria-activedescendant={shown && people.length > 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid}
        aria-describedby={[describedBy, hintId].filter(Boolean).join(" ")}
      />
      <span className="visually-hidden" id={hintId}>{tt("picker_hint")}</span>
      <ul className="tag-list" id={listId} role="listbox" aria-label={tt("picker_label")} hidden={!(shown && people.length > 0)}>
        {people.map((p, i) => (
          <li
            key={p.publicId}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className="tag-option"
            // The box keeps focus: a tap picks without taking it away.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick({ publicId: p.publicId, displayName: p.displayName })}
          >
            @{p.displayName}
          </li>
        ))}
      </ul>
      {shown && people.length === 0 && <p className="muted small tag-none">{tt("picker_none")}</p>}
      <span className="visually-hidden" role="status" aria-live="polite">{said}</span>
    </div>
  );
}
