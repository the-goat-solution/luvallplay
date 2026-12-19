// Where each club's API is, as a server last said: the person's club list (clubs.list) and the club directory
// (clubs.directory) each carry an `apiBase` per club (Phase 3 step 11: a deployment can serve every club of its region).
// A club opened from the directory before the person is in it (its invite: config, where they stand, join) asks the
// API that serves it, not only the app's own host. The app still only sends a session to a host it trusts
// (lib/api-host.ts trustedHost): an apiBase it doesn't trust falls back to the home host, which says 404 for a club it
// doesn't serve, and the invite then shows the club's own website (screens/Invite.tsx). No React, so tests import it.

export type ClubApiBases = {
  /** Keeps the `apiBase` of each club that has one (a club without one keeps what was known). */
  remember: (clubs: readonly { slug: string; apiBase?: string | null }[]) => void;
  /** The club's API base when a server has said one, else undefined (the home host). */
  of: (slug: string | null | undefined) => string | undefined;
};

export function clubApiBases(max = 500): ClubApiBases {
  const known = new Map<string, string>();
  return {
    remember(clubs) {
      for (const c of clubs) {
        if (typeof c.apiBase !== "string" || !c.apiBase) continue;
        if (known.size >= max && !known.has(c.slug)) known.clear();
        known.set(c.slug, c.apiBase);
      }
    },
    of: (slug) => (slug ? known.get(slug) : undefined),
  };
}

/** Where each club's API is, as the club list and the directory last said. Lives here, not in app.ts, so the first screen doesn't carry it. */
export const clubApis = clubApiBases();

/** Remembers the clubs' API bases from a server's answer (clubs.list, clubs.directory), and gives the answer back. */
export function withClubApis<R extends { clubs: readonly { slug: string; apiBase?: string | null }[] }>(answer: R): R {
  clubApis.remember(answer.clubs);
  return answer;
}

/**
 * Whether the "Club admin" button (the website's admin) is shown for a club: the person runs it and the server opens
 * its web admin. A club a server serves only through the app (several clubs per deployment) says `webAdmin: false`: its
 * admin tools are in the app (who can join, requests, cash payments). An older server doesn't say: as before.
 */
export function opensWebAdmin(club: { canOpenAdmin: boolean; webAdmin?: boolean }): boolean {
  return club.canOpenAdmin && club.webAdmin !== false;
}
