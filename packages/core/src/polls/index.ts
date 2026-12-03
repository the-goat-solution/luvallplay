// Availability polls (build sheet item 1.3, module `polls`) as pure code: no
// I/O, no database. The web app's API and the players' app both read these,
// so a screen never decides on its own whether a poll is open, whether a vote
// counts or which time suits most people.
export * from "./rules.ts";
// The lineup and waiting list built from a closed poll (item 1.4).
export * from "./lineup.ts";
