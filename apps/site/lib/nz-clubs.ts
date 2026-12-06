// The free NZ badminton club directory (build sheet 3.7): the clubs of the site's own club list (the one Find a
// club shows) that play badminton in New Zealand. Nothing else feeds it: no outside clubs, no scraped data, no
// platform record. A club is here only because it is in that list with its say-so. The words are in lib/messages.ts
// (`nzclubs`); the page is components/NzClubs.tsx.
import { messages } from "./messages.ts";
import { originFor } from "./site.ts";
import type { Club, Content, Lang } from "./types";

export const NZ_PATH = "/nz-badminton-clubs";
export const NZ_COUNTRY = "New Zealand";
export const NZ_SPORT = "badminton";

/** The badminton clubs in New Zealand, by name. */
export function nzBadmintonClubs(clubs: readonly Club[]): Club[] {
  return clubs.filter((c) => c.sportKey === NZ_SPORT && c.country === NZ_COUNTRY).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** CollectionPage, ItemList of SportsClub (only what the club list holds) and BreadcrumbList, as one JSON-LD graph. */
export function nzSchema(lang: Lang, content: Content) {
  const m = messages[lang];
  const origin = originFor(lang);
  const url = `${origin}/${lang}${NZ_PATH}`;
  const clubs = nzBadmintonClubs(content.clubs);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        url,
        name: m.nzclubs.title,
        description: m.nzclubs.seoDescription,
        inLanguage: lang,
        ...(clubs.length ? { mainEntity: { "@id": `${url}#clubs` } } : {}),
      },
      ...(clubs.length
        ? [
            {
              "@type": "ItemList",
              "@id": `${url}#clubs`,
              name: m.nzclubs.listTitle,
              numberOfItems: clubs.length,
              itemListElement: clubs.map((c, i) => ({
                "@type": "ListItem",
                position: i + 1,
                item: {
                  "@type": "SportsClub",
                  name: c.name,
                  sport: "Badminton",
                  url: c.url,
                  address: { "@type": "PostalAddress", addressLocality: c.city, addressCountry: "NZ" },
                },
              })),
            },
          ]
        : []),
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: m.nzclubs.home, item: `${origin}/${lang}` },
          { "@type": "ListItem", position: 2, name: m.nav.findClub, item: `${origin}/${lang}/find-a-club` },
          { "@type": "ListItem", position: 3, name: m.nzclubs.title, item: url },
        ],
      },
    ],
  };
}
