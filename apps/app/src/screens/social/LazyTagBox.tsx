// The words box for a post or a comment: the plain box at once, the "@" picker once its code has arrived (TagBox.tsx).
// Code, words and styles of tagging are fetched here and nowhere else, so the first screen carries none of them.
import { lazy, Suspense } from "react";
import type { TagBoxProps } from "./TagBox.tsx";

const TagBox = lazy(() => import("./TagBox.tsx"));

export type { TagBoxProps, TagScope } from "./TagBox.tsx";

export function LazyTagBox(props: TagBoxProps) {
  const { value, onChange, id, inputRef, placeholder, rows, required } = props;
  return (
    <Suspense
      fallback={
        <textarea id={id} ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows} required={required} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} />
      }
    >
      <TagBox {...props} />
    </Suspense>
  );
}
