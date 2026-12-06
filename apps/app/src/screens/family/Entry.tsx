// The way into Family from My profile: one row per club that has Juniors on.
// Renders nothing for a club without it, so nobody else sees a change.
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { juniorsEntry } from "@luvallplay/i18n/juniors-entry";
import { useCurrentClub, useEnterClub } from "../../hooks.tsx";
import { useNs } from "../../lib/ns-words.ts";

export function FamilyEntry() {
  // Only what the row needs is imported here: the Family screen's own code and words load when it opens.
  const { current, config } = useCurrentClub();
  const on = !!config && config.modules.includes("juniors");
  const enter = useEnterClub();
  const words = useNs("juniorsEntry", juniorsEntry);
  if (!on || !current) return null;
  return (
    <Link to="/family" className="card row" onClick={enter} data-entry="family">
      <span className="row-text">
        <strong>{words("family_entry")}</strong>
        <span className="muted small">{words("family_entry_sub", { club: current.name })}</span>
      </span>
      <Icon name="chevronRight" size={20} />
    </Link>
  );
}
