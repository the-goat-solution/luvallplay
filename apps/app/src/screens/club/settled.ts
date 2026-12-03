// A value once it has stopped changing for `ms`: not every keystroke of a search is acted on.
import { useEffect, useState } from "react";

export function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}
