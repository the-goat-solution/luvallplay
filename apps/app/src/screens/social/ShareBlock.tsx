// Writing, under the new navigation (lib/nav-flag.ts): your picture (the way to your Community profile) and "Share
// something", which opens the composer (Composer.tsx) in its place. The composer stays on the page while put away, so
// what was typed is still there when it is opened again.
import { useEffect, useRef, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { Composer } from "./Composer.tsx";
import { Avatar } from "./PostHeader.tsx";
import type { SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";

/** `picture`: the person's own picture, the way to their profile (not in Community itself, whose title row has it). */
export function ShareBlock({ me, inputRef, open, onOpen, club, picture = true }: { me: SocialMe; inputRef: RefObject<HTMLTextAreaElement | null>; open: boolean; onOpen: (open: boolean) => void; club?: string; picture?: boolean }) {
  const { t } = useSocialT();
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(open);
  // Opened: to the box. Put away: back to the button that opens it.
  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (was.current) button.current?.focus();
    was.current = open;
  }, [open, inputRef]);
  if (me.clubs.length === 0) return null;
  const profile = me.profile;
  return (
    <>
      {!open && (
        <div className="social-share">
          {profile && picture && (
            <Link to="/community/people/$id" params={{ id: profile.publicId }} className="social-share-me" aria-label={t("my_profile")} title={t("my_profile")}>
              <Avatar name={profile.displayName} src={profile.avatarUrl} />
            </Link>
          )}
          <button type="button" ref={button} className="social-share-button" onClick={() => onOpen(true)}>
            <span>{t("compose_label")}</span>
            <Icon name="image" size={20} />
          </button>
        </div>
      )}
      <div hidden={!open}>
        <Composer me={me} inputRef={inputRef} startClub={club} lockClub={!!club} onClose={() => onOpen(false)} />
      </div>
    </>
  );
}
