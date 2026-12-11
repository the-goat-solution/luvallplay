// Which tables belong to a club and which to the platform (build plan §6.1).
//
// Every table in the public schema is in exactly one list; a test fails on a
// table that is in neither (tests/tenant-id.test.ts), so a new table can't
// ship without the decision being made. The lists drive the tenant_id
// checks now, and row-level security and the tenant-isolation suite later
// (Phase 3 step 10).

/** Club-owned: every row has a tenant_id, and a club only ever sees its own. */
export const CLUB_OWNED_TABLES = [
  "admin_audit_log",
  "admin_invites",
  "api_tokens",
  "arena_after_game",
  "arena_challenges",
  "arena_code_attempts",
  "arena_codes",
  "arena_match_stats",
  "arena_pair_members",
  "arena_pairs",
  "arena_player_ranks",
  "attendance",
  "bank_matches",
  "bank_rules",
  "bank_transactions",
  "bookings",
  "cancellation_feedback",
  "casual_play_profiles",
  "casual_play_sessions",
  "club_covers", // the cover pictures an admin tried to set, and their check (0049)
  "club_forms",
  "club_join_requests", // a person asking to join a request-to-join club (0044)
  "club_members",
  "club_plans",
  "club_roles",
  "club_settings",
  "day_requests",
  "day_signup_settings",
  "donations",
  "finance_entries",
  "finance_settings",
  "finance_sync_state",
  "form_signatures",
  "guardianships",
  "jersey_registrations",
  "junior_attendance",
  "junior_bookings",
  "junior_deletion_requests",
  "junior_emergency_contacts",
  "junior_medical_notes",
  "junior_payment_records",
  "junior_safety_checks",
  "junior_profiles",
  "membership_cash_requests", // a member asking to join or renew paying in cash, until an admin confirms (0051)
  "membership_reminders_sent",
  "memberships",
  "message_threads",
  "match_result_players", // who played on each side of a recorded game result (0047)
  "match_results", // a played game's result: entered, validated, disputed or void (0047)
  "ladder_challenges", // a challenge between two ladder pairs and how it was settled (0061)
  "ladder_pairs", // two club members registered as a standing pair on the club's ladder (0061)
  "ladder_pauses", // one holiday pause of a ladder pair, the history behind "twice in 12 months" (0067)
  "ladder_season_results", // a season's final table: each pair's position and points when it ended (0067)
  "ladder_seasons", // a club's ended ladder season (0067)
  "messages",
  "mini_game_draws",
  "mini_game_scores",
  "open_match_players", // who is in an open match, the poster included (0046)
  "open_matches", // a game a member posted that needs more players (0046)
  "player_absences",
  "player_blocks", // one player hides another's notes, pair name and photo, in one club (0029)
  "player_photos",
  "poll_lineup_entries", // a person playing, waiting or withdrawn on a lineup (0042)
  "poll_lineups", // the lineup built from a poll for one time (0042)
  "poll_options", // an availability poll's times (0040)
  "poll_votes", // a member's answer for one time (0040)
  "polls", // an availability poll (0040)
  "pricing_plans",
  "rotation_byes", // who sits a round out in a rotating-partner night (0057)
  "rotation_event_players", // who is playing a rotating-partner night (0057)
  "rotation_events", // a rotating-partner social night: format, courts, points, status (0057)
  "rotation_match_players", // who is on each side of a night's match (0057)
  "rotation_matches", // a match of a round, on a court, with its side scores (0057)
  "rotation_rounds", // a round of a night: pending, live or done (0057)
  "rr_results",
  "session_alert_state",
  "session_fill_ins",
  "sessions",
  "shop_order_items",
  "shop_orders",
  "shop_products",
  "shop_stock_log",
  "shop_variants",
  "stripe_payouts",
  "tenant_modules",
  "usage_counters",
  "waitlist",
  "webhook_deliveries",
  "webhook_endpoints",
  "wv_labels",
  "wv_models",
  "wv_passes",
  "wv_updates",
] as const;

/**
 * Platform-wide: accounts and sign-in (one Luvallplay account across clubs),
 * the clubs themselves, platform staff, and leftovers that are no longer
 * used. No tenant_id.
 */
