// Your own row on a Compete list: the element (set as the row's ref), whether it is on screen (the pinned row steps in
// when it is not), and "Jump to me": scroll to it and focus it. For a row below the first rows shown, the rest of the
// list comes first (`jump` is told to, and the scroll follows once the row is there). Shared by the points board and
// the rating board (screens/compete).
import { useCallback, useEffect, useState } from "react";
import { prefersLessMotion } from "../../components/Stage.tsx";

export function useMeRow() {
  const [row, setRow] = useState<HTMLLIElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [jumping, setJumping] = useState(false);
  useEffect(() => {
    if (!row) return setOnScreen(false);
    const io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting), { threshold: 0.5, rootMargin: "0px 0px -80px 0px" });
    io.observe(row);
    return () => io.disconnect();
  }, [row]);
  const reach = useCallback(() => {
    row?.scrollIntoView({ block: "center", behavior: prefersLessMotion() ? "auto" : "smooth" });
    row?.querySelector<HTMLElement>("button, a")?.focus({ preventScroll: true });
  }, [row]);
  useEffect(() => {
    if (!jumping || !row) return;
    setJumping(false);
    reach();
  }, [jumping, row, reach]);
  return { setRow, onScreen, reach, /** Reach the row once it is in the list. */ jump: () => setJumping(true) };
}
