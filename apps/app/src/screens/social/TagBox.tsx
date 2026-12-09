// The words box with the "@" picker (build sheet item C4), fetched only when a post or comment box is shown
// (LazyTagBox.tsx), so the first screen carries none of it.
//
// Typing "@" and some letters searches the people this person may tag (social.tagSearch: the server decides, and
// answers only people who share a Social club, can see the words and may be tagged). The list is a combobox with a
// listbox: arrow keys move, Enter or Tab picks, Escape closes, and a tap on a row picks. The box holds "@Name";
// what is sent is made when sending (core's toTokens), from the people picked. At most 10 may be picked.
//
// As on Facebook, Instagram and Slack: the list opens the moment "@" is typed (asking for a name until there is a
// letter), each row has the person's initials and the typed letters in bold, a tagged name stays highlighted inside
// the box (a tint drawn over the box, with the same words and metrics, kept in step with its scroll and size), Backspace next to a
// tagged name takes the whole name, and the list opens above the box when the keyboard leaves no room below.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { MAX_TAGS, pickSpans, tagToDelete, type Picked } from "@luvallplay/core/social";
import { api } from "../../app.ts";
import { useWho } from "../../hooks.tsx";
import { activeMention, applyPick, personInitials, type PostVisibility } from "./logic.ts";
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
  const [above, setAbove] = useState(false);

  // Where each picked name stands in the box now (the same rule that makes the tokens). A pick whose name was edited
  // or deleted away drops out of `picks`, so it neither counts against the ten nor comes back.
  const spans = useMemo(() => pickSpans(value, picks), [value, picks]);
  useEffect(() => {
    if (spans.length !== picks.length) onPicks(picks.filter((p) => spans.some((s) => s.publicId === p.publicId)));
  }, [spans, picks, onPicks]);

  const full = picks.length >= MAX_TAGS;
  const mention = useMemo(() => activeMention(value, caret, spans.map((sp) => sp.start)), [value, caret, spans]);
  const open = !!mention && dismissed !== mention.start;
  const asking = open && !full && mention?.query === "";

  // A pause after the last letter, so a search isn't asked for every key.
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open || !mention || full) return setQuery("");
    const timer = window.setTimeout(() => setQuery(mention.query), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, mention, full]);

  const scopeKey = "postId" in scope ? `post:${scope.postId}` : `club:${scope.clubId}:${scope.visibility}`;
  const search = useQuery({
    queryKey: ["social", who, "tag-search", scopeKey, query.toLocaleLowerCase()],
    queryFn: ({ signal }) => api.social.tagSearch({ q: query, ..."postId" in scope ? { postId: scope.postId } : { clubId: scope.clubId, visibility: scope.visibility } }, { signal }).then((r) => r.people),
    enabled: !!who && open && !full && !!query,
    staleTime: 30_000,
    retry: false,
  });
  // Someone already picked isn't offered again.
  const people = (search.data ?? []).filter((p) => !picks.some((k) => k.publicId === p.publicId));
  const shown = open && !full && !!query && search.isSuccess;
  // No one found for a name with a second word in it: the person has gone back to writing, so the panel steps aside.
  const nobody = shown && people.length === 0 && /\s\S/.test(query);
  const panel = asking || (shown && !nobody) || (open && full);

  // Room: below the box when there is some (the keyboard covers the window's lower part), else above it.
  useLayoutEffect(() => {
    if (!panel || !box.current) return;
    const rect = box.current.getBoundingClientRect();
    const view = window.visualViewport?.height ?? window.innerHeight;
    const below = view - rect.bottom;
    setAbove(below < 200 && rect.top > below);
  }, [panel, value]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    if (asking) return setSaid(tt("picker_start_said"));
    if (open && full) return setSaid(tt("picker_limit"));
    if (!open || !query) return setSaid("");
    if (search.isFetching) return setSaid(tt("picker_searching"));
    if (search.isSuccess) setSaid(people.length === 0 ? tt("picker_none") : tt(people.length === 1 ? "picker_found_one" : "picker_found", { n: people.length }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- announce when the answer changes, not on every render
  }, [open, asking, full, query, search.isFetching, search.isSuccess, people.length]);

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
    // Backspace (or Delete) beside a tagged name takes the whole name, as on Facebook.
    if ((e.key === "Backspace" || e.key === "Delete") && !e.nativeEvent.isComposing) {
      const t = e.currentTarget;
      const gone = tagToDelete(spans, t.selectionStart, e.key, t.selectionStart !== t.selectionEnd);
      if (gone) {
        e.preventDefault();
        onChange(value.slice(0, gone.start) + value.slice(gone.end));
        setCaret(gone.start);
        setSaid(tt("picker_untagged"));
        requestAnimationFrame(() => box.current?.setSelectionRange(gone.start, gone.start));
        return;
      }
    }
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

  // The words with each picked name marked, for the backdrop. A closing space keeps a last empty line's height.
  const backdrop = useMemo(() => {
    const out: (string | { name: string; key: number })[] = [];
    let at = 0;
    spans.forEach((sp, i) => {
      if (sp.start > at) out.push(value.slice(at, sp.start));
      out.push({ name: value.slice(sp.start, sp.end), key: i });
      at = sp.end;
    });
    out.push(`${value.slice(at)} `);
    return out;
  }, [value, spans]);
  const back = useRef<HTMLDivElement | null>(null);
  const inner = useRef<HTMLDivElement | null>(null);
  // The backdrop must lay the words out exactly as the box does: it takes the box's own type and padding, and its width.
  useLayoutEffect(() => {
    const ta = box.current;
    const bd = back.current;
    if (!ta || !bd || typeof ResizeObserver === "undefined") return;
    const copy = () => {
      const cs = getComputedStyle(ta);
      const b = bd.style;
      b.font = cs.font;
      b.letterSpacing = cs.letterSpacing;
      b.lineHeight = cs.lineHeight;
      b.tabSize = cs.tabSize;
      b.textIndent = cs.textIndent;
      b.padding = `calc(${cs.paddingTop} + ${cs.borderTopWidth}) calc(${cs.paddingRight} + ${cs.borderRightWidth}) calc(${cs.paddingBottom} + ${cs.borderBottomWidth}) calc(${cs.paddingLeft} + ${cs.borderLeftWidth})`;
      // A scrollbar takes room from the words in the box: the backdrop keeps the same.
      b.paddingRight = `calc(${cs.paddingRight} + ${cs.borderRightWidth} + ${ta.offsetWidth - ta.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth)}px)`;
      if (inner.current) inner.current.style.transform = `translateY(${-ta.scrollTop}px)`;
    };
    copy();
    const ro = new ResizeObserver(copy);
    ro.observe(ta);
    return () => ro.disconnect();
  }, []);
  const synced = () => {
    if (inner.current && box.current) inner.current.style.transform = `translateY(${-box.current.scrollTop}px)`;
  };

  return (
    <div className="tag-box" data-tagged={spans.length > 0 || undefined}>
      <textarea
        id={id}
        ref={setBox}
        className="tag-input"
        value={value}
        onChange={changed}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onScroll={synced}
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
      {/* Over the box, never in its way: transparent words laid out as the box lays its own, a tint behind each tagged name. */}
      <div className="tag-backdrop" ref={back} aria-hidden="true">
        <div ref={inner} className="tag-backdrop-text">
          {backdrop.map((part, i) => (typeof part === "string" ? part : <mark key={i} className="tag-mark">{part.name}</mark>))}
        </div>
      </div>
      <span className="visually-hidden" id={hintId}>{tt("picker_hint")}</span>
      <div className="tag-panel" data-above={above || undefined} hidden={!panel}>
        {asking && <p className="tag-start" aria-hidden="true">{tt("picker_start")}</p>}
        {open && full && <p className="tag-start tag-start-limit" aria-hidden="true">{tt("picker_limit")}</p>}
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
              <span className="tag-avatar" aria-hidden="true">{personInitials(p.displayName)}</span>
              <span className="tag-name"><Matched name={p.displayName} query={query} /></span>
            </li>
          ))}
        </ul>
        {shown && people.length === 0 && !/\s\S/.test(query) && <p className="tag-start tag-none">{tt("picker_none")}</p>}
      </div>
      <span className="visually-hidden" role="status" aria-live="polite">{said}</span>
    </div>
  );
}

/** A name with the letters typed so far in bold, as a search list does. */
function Matched({ name, query }: { name: string; query: string }) {
  const q = query.trim().toLocaleLowerCase();
  const at = q ? name.toLocaleLowerCase().indexOf(q) : -1;
  if (at < 0) return <>{name}</>;
  return (
    <>
      {name.slice(0, at)}
      <strong>{name.slice(at, at + q.length)}</strong>
      {name.slice(at + q.length)}
    </>
  );
}
