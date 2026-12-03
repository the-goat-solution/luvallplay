// A search field whose words are kept in the page's address (?q=), so Back from a club comes back to the same search.
// Written once the typing settles, over the same history entry: typing adds nothing for Back to step through.
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { useSettled } from "./settled.ts";

export function useWordsInAddress(path: "/clubs" | "/clubs/find") {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const inAddress = typeof search.q === "string" || typeof search.q === "number" ? String(search.q).slice(0, 80) : "";
  const view = search.view === "map" ? ("map" as const) : ("list" as const);
  const here = useLocation({ select: (l) => l.pathname === path });
  const navigate = useNavigate();
  const [q, setQ] = useState(inAddress);
  const typed = q.trim();
  const settled = useSettled(typed, 300);
  const written = useRef(inAddress);
  const write = (words: string, as: "list" | "map" = view) => {
    written.current = words;
    const next = { ...(words ? { q: words } : {}), ...(as === "map" ? { view: as } : {}) };
    void navigate({ to: path, search: next as never, replace: true, resetScroll: false });
  };
  useEffect(() => {
    if (here && settled !== written.current.trim()) write(settled);
    // Only when the typing settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  // The address changed by itself (the page's own button pressed again): the field follows.
  useEffect(() => {
    if (here && inAddress !== written.current) {
      written.current = inAddress;
      setQ(inAddress);
    }
  }, [here, inAddress]);
  return { q, setQ, typed, settled, inAddress, view, write };
}
