// Rotating-partner social nights (build sheet item 2.3, module `round-robin`) as
// pure code: no I/O, no database. The web app's API and admin and the players'
// app all read these, so no screen decides on its own who plays whom, whether a
// score counts or who is ahead.
export * from "./king.ts";
export * from "./mexicano.ts";
export * from "./rules.ts";
export * from "./schedule.ts";
export * from "./standings.ts";
