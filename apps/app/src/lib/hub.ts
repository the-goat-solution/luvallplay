// Community's two tabs (screens/community/Hub.tsx), the pure part.

export type HubTab = "posts" | "marketplace";

/**
 * The tabs Community shows this person: Posts with Social, Marketplace with the Marketplace, in that order. The tab
 * they are on is always among them (its own page decides whether it can be read), so the frame never loses the place
 * the person stands on.
 */
export function hubTabs(social: boolean, market: boolean, current: HubTab): HubTab[] {
  const all: HubTab[] = ["posts", "marketplace"];
  return all.filter((id) => id === current || (id === "posts" ? social : market));
}
