// Te reo Maori ("mi") for the players' app's own per-screen namespaces (build sheet item 3.8): Compete's board,
// skill ratings, open matches (Play sign-up), the rotating-partner card and the phone sign-in. The app's main
// words are in ./app-mi.ts, and this file is exported from there, so one lazy chunk carries all of te reo Maori and
// nothing of it is in the first screen's JavaScript.
//
// EVERY STRING HERE IS A FIRST DRAFT that a fluent te reo Maori speaker must review before launch
// (docs/i18n/te-reo-maori.md). Each namespace is a PARTIAL dictionary: a key left out reads in English at runtime
// (apps/app/src/lib/ns-words.ts), and that is on purpose where a word wasn't certain. Keep the same {placeholders}
// as English (a test checks it). Do not translate brand names (Luvallplay, Wolf Vision, Wolf Points).
import type { PartialMessages } from "./format.ts";
import type { CompeteKey } from "./compete.ts";
import type { HubKey } from "./hub.ts";
import type { OpenMatchesKey } from "./open-matches.ts";
import type { RatingsKey } from "./ratings.ts";
import type { RotationKey } from "./rotation.ts";
import type { SigninPhoneKey } from "./signin-phone.ts";

const compete: PartialMessages<CompeteKey> = {
  compete_filters: "Ngā tātari",
  compete_filters_applied: "Ngā tātari, {n} kua whakamahia",
  compete_show_results: "Whakaatu hua",
  compete_close: "Katia",
  compete_clear: "Whakawātea",
  compete_clear_all: "Whakawātea i ngā tātari",
  compete_applied: "Ngā tātari kua whakamahia",
  compete_jump: "Peke ki ahau",
  compete_pinned: "Tō rārangi: tūranga {rank}, {points}. Peke ki reira.",
  compete_unranked: "Kāore anō ō piro i konei.",
  compete_no_match: "Kāore anō he kaitākaro kei a rātou he piro mō ēnei tātari.",
  compete_count: "{n} kaitākaro",
  compete_count_1: "1 kaitākaro",
  compete_show_all: "Whakaatu katoa {n}",
  compete_by_points: "Piro",
  compete_by_rating: "Whakatauranga pūkenga",
  compete_sport: "Hākinakina",
};

const ratings: PartialMessages<RatingsKey> = {
  title: "Ngā whakatauranga pūkenga",
  loading: "E uta ana i ngā whakatauranga…",
  see_all: "Tirohia ngā whakatauranga",
  doubles: "Takirua",
  singles: "Takitahi",
  empty_title: "Kāore anō he whakatauranga",
  you: "Koe",
  rank_label: "Tūranga {rank}",
  games_n: "{n} tākaro",
  games_one: "1 tākaro",
  games_label: "Ngā tākaro",
  your_rating: "Tō whakatauranga",
  unrated_title: "Kāore anō he whakatauranga",
  rating_label: "Whakatauranga",
  err_failed: "Kāore i taea te uta i ngā whakatauranga. Tirohia tō hononga, ka whakamātau anō.",
  back_to_board: "Ngā whakatauranga katoa",
};

const openMatches: PartialMessages<OpenMatchesKey> = {
  title: "Ngā tākaro tuwhera",
  see_all: "Tirohia katoa",
  loading: "E uta ana…",
  empty_title: "Kāore he tākaro tuwhera i tēnei wā",
  back_to_list: "Ngā tākaro tuwhera katoa",
  slots_free_one: "1 wāhi watea",
  slots_free: "{n} wāhi watea",
  state_full: "Kua kī",
  state_started: "Kua tīmata",
  state_cancelled: "Kua whakakorea",
  you: "koe",
  youre_in: "Kei roto koe",
  who_is_in: "Ko wai kei roto",
  free_slot: "Wāhi watea",
  discipline_singles: "Takitahi",
  discipline_doubles: "Takirua",
  detail_title: "Tākaro tuwhera",
  join: "Hono ki tēnei tākaro",
  joining: "E hono ana…",
  leave: "Wehe i te tākaro",
  leave_confirm: "Āe, ka wehe",
  leaving: "E wehe ana…",
  cancel_match: "Whakakore i te tākaro",
  post: "Tuku i tētahi tākaro",
  form_date: "Rā",
  form_start: "Wā tīmata",
  form_submit: "Tuku i te tākaro",
  form_sending: "E tuku ana…",
  form_cancel: "Katia",
  err_failed: "Kāore i taea. Tirohia tō hononga, ka whakamātau anō.",
};

const rotation: PartialMessages<RotationKey> = {
  mine_title: "Tō tākaro e whai ake nei",
  mine_court: "Kōti {n}",
  mine_round: "Rauna {n}",
  mine_partner: "Me {name}",
  rounds_title: "Ngā rauna",
  round_n: "Rauna {n}",
  round_live: "E tākaro ana ināianei",
  round_done: "Kua oti",
  status_finished: "Kua oti",
  court_n: "Kōti {n}",
  col_player: "Kaitākaro",
  you: "koe",
};

const signinPhone: PartialMessages<SigninPhoneKey> = {
  signin_method_label: "Takiuru mā",
  signin_method_email: "Īmēra",
  signin_method_phone: "Waea",
  signin_phone: "Nama waea pūkoro",
};

// The app restructure's words (./hub.ts): only the ones we are sure of; the rest read in English.
const hub: PartialMessages<HubKey> = {
  tabs_label: "Hapori",
  tab_market: "Mākete",
  me_tabs_label: "Ahau",
};

/** Keyed by the name the screen asks for (apps/app/src/lib/ns-words.ts). */
export const miNs = { compete, ratings, openMatches, rotation, signinPhone, hub };
