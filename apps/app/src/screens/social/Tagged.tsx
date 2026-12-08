// A post's or comment's words with its tags drawn: each tag is the person's name, as the server read it just now,
// linked to their profile. A token with no person behind it (they took the tag off, or this reader can't see them)
// is a plain "@someone", never a link and never the token itself.
import { Link } from "@tanstack/react-router";
import { tagParts } from "@luvallplay/core/social";
import type { Tag } from "./logic.ts";
import { useTagsT } from "./words.ts";

export function Tagged({ body, tags }: { body: string; tags?: readonly Tag[] }) {
  const tt = useTagsT();
  return (
    <>
      {tagParts(body).map((part, i) => {
        if (part.type === "text") return part.text;
        const tag = tags?.find((g) => g.publicId === part.publicId);
        return tag ? (
          <Link key={i} to="/community/people/$id" params={{ id: tag.publicId }} className="social-tag" data-mine={tag.mine || undefined}>@{tag.displayName}</Link>
        ) : (
          <span key={i} className="social-tag social-tag-gone">@{tt("someone")}</span>
        );
      })}
    </>
  );
}