export const PLATFORM_TABLES = [
  "admin_handoffs", // single-use sign-in handoff for an account
  "auth_codes", // sign-in codes
  "bug_reports", // a person's own bug or error report from inside the app (platform staff handle it; 0060)
  "club_onboardings", // a new club being set up from the platform console, or applying from the public page (club_id once created, not tenant_id; 0036, 0070)
  "link_previews", // link previews' cache: public pages' titles by normalised link; names no person, post or club (0064)
  "content_reports", // a report about a profile, post or comment (club_id, not tenant_id; the reporter's words sealed)
  "market_commitments", // a buyer's "I want to buy" on a listing
  "market_contact_reveals", // each time the contact button gave someone an email (insert only)
  "market_listing_photos",
  "market_listings", // an item for sale, seen across clubs (club_id; seller_club_id for a club's own listing)
  "market_members", // a person who joined the Marketplace (18+, the rules, a display name)
  "market_notices", // a person's Marketplace notices, in-app only (ids and a kind)
  "market_questions", // public questions on a listing, and the seller's answers
  "market_trade_ratings", // one side's trade rating of the other after a completed sale (blind until published; 0069)
  "market_trades", // a sale to the buyer the seller confirmed: what trade ratings hang off (0069)
  "moderation_actions", // what a moderator did, by id (insert only)
  "moderation_evidence", // a sealed copy of the content of a child-safety report (insert only)
  "plans", // what Luvallplay offers, per country and sport
  "notify_channels", // how a person is notified: email and in-app messages (account-wide)
  "platform_admins",
  "platform_readiness_gates", // the §11.3 readiness gates a platform admin ticked, with the evidence link (0070)
  "player_events", // account events (sign-in, install)
  "player_identities", // which Apple ID belongs to which account (the refresh token sealed)
  "player_sessions",
  "player_sport_profiles", // how a person plays, per sport; private to them (0045)
  "push_devices", // a person's phones that asked for notifications (the address sealed)
  "push_prefs", // which kinds of notification a person asked for
  "player_settings", // platform switches (SMS on/off, alert timestamps)
  "players", // the global identity
  "rate_limits", // shared rate-limit counters (hashed keys)
  "rating_history", // a person's rated weeks per sport and discipline; theirs only (0051)
  "rating_global_profiles", // a person's opt-in to wider rating boards: a row is "on", no row is "off" (0068)
  "rating_matches", // the ledger of verified games that count towards ratings (club_id, not tenant_id; 0051)
  "ratings", // a person's skill rating per sport and discipline, across clubs (0051)
  "schema_runs", // unused since Phase 2; dropped in a later release
  "player_suspensions", // a moderator's decisions about a person; they outlive the account (insert only)
  "sms_sends", // sign-in texts
  "social_club_bans", // a club switches a person off in its own space (club_id, not tenant_id)
  "social_club_recaps", // a club's weekly recap post, one per club and ISO week (club_id, not tenant_id; 0058)
  "social_comments",
  "social_follows",
  "social_kudos",
  "social_post_photos", // a post's photos after its first, positions 2 to 6 (the post names the club; 0065)
  "social_posts", // a post in one club's space (club_id); the queries name the club
  "social_profiles", // a person's opt-in social profile, one across clubs
  "social_tags", // a person tagged in a post or comment (the words name them by public id; 0048)
  "stripe_events", // Stripe events already handled
  "tenants",
  "user_blocks", // one person blocks another (Social and the Marketplace)
  // Unused copies from before previews had their own database (Phase 0).
  "pv_arena_after_game",
  "pv_arena_challenges",
  "pv_arena_code_attempts",
  "pv_arena_codes",
  "pv_arena_match_stats", // 0054: the copy no earlier migration made
  "pv_arena_pair_members",
  "pv_arena_pairs",
  "pv_arena_player_ranks",
  "pv_wv_labels",
  "pv_wv_models",
  "pv_wv_passes",
  "pv_wv_updates",
] as const;

export type ClubOwnedTable = (typeof CLUB_OWNED_TABLES)[number];

/**
 * Tables that used to find their person by email alone and now also carry
 * user_id (Phase 3 step 3). The email stays as the contact field; a row for
 * someone without an account has no user_id. Database triggers keep the link
 * in step (migration 0005), whichever app version writes the row.
 */
export const EMAIL_LINKED_TABLES = [
  "attendance",
  "bookings",
  "casual_play_profiles",
  "day_requests",
  "donations",
  "jersey_registrations",
  "memberships",
  "player_absences",
  "session_fill_ins",
  "waitlist",
] as const;
