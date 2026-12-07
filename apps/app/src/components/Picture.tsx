// A person's picture, the one way the app draws it: their photo when there is one that loads, else their initials.
// Every place that shows a person (the boards, the Arena, Me, Settings, the top bar, Community) goes through this, so
// a photo never shows as a broken image in one place and as initials in another: an address that isn't https, or a
// photo that fails to load (offline, deleted, blocked), falls back to the initials at once, the same everywhere.
// The look (size, colour, ring) stays the caller's own class; this only decides what goes inside it.
import { useEffect, useState, type ElementType } from "react";
import { pictureUrl } from "../lib/picture-url.ts";

type Props = {
  src?: string | null;
  /** What shows without a photo. */
  initials: string;
  /** The look: the caller's class (avatar, avatar-small, duo-disc, podium-disc …). */
  className?: string;
  /** The element, a span unless the place needs another. */
  as?: ElementType;
  /** Picture rows in a long list load as they come near. */
  lazy?: boolean;
  width?: number;
  height?: number;
};

export function Picture({ src, initials, className, as: Tag = "span", lazy = false, width, height }: Props) {
  const url = pictureUrl(src);
  const [failed, setFailed] = useState(false);
  // A different photo (the person changed it) gets its own chance.
  useEffect(() => setFailed(false), [url]);
  return (
    <Tag className={className} aria-hidden="true">
      {url && !failed ? <img src={url} alt="" width={width} height={height} loading={lazy ? "lazy" : undefined} onError={() => setFailed(true)} /> : initials}
    </Tag>
  );
}
