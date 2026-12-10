// Drizzle schema of the production database (public schema).
//
// Generated with `drizzle-kit pull` from a database built by the baseline
// migration (db/migrations/0000_baseline.sql), then corrected for three known
// pull bugs: empty-string defaults, wrong index operator classes, and
// composite keys listed in alphabetical instead of real column order. Column
// names are kept as in SQL (snake_case), so rows look exactly like the raw
// queries' rows.
//
// The schema drift check (tests/schema-drift.test.ts) proves a database built
// from this file alone equals docs/schema/production.sql, and that Drizzle
// Kit sees nothing to migrate. Change the schema here, then
// `npx drizzle-kit generate` for the migration (see db/README.md).
import { pgTable, numeric, index, check, bigserial, timestamp, integer, text, jsonb, foreignKey, unique, serial, uniqueIndex, date, boolean, smallint, bigint, real, primaryKey, doublePrecision } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"



export const admin_audit_log = pgTable("admin_audit_log", {
	id: bigserial({ mode: "bigint" }).primaryKey().notNull(),
	at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	actor_player_id: integer(),
	actor_kind: text().notNull(),
	action: text().notNull(),
	target: text(),
	meta: jsonb().default({}).notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("admin_audit_log_at").using("btree", table.at.desc().nullsFirst()),
	check("admin_audit_log_actor_kind_check", sql`actor_kind = ANY (ARRAY['player'::text, 'break-glass'::text, 'script'::text, 'system'::text])`),
]);

export const admin_handoffs = pgTable("admin_handoffs", {
	id: serial().primaryKey().notNull(),
	token_hash: text().notNull(),
	player_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	used_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "admin_handoffs_player_id_fkey"
		}).onDelete("restrict"),
	unique("admin_handoffs_token_hash_key").on(table.token_hash),
]);

export const admin_invites = pgTable("admin_invites", {
	id: serial().primaryKey().notNull(),
	email: text().notNull(),
	role: text().notNull(),
	invited_by: integer(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	accepted_at: timestamp({ withTimezone: true, mode: 'string' }),
	accepted_player_id: integer(),
	revoked_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// One per club.
	uniqueIndex("admin_invites_one_pending").using("btree", table.tenant_id.asc().nullsLast(), table.email.asc().nullsLast()).where(sql`((accepted_at IS NULL) AND (revoked_at IS NULL))`),
	check("admin_invites_role_check", sql`role = ANY (ARRAY['owner'::text, 'admin'::text, 'coach'::text])`),
]);

export const api_tokens = pgTable("api_tokens", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	name: text().notNull(),
	scopes: text().array().notNull(),
	token_hash: text().notNull(),
	prefix: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	last_used_at: timestamp({ withTimezone: true, mode: 'string' }),
	revoked_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "api_tokens_player_id_fkey"
		}).onDelete("restrict"),
	unique("api_tokens_token_hash_key").on(table.token_hash),
]);

export const arena_challenges = pgTable("arena_challenges", {
	id: serial().primaryKey().notNull(),
	// NULL for a singles challenge (migration 0053): one player is no pair.
	posting_pair: integer(),
	p1: integer().notNull(),
	p2: integer().notNull(),
	accepting_pair: integer(),
	a1: integer(),
	a2: integer(),
	note: text(),
	status: text().default('open').notNull(),
	available_until: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	posted_by: integer().notNull(),
	posted_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	accepted_by: integer(),
	accepted_at: timestamp({ withTimezone: true, mode: 'string' }),
	called_off_by: integer(),
	checked_in_at: timestamp({ withTimezone: true, mode: 'string' }),
	played_on: date(),
	score_posting: integer(),
	score_accepting: integer(),
	retired_by: text(),
	entered_by: integer(),
	entered_at: timestamp({ withTimezone: true, mode: 'string' }),
	confirmed_by: integer(),
	auto_confirmed: boolean().default(false).notNull(),
	disputed_by: integer(),
	disputed_at: timestamp({ withTimezone: true, mode: 'string' }),
	dispute_note: text(),
	resolved_by_admin: boolean().default(false).notNull(),
	completed_at: timestamp({ withTimezone: true, mode: 'string' }),
	void_reason: text(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Singles (migration 0053): the format, and the one person a singles challenge was sent to.
	format: text().default('doubles').notNull(),
	invited_player: integer(),
}, (table) => [
	check("arena_challenges_format_check", sql`format = ANY (ARRAY['doubles'::text, 'singles'::text])`),
	check("arena_challenges_singles_shape_check", sql`((format = 'doubles'::text) AND (posting_pair IS NOT NULL)) OR ((format = 'singles'::text) AND (posting_pair IS NULL) AND (accepting_pair IS NULL) AND (invited_player IS NOT NULL) AND (p2 = p1) AND ((a1 IS NULL) OR (a2 = a1)))`),
	uniqueIndex("arena_challenges_one_open").using("btree", table.posting_pair.asc().nullsLast()).where(sql`(status = 'open'::text)`),
	index("arena_challenges_status").using("btree", table.status.asc().nullsLast()),
]);

export const arena_code_attempts = pgTable("arena_code_attempts", {
	player_id: integer().notNull(),
	at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const arena_codes = pgTable("arena_codes", {
	id: serial().primaryKey().notNull(),
	purpose: text().notNull(),
	code_hash: text().notNull(),
	owner_id: integer().notNull(),
	challenge_id: integer(),
	status: text().default('live').notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	consumed_by: integer(),
	consumed_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("arena_codes_hash").using("btree", table.purpose.asc().nullsLast(), table.code_hash.asc().nullsLast()).where(sql`(status = 'live'::text)`),
]);

export const arena_match_stats = pgTable("arena_match_stats", {
	challenge_id: integer().primaryKey().notNull(),
	recorded_by: integer().notNull(),
	stats: jsonb().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	status: text().default('final').notNull(),
	live: jsonb(),
	live_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const arena_pairs = pgTable("arena_pairs", {
	id: serial().primaryKey().notNull(),
	player_low: integer().notNull(),
	player_high: integer().notNull(),
	name: text(),
	formed_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	ended_at: timestamp({ withTimezone: true, mode: 'string' }),
	ended_reason: text(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const arena_player_ranks = pgTable("arena_player_ranks", {
	player_id: integer().notNull(),
	seen_index: integer().default(0).notNull(),
	peak_index: integer().default(0).notNull(),
	was_tarnished: boolean().default(false).notNull(),
	polished_at: timestamp({ withTimezone: true, mode: 'string' }),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.player_id], name: "arena_player_ranks_pkey"}),
]);

export const auth_codes = pgTable("auth_codes", {
	id: serial().primaryKey().notNull(),
	email: text().notNull(),
	code_hash: text().notNull(),
	link_token_hash: text().notNull(),
	attempts: integer().default(0).notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	consumed_at: timestamp({ withTimezone: true, mode: 'string' }),
	ip_hash: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("auth_codes_email_idx").using("btree", table.email.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	unique("auth_codes_link_token_hash_key").on(table.link_token_hash),
]);

export const bank_rules = pgTable("bank_rules", {
	id: serial().primaryKey().notNull(),
	pattern: text().notNull(),
	direction: text().notNull(),
	action: text().notNull(),
	status: text(),
	category: text(),
	name: text(),
	method: text(),
	person: text(),
	auto: boolean().default(false).notNull(),
	hits: integer().default(0).notNull(),
	last_used_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	unique("bank_rules_pattern_direction_key").on(table.tenant_id, table.pattern, table.direction),
	check("bank_rules_action_check", sql`action = ANY (ARRAY['create'::text, 'classify'::text])`),
	check("bank_rules_direction_check", sql`direction = ANY (ARRAY['in'::text, 'out'::text])`),
]);

export const bookings = pgTable("bookings", {
	id: serial().primaryKey().notNull(),
	session_date: date().notNull(),
	first_name: text().notNull(),
	last_name: text().notNull(),
	email: text().notNull(),
	phone: text(),
	payment_intent_id: text(),
	status: text().default('pending').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	reminder_sent_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("bookings_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	index("bookings_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "bookings_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.tenant_id, table.session_date],
			foreignColumns: [sessions.tenant_id, sessions.date],
			name: "bookings_session_date_fkey"
		}),
	unique("bookings_payment_intent_id_key").on(table.payment_intent_id),
]);

// A person's own bug or error report from inside the app (0060). Platform staff are told and handle it.
export const bug_reports = pgTable("bug_reports", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	player_id: integer().notNull(),
	kind: text().notNull(),
	message: text().notNull(),
	screen: text(),
	app_build: text(),
	platform: text().notNull(),
	status: text().default('open').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	handled_at: timestamp({ withTimezone: true, mode: 'string' }),
	handled_by: integer(),
}, (table) => [
	index("bug_reports_player_created_idx").using("btree", table.player_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	index("bug_reports_status_created_idx").using("btree", table.status.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "bug_reports_player_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.handled_by], foreignColumns: [players.id], name: "bug_reports_handled_by_fkey" }).onDelete("restrict"),
	check("bug_reports_kind_check", sql`kind = ANY (ARRAY['bug'::text, 'error'::text])`),
	check("bug_reports_message_check", sql`(char_length(message) >= 5) AND (char_length(message) <= 2000)`),
	check("bug_reports_screen_check", sql`(screen IS NULL) OR (char_length(screen) <= 200)`),
	check("bug_reports_app_build_check", sql`(app_build IS NULL) OR (char_length(app_build) <= 60)`),
	check("bug_reports_platform_check", sql`platform = ANY (ARRAY['ios'::text, 'android'::text, 'web'::text])`),
	check("bug_reports_status_check", sql`status = ANY (ARRAY['open'::text, 'done'::text])`),
]);

export const cancellation_feedback = pgTable("cancellation_feedback", {
	id: serial().primaryKey().notNull(),
	player_id: integer(),
	membership_id: integer(),
	action: text().notNull(),
	reason: text().notNull(),
	comment: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "cancellation_feedback_player_id_fkey"
		}).onDelete("restrict"),
]);

export const club_roles = pgTable("club_roles", {
	player_id: integer().notNull(),
	role: text().notNull(),
	granted_by: integer(),
	granted_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.player_id], name: "club_roles_pkey"}),
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "club_roles_player_id_fkey"
		}).onDelete("restrict"),
	check("club_roles_role_check", sql`role = ANY (ARRAY['owner'::text, 'admin'::text, 'coach'::text])`),
]);

export const casual_play_profiles = pgTable("casual_play_profiles", {
	email: text().notNull(),
	tier: smallint(),
	nickname: text(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("casual_play_profiles_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.email], name: "casual_play_profiles_pkey"}),
	index("casual_play_profiles_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "casual_play_profiles_user_id_fkey"
		}).onDelete("restrict"),
]);

export const casual_play_sessions = pgTable("casual_play_sessions", {
	date: date().notNull(),
	state: jsonb().notNull(),
	version: integer().default(1).notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.date], name: "casual_play_sessions_pkey"}),
]);

export const day_requests = pgTable("day_requests", {
	id: serial().primaryKey().notNull(),
	day: text().notNull(),
	name: text().notNull(),
	email: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	notified_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("day_requests_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	// One per club.
	uniqueIndex("day_requests_pending_idx").using("btree", table.tenant_id.asc().nullsLast(), table.day.asc().nullsLast(), sql`lower(email)`).where(sql`(notified_at IS NULL)`),
	index("day_requests_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "day_requests_user_id_fkey"
		}).onDelete("restrict"),
]);

export const day_signup_settings = pgTable("day_signup_settings", {
	day: text().notNull(),
	paused: boolean().default(false).notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.day], name: "day_signup_settings_pkey"}),
]);

export const donations = pgTable("donations", {
	id: serial().primaryKey().notNull(),
	email: text().notNull(),
	first_name: text().notNull(),
	last_name: text().notNull(),
	amount_cents: integer().notNull(),
	frequency: text().default('once').notNull(),
	stripe_payment_intent_id: text(),
	stripe_subscription_id: text(),
	status: text().default('pending').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("donations_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	index("donations_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "donations_user_id_fkey"
		}).onDelete("restrict"),
	unique("donations_stripe_payment_intent_id_key").on(table.stripe_payment_intent_id),
	unique("donations_stripe_subscription_id_key").on(table.stripe_subscription_id),
]);

export const bank_transactions = pgTable("bank_transactions", {
	id: serial().primaryKey().notNull(),
	source: text().notNull(),
	external_id: text().notNull(),
	account: text(),
	txn_date: date().notNull(),
	description: text().default('').notNull(),
	reference: text(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amount_cents: bigint({ mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	balance_cents: bigint({ mode: "number" }),
	status: text().default('unmatched').notNull(),
	entry_id: integer(),
	payout_id: text(),
	auto_matched: boolean().default(false).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	match_reason: text(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("bank_transactions_date_idx").using("btree", table.txn_date.asc().nullsLast()),
	foreignKey({
			columns: [table.entry_id],
			foreignColumns: [finance_entries.id],
			name: "bank_transactions_entry_id_fkey"
		}).onDelete("set null"),
	unique("bank_transactions_entry_id_key").on(table.entry_id),
	unique("bank_transactions_external_id_key").on(table.external_id),
	check("bank_transactions_status_check", sql`status = ANY (ARRAY['unmatched'::text, 'matched'::text, 'stripe_payout'::text, 'cash_deposit'::text, 'cash_withdrawal'::text, 'internal'::text, 'ignored'::text])`),
]);

export const messages = pgTable("messages", {
	id: serial().primaryKey().notNull(),
	thread_id: integer().notNull(),
	sender: text().notNull(),
	body: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("messages_thread_idx").using("btree", table.thread_id.asc().nullsLast(), table.created_at.asc().nullsLast()),
	foreignKey({
			columns: [table.thread_id],
			foreignColumns: [message_threads.id],
			name: "messages_thread_id_fkey"
		}).onDelete("cascade"),
	check("messages_sender_check", sql`sender = ANY (ARRAY['player'::text, 'admin'::text])`),
]);

export const message_threads = pgTable("message_threads", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	subject: text().notNull(),
	status: text().default('open').notNull(),
	started_by: text().default('player').notNull(),
	last_message_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	unread_for_admin: boolean().default(false).notNull(),
	unread_for_player: boolean().default(false).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("message_threads_player_idx").using("btree", table.player_id.asc().nullsLast(), table.last_message_at.desc().nullsFirst()),
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "message_threads_player_id_fkey"
		}).onDelete("restrict"),
	check("message_threads_status_check", sql`status = ANY (ARRAY['open'::text, 'closed'::text])`),
]);

export const finance_settings = pgTable("finance_settings", {
	key: text().notNull(),
	value: jsonb().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.key], name: "finance_settings_pkey"}),
]);

export const finance_sync_state = pgTable("finance_sync_state", {
	key: text().notNull(),
	last_started_at: timestamp({ withTimezone: true, mode: 'string' }),
	last_finished_at: timestamp({ withTimezone: true, mode: 'string' }),
	last_error: text(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.key], name: "finance_sync_state_pkey"}),
]);

export const jersey_registrations = pgTable("jersey_registrations", {
	id: serial().primaryKey().notNull(),
	ref_code: text(),
	first_name: text().notNull(),
	last_name: text().notNull(),
	email: text().notNull(),
	email_normalized: text().notNull(),
	phone: text().notNull(),
	phone_normalized: text().notNull(),
	name_normalized: text().notNull(),
	size: text().notNull(),
	print_name: text(),
	print_number: integer(),
	price_cents: integer().notNull(),
	early_bird: boolean().notNull(),
	status: text().default('pending').notNull(),
	paid_cents: integer(),
	paid_at: timestamp({ withTimezone: true, mode: 'string' }),
	paid_by: text(),
	bank_txn_id: integer(),
	entry_id: integer(),
	ip_hash: text(),
	device_id: text(),
	flags: text().array().default(sql`'{}'::text[]`).notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lang: text().default('en').notNull(),
	print_country: text(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("jersey_registrations_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	// One per club.
	uniqueIndex("jersey_one_per_email").using("btree", table.tenant_id.asc().nullsLast(), table.email_normalized.asc().nullsLast()).where(sql`(status = ANY (ARRAY['pending'::text, 'paid'::text]))`),
	index("jersey_registrations_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "jersey_registrations_user_id_fkey"
		}).onDelete("restrict"),
	unique("jersey_registrations_ref_code_key").on(table.ref_code),
	check("jersey_registrations_status_check", sql`status = ANY (ARRAY['pending'::text, 'paid'::text, 'released'::text, 'cancelled'::text])`),
]);

export const memberships = pgTable("memberships", {
	id: serial().primaryKey().notNull(),
	email: text().notNull(),
	plan: text().notNull(),
	stripe_subscription_id: text(),
	status: text().default('active').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	first_name: text(),
	last_name: text(),
	phone: text(),
	period_start: date(),
	period_end: date(),
	cancel_at_period_end: boolean().default(false).notNull(),
	recurring: boolean().default(true).notNull(),
	stripe_payment_intent_id: text(),
	last_renewal_invoice_id: text(),
	// The club's membership day; no default (0021: it was Three Wolves' 'friday').
	day: text().notNull(),
	renewal_token: text(),
	renewal_reminder_sent_at: timestamp({ withTimezone: true, mode: 'string' }),
	renewal_of: integer(),
	free_days_granted: integer().default(0).notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("memberships_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	index("memberships_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "memberships_user_id_fkey"
		}).onDelete("restrict"),
	unique("memberships_renewal_token_key").on(table.renewal_token),
	unique("memberships_stripe_payment_intent_id_key").on(table.stripe_payment_intent_id),
	unique("memberships_stripe_subscription_id_key").on(table.stripe_subscription_id),
]);

export const mini_game_draws = pgTable("mini_game_draws", {
	id: serial().primaryKey().notNull(),
	teams: jsonb().notNull(),
	matches: jsonb().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	locked_until: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	archived_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// One per club.
	uniqueIndex("mini_game_draws_one_active").using("btree", table.tenant_id.asc().nullsLast()).where(sql`(archived_at IS NULL)`),
]);

export const finance_entries = pgTable("finance_entries", {
	id: serial().primaryKey().notNull(),
	kind: text().notNull(),
	name: text().notNull(),
	category: text().notNull(),
	method: text(),
	person: text(),
	entry_date: date().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amount_cents: bigint({ mode: "number" }).notNull(),
	notes: text(),
	origin: text().default('manual').notNull(),
	external_id: text(),
	external_url: text(),
	receipt_url: text(),
	receipt_access: text(),
	receipt_content_type: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("finance_entries_date_idx").using("btree", table.entry_date.asc().nullsLast()),
	unique("finance_entries_external_id_key").on(table.external_id),
	check("finance_entries_amount_cents_check", sql`amount_cents > 0`),
	check("finance_entries_kind_check", sql`kind = ANY (ARRAY['received'::text, 'spent'::text])`),
	check("finance_entries_origin_check", sql`origin = ANY (ARRAY['manual'::text, 'stripe'::text])`),
]);

export const player_photos = pgTable("player_photos", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	original_url: text().notNull(),
	display_url: text().notNull(),
	thumb_url: text().notNull(),
	width: integer(),
	height: integer(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	bytes: bigint({ mode: "number" }).default(0).notNull(),
	status: text().default('pending').notNull(),
	safesearch: jsonb(),
	caption: text(),
	featured: boolean().default(false).notNull(),
	// The "share this in the Gallery" tick. Empty only for a post's or a listing's photo (0025).
	consent_at: timestamp({ withTimezone: true, mode: 'string' }),
	reviewed_at: timestamp({ withTimezone: true, mode: 'string' }),
	reviewed_by: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	deleted_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// 0025: what the photo is for. Only 'gallery' photos join the Gallery.
	purpose: text().default('gallery').notNull(),
}, (table) => [
	index("player_photos_player_idx").using("btree", table.player_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	index("player_photos_status_idx").using("btree", table.status.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	// 0025: one stored file is one photo, for posts and listings (not the Gallery's rows).
	uniqueIndex("player_photos_file_key").using("btree", table.display_url.asc().nullsLast()).where(sql`(purpose <> 'gallery'::text)`),
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "player_photos_player_id_fkey"
		}).onDelete("restrict"),
	check("player_photos_status_check", sql`status = ANY (ARRAY['pending'::text, 'approved'::text, 'needs_review'::text, 'rejected'::text, 'hidden'::text])`),
	check("player_photos_purpose_check", sql`purpose = ANY (ARRAY['gallery'::text, 'social'::text, 'market'::text])`),
	check("player_photos_gallery_consent_check", sql`(purpose <> 'gallery'::text) OR (consent_at IS NOT NULL)`),
]);

export const player_sessions = pgTable("player_sessions", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	token_hash: text().notNull(),
	user_agent: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	last_seen_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "player_sessions_player_id_fkey"
		}).onDelete("restrict"),
	unique("player_sessions_token_hash_key").on(table.token_hash),
]);

// Phase 5 step 6: a person's phones that asked for notifications. Platform-wide
// (an account's, not a club's). The address is sealed by the application.
export const push_devices = pgTable("push_devices", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	platform: text().notNull(),
	// SHA-256 (hex) of the device's address.
	token_hash: text().notNull(),
	// The address, encrypted by the application. Never plain text.
	sealed: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	last_seen_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("push_devices_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "push_devices_player_id_fkey" }).onDelete("restrict"),
	unique("push_devices_token_hash_key").on(table.token_hash),
	check("push_devices_platform_check", sql`platform = ANY (ARRAY['android'::text, 'ios'::text])`),
	check("push_devices_token_hash_check", sql`token_hash ~ '^[0-9a-f]{64}$'::text`),
	check("push_devices_sealed_check", sql`sealed ~ '^v1\\.[a-z0-9-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$'::text`),
]);

// Which kinds of notification a person asked for (no row = don't send).
export const push_prefs = pgTable("push_prefs", {
	player_id: integer().notNull(),
	category: text().notNull(),
	enabled: boolean().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "push_prefs_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.player_id, table.category], name: "push_prefs_pkey" }),
	check("push_prefs_category_check", sql`category = ANY (ARRAY['challenge'::text, 'result'::text, 'message'::text, 'reminder'::text, 'roster'::text, 'payment'::text, 'social'::text])`),
]);

// How a person is notified besides push: email and in-app messages (no row = both on).
export const notify_channels = pgTable("notify_channels", {
	player_id: integer().notNull(),
	email: boolean().default(true).notNull(),
	inapp: boolean().default(true).notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "notify_channels_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.player_id], name: "notify_channels_pkey" }),
]);

// Which Apple ID belongs to which account (Sign in with Apple); the refresh token only sealed.
export const player_identities = pgTable("player_identities", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	provider: text().notNull(),
	subject: text().notNull(),
	client_id: text().notNull(),
	// The refresh token, encrypted by the application. Never plain text.
	refresh_token_sealed: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	last_used_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "player_identities_player_id_fkey" }).onDelete("restrict"),
	unique("player_identities_provider_subject_key").on(table.provider, table.subject),
	unique("player_identities_player_provider_key").on(table.player_id, table.provider),
	check("player_identities_provider_check", sql`provider = 'apple'::text`),
	check("player_identities_subject_check", sql`subject ~ '^[A-Za-z0-9._-]{1,255}$'::text`),
	check("player_identities_sealed_check", sql`refresh_token_sealed ~ '^v1\\.[a-z0-9-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$'::text`),
]);

export const player_settings = pgTable("player_settings", {
	key: text().primaryKey().notNull(),
	value: text().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

// How a person plays, per sport (build sheet item 1.1; migration 0045). Platform-wide: no tenant_id and no
// row-level security. Every answer may be empty. Private to the person.
export const player_sport_profiles = pgTable("player_sport_profiles", {
	player_id: integer().notNull(),
	sport: text().notNull(),
	level: text(),
	side: text(),
	style: text(),
	discipline: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	primaryKey({ columns: [table.player_id, table.sport], name: "player_sport_profiles_pkey"}),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "player_sport_profiles_player_id_fkey" }).onDelete("restrict"),
	check("player_sport_profiles_sport_check", sql`sport ~ '^[a-z][a-z-]{1,39}$'::text`),
	check("player_sport_profiles_level_check", sql`(level IS NULL) OR (level = ANY (ARRAY['beginner'::text, 'improver'::text, 'intermediate'::text, 'advanced'::text, 'competitive'::text]))`),
	check("player_sport_profiles_side_check", sql`(side IS NULL) OR (side = ANY (ARRAY['left'::text, 'right'::text, 'front'::text, 'back'::text, 'either'::text]))`),
	check("player_sport_profiles_style_check", sql`(style IS NULL) OR (style = ANY (ARRAY['attacking'::text, 'defensive'::text, 'all_round'::text, 'net_player'::text]))`),
	check("player_sport_profiles_discipline_check", sql`(discipline IS NULL) OR (discipline = ANY (ARRAY['singles'::text, 'doubles'::text, 'mixed'::text]))`),
]);

// Rating persistence (3-week build sheet item 2.1; migration 0051). Platform-wide: no tenant_id and no row-level
// security; written only by apps/web/lib/ratings. The ledger of verified games (one row per game, excluded, never
// deleted), the current rating per person, sport and discipline, and one row per person and frozen week played.
export const rating_matches = pgTable("rating_matches", {
	match_id: text().notNull(),
	source: text().notNull(),
	club_id: integer().notNull(),
	sport: text().notNull(),
	discipline: text().notNull(),
	played_on: date().notNull(),
	side_a: integer().array().notNull(),
	side_b: integer().array().notNull(),
	winner: text().notNull(),
	rated_period: integer().notNull(),
	verified_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	excluded_at: timestamp({ withTimezone: true, mode: 'string' }),
	excluded_reason: text(),
}, (table) => [
	primaryKey({ columns: [table.match_id], name: "rating_matches_pkey"}),
	index("rating_matches_club_id_idx").using("btree", table.club_id.asc().nullsLast()),
	index("rating_matches_sport_period_idx").using("btree", table.sport.asc().nullsLast(), table.discipline.asc().nullsLast(), table.rated_period.asc().nullsLast()),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "rating_matches_club_id_fkey" }).onDelete("restrict"),
	check("rating_matches_match_id_check", sql`(char_length(match_id) >= 3) AND (char_length(match_id) <= 100)`),
	check("rating_matches_source_check", sql`source = ANY (ARRAY['arena'::text, 'round-robin'::text, 'match-result'::text])`),
	check("rating_matches_sport_check", sql`sport ~ '^[a-z][a-z-]{1,39}$'::text`),
	check("rating_matches_discipline_check", sql`discipline = ANY (ARRAY['singles'::text, 'doubles'::text])`),
	check("rating_matches_winner_check", sql`winner = ANY (ARRAY['a'::text, 'b'::text, 'draw'::text])`),
	check("rating_matches_sides_check", sql`(cardinality(side_a) >= 1) AND (cardinality(side_a) <= 2) AND (cardinality(side_b) = cardinality(side_a))`),
	check("rating_matches_excluded_check", sql`((excluded_at IS NULL) = (excluded_reason IS NULL)) AND ((excluded_reason IS NULL) OR (char_length(excluded_reason) <= 40))`),
]);

export const ratings = pgTable("ratings", {
	player_id: integer().notNull(),
	sport: text().notNull(),
	discipline: text().notNull(),
	rating: doublePrecision().notNull(),
	rd: doublePrecision().notNull(),
	volatility: doublePrecision().notNull(),
	games: integer().default(0).notNull(),
	wins: integer().default(0).notNull(),
	losses: integer().default(0).notNull(),
	draws: integer().default(0).notNull(),
	last_played: date(),
	last_period: integer(),
	seed_rating: doublePrecision().notNull(),
	seed_rd: doublePrecision().notNull(),
	seed_volatility: doublePrecision().notNull(),
	seed_level: text(),
	seed_source: text().notNull(),
	pending: jsonb(),
	algo_version: smallint().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	primaryKey({ columns: [table.player_id, table.sport, table.discipline], name: "ratings_pkey"}),
	index("ratings_sport_discipline_idx").using("btree", table.sport.asc().nullsLast(), table.discipline.asc().nullsLast()),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "ratings_player_id_fkey" }).onDelete("restrict"),
	check("ratings_sport_check", sql`sport ~ '^[a-z][a-z-]{1,39}$'::text`),
	check("ratings_discipline_check", sql`discipline = ANY (ARRAY['singles'::text, 'doubles'::text])`),
	check("ratings_counts_check", sql`(games >= 0) AND (wins >= 0) AND (losses >= 0) AND (draws >= 0) AND (((wins + losses) + draws) = games)`),
	check("ratings_seed_source_check", sql`((seed_source = 'level'::text) AND (seed_level = ANY (ARRAY['beginner'::text, 'improver'::text, 'intermediate'::text, 'advanced'::text, 'competitive'::text]))) OR ((seed_source = 'default'::text) AND (seed_level IS NULL))`),
	check("ratings_pending_check", sql`(pending IS NULL) OR (jsonb_typeof(pending) = 'array'::text)`),
]);

export const rating_history = pgTable("rating_history", {
	player_id: integer().notNull(),
	sport: text().notNull(),
	discipline: text().notNull(),
	algo_version: smallint().notNull(),
	period: integer().notNull(),
	period_start: date().notNull(),
	idle_weeks: integer().notNull(),
	before_rating: doublePrecision().notNull(),
	before_rd: doublePrecision().notNull(),
	before_volatility: doublePrecision().notNull(),
	after_rating: doublePrecision().notNull(),
	after_rd: doublePrecision().notNull(),
	after_volatility: doublePrecision().notNull(),
	games: jsonb().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	primaryKey({ columns: [table.player_id, table.sport, table.discipline, table.algo_version, table.period], name: "rating_history_pkey"}),
	index("rating_history_sport_period_idx").using("btree", table.sport.asc().nullsLast(), table.discipline.asc().nullsLast(), table.algo_version.asc().nullsLast(), table.period.asc().nullsLast()),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "rating_history_player_id_fkey" }).onDelete("restrict"),
	check("rating_history_sport_check", sql`sport ~ '^[a-z][a-z-]{1,39}$'::text`),
	check("rating_history_discipline_check", sql`discipline = ANY (ARRAY['singles'::text, 'doubles'::text])`),
	check("rating_history_idle_weeks_check", sql`idle_weeks >= 0`),
	check("rating_history_games_check", sql`(jsonb_typeof(games) = 'array'::text) AND (jsonb_array_length(games) >= 1)`),
]);

// A person's opt-in to the wider skill-rating boards (City, Country, World; build sheet N1; 0068): a row means "on",
// deleting it means "off". The handle is their name on a wider board instead of an account id. Platform-wide: no
// tenant_id, no row-level security. Written once, never updated.
export const rating_global_profiles = pgTable("rating_global_profiles", {
	player_id: integer().notNull(),
	handle: text().notNull(),
	adult_confirmed_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "rating_global_profiles_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.player_id], name: "rating_global_profiles_pkey" }),
	unique("rating_global_profiles_handle_key").on(table.handle),
	check("rating_global_profiles_handle_check", sql`handle ~ '^[0-9A-Za-z]{12}$'`),
]);

export const pv_arena_challenges = pgTable("pv_arena_challenges", {
	id: serial().primaryKey().notNull(),
	posting_pair: integer(),
	p1: integer().notNull(),
	p2: integer().notNull(),
	accepting_pair: integer(),
	a1: integer(),
	a2: integer(),
	note: text(),
	status: text().default('open').notNull(),
	available_until: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	posted_by: integer().notNull(),
	posted_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	accepted_by: integer(),
	accepted_at: timestamp({ withTimezone: true, mode: 'string' }),
	called_off_by: integer(),
	checked_in_at: timestamp({ withTimezone: true, mode: 'string' }),
	played_on: date(),
	score_posting: integer(),
	score_accepting: integer(),
	retired_by: text(),
	entered_by: integer(),
	entered_at: timestamp({ withTimezone: true, mode: 'string' }),
	confirmed_by: integer(),
	auto_confirmed: boolean().default(false).notNull(),
	disputed_by: integer(),
	disputed_at: timestamp({ withTimezone: true, mode: 'string' }),
	dispute_note: text(),
	resolved_by_admin: boolean().default(false).notNull(),
	completed_at: timestamp({ withTimezone: true, mode: 'string' }),
	void_reason: text(),
	format: text().default('doubles').notNull(),
	invited_player: integer(),
}, (table) => [
	check("pv_arena_challenges_format_check", sql`format = ANY (ARRAY['doubles'::text, 'singles'::text])`),
	check("pv_arena_challenges_singles_shape_check", sql`((format = 'doubles'::text) AND (posting_pair IS NOT NULL)) OR ((format = 'singles'::text) AND (posting_pair IS NULL) AND (accepting_pair IS NULL) AND (invited_player IS NOT NULL) AND (p2 = p1) AND ((a1 IS NULL) OR (a2 = a1)))`),
	uniqueIndex("pv_arena_challenges_one_open").using("btree", table.posting_pair.asc().nullsLast()).where(sql`(status = 'open'::text)`),
	index("pv_arena_challenges_status").using("btree", table.status.asc().nullsLast()),
]);

export const pv_arena_code_attempts = pgTable("pv_arena_code_attempts", {
	player_id: integer().notNull(),
	at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const pv_arena_codes = pgTable("pv_arena_codes", {
	id: serial().primaryKey().notNull(),
	purpose: text().notNull(),
	code_hash: text().notNull(),
	owner_id: integer().notNull(),
	challenge_id: integer(),
	status: text().default('live').notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	consumed_by: integer(),
	consumed_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("pv_arena_codes_hash").using("btree", table.purpose.asc().nullsLast(), table.code_hash.asc().nullsLast()).where(sql`(status = 'live'::text)`),
]);

// The preview deployments' copy of arena_match_stats (0054): no tenant_id, like the other pv_ tables.
export const pv_arena_match_stats = pgTable("pv_arena_match_stats", {
	challenge_id: integer().primaryKey().notNull(),
	recorded_by: integer().notNull(),
	stats: jsonb().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	status: text().default('final').notNull(),
	live: jsonb(),
	live_at: timestamp({ withTimezone: true, mode: 'string' }),
});

export const players = pgTable("players", {
	id: serial().primaryKey().notNull(),
	email: text().notNull(),
	first_name: text().default('').notNull(),
	last_name: text().default('').notNull(),
	display_name: text(),
	phone: text(),
	phone_e164: text(),
	phone_verified_at: timestamp({ withTimezone: true, mode: 'string' }),
	lang: text().default('en').notNull(),
	stripe_customer_id: text(),
	leaderboard_visible: boolean().default(true).notNull(),
	minigame_name: text(),
	avatar_url: text(),
	created_via: text().default('signup').notNull(),
	claimed_at: timestamp({ withTimezone: true, mode: 'string' }),
	welcome_sent_at: timestamp({ withTimezone: true, mode: 'string' }),
	welcome_card_dismissed_at: timestamp({ withTimezone: true, mode: 'string' }),
	install_hint_shown_at: timestamp({ withTimezone: true, mode: 'string' }),
	installed_at: timestamp({ withTimezone: true, mode: 'string' }),
	leaderboard_optout_token: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	deleted_at: timestamp({ withTimezone: true, mode: 'string' }),
	// The phone number sealed for this person, and a keyed index of it
	// (apps/web/lib/pii/contact.ts; migration players_contact_sealed, which
	// also adds the trigger that clears these when phone_e164 changes or is
	// empty). The three are set and cleared together (the second check below).
	phone_sealed: text(),
	phone_index: text(),
	phone_index_kid: text(),
}, (table) => [
	uniqueIndex("players_minigame_name_idx").using("btree", sql`lower(minigame_name)`).where(sql`(minigame_name IS NOT NULL)`),
	uniqueIndex("players_phone_index_verified").using("btree", table.phone_index.asc().nullsLast()).where(sql`((phone_verified_at IS NOT NULL) AND (deleted_at IS NULL))`),
	uniqueIndex("players_phone_verified_idx").using("btree", table.phone_e164.asc().nullsLast()).where(sql`((phone_verified_at IS NOT NULL) AND (deleted_at IS NULL))`),
	unique("players_email_key").on(table.email),
	unique("players_leaderboard_optout_token_key").on(table.leaderboard_optout_token),
	check("players_phone_sealed_check", sql`phone_sealed ~ '^v1\\.[a-z0-9-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$'::text`),
	check("players_phone_sealed_together_check", sql`((phone_sealed IS NULL) = (phone_index IS NULL)) AND ((phone_index IS NULL) = (phone_index_kid IS NULL))`),
]);

export const platform_admins = pgTable("platform_admins", {
	player_id: integer().primaryKey().notNull(),
	granted_by: integer(),
	granted_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "platform_admins_player_id_fkey"
		}).onDelete("restrict"),
]);

// The build plan's §11.3 readiness gates a platform admin ticked, each with
// the link to its evidence (test plan §3.18; 0070). Platform-wide. Untick =
// delete the row. The gates themselves: apps/web/lib/onboarding/gate.ts.
export const platform_readiness_gates = pgTable("platform_readiness_gates", {
	gate: text().primaryKey().notNull(),
	evidence_url: text().notNull(),
	ticked_by: integer(),
	ticked_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.ticked_by], foreignColumns: [players.id], name: "platform_readiness_gates_ticked_by_fkey" }).onDelete("restrict"),
	check("platform_readiness_gates_gate_check", sql`gate ~ '^[a-z0-9_]{1,60}$'::text`),
	check("platform_readiness_gates_evidence_url_check", sql`(evidence_url ~ '^https://'::text) AND (char_length(evidence_url) <= 500)`),
]);

export const player_events = pgTable("player_events", {
	id: serial().primaryKey().notNull(),
	player_id: integer(),
	event: text().notNull(),
	detail: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "player_events_player_id_fkey"
		}).onDelete("restrict"),
]);

export const pv_arena_pairs = pgTable("pv_arena_pairs", {
	id: serial().primaryKey().notNull(),
	player_low: integer().notNull(),
	player_high: integer().notNull(),
	name: text(),
	formed_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	ended_at: timestamp({ withTimezone: true, mode: 'string' }),
	ended_reason: text(),
});

export const pv_arena_player_ranks = pgTable("pv_arena_player_ranks", {
	player_id: integer().primaryKey().notNull(),
	seen_index: integer().default(0).notNull(),
	peak_index: integer().default(0).notNull(),
	was_tarnished: boolean().default(false).notNull(),
	polished_at: timestamp({ withTimezone: true, mode: 'string' }),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const pv_wv_labels = pgTable("pv_wv_labels", {
	id: serial().primaryKey().notNull(),
	player_id: integer(),
	video_name: text().notNull(),
	duration: real(),
	hits: jsonb().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const pv_wv_models = pgTable("pv_wv_models", {
	id: serial().primaryKey().notNull(),
	kind: text().notNull(),
	weights: jsonb().notNull(),
	n: integer().notNull(),
	sessions: integer().default(0).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const pv_wv_passes = pgTable("pv_wv_passes", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	kind: text().notNull(),
	status: text().default('pending').notNull(),
	amount_cents: integer().notNull(),
	test: boolean().default(false).notNull(),
	stripe_session: text(),
	challenge_id: integer(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	paid_at: timestamp({ withTimezone: true, mode: 'string' }),
	used_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("pv_wv_passes_player").using("btree", table.player_id.asc().nullsLast(), table.status.asc().nullsLast()),
	unique("pv_wv_passes_stripe_session_key").on(table.stripe_session),
]);

export const pv_wv_updates = pgTable("pv_wv_updates", {
	id: serial().primaryKey().notNull(),
	kind: text().notNull(),
	weights: jsonb().notNull(),
	n: integer().notNull(),
	player_id: integer(),
	meta: jsonb(),
	merged: boolean().default(false).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const session_fill_ins = pgTable("session_fill_ins", {
	id: serial().primaryKey().notNull(),
	session_date: date().notNull(),
	membership_id: integer(),
	booking_id: integer(),
	first_name: text().notNull(),
	last_name: text().notNull(),
	email: text().notNull(),
	phone: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("session_fill_ins_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	index("session_fill_ins_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "session_fill_ins_user_id_fkey"
		}).onDelete("restrict"),
	uniqueIndex("session_fill_ins_booking_idx").using("btree", table.session_date.asc().nullsLast(), table.booking_id.asc().nullsLast()).where(sql`(booking_id IS NOT NULL)`),
	uniqueIndex("session_fill_ins_membership_idx").using("btree", table.session_date.asc().nullsLast(), table.membership_id.asc().nullsLast()).where(sql`(membership_id IS NOT NULL)`),
	check("session_fill_ins_one_target", sql`(membership_id IS NULL) <> (booking_id IS NULL)`),
]);

export const session_alert_state = pgTable("session_alert_state", {
	session_date: date().notNull(),
	state: text().default('ok').notNull(),
	headcount: integer().default(0).notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.session_date], name: "session_alert_state_pkey"}),
	foreignKey({
			columns: [table.tenant_id, table.session_date],
			foreignColumns: [sessions.tenant_id, sessions.date],
			name: "session_alert_state_session_date_fkey"
		}),
]);

export const sessions = pgTable("sessions", {
	date: date().notNull(),
	max_spots: integer().default(8).notNull(),
	booked_spots: integer().default(0).notNull(),
	google_event_id: text(),
	calendar_summary: text(),
	event_start_time: timestamp({ withTimezone: true, mode: 'string' }),
	synced_at: timestamp({ withTimezone: true, mode: 'string' }),
	event_end_time: timestamp({ withTimezone: true, mode: 'string' }),
	event_location: text(),
	courts: integer().default(2).notNull(),
	registration_locked: boolean().default(false).notNull(),
	mini_game: boolean().default(false).notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.date], name: "sessions_pkey"}),
]);

export const waitlist = pgTable("waitlist", {
	id: serial().primaryKey().notNull(),
	session_date: date(),
	name: text().notNull(),
	email: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	notified_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("waitlist_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	index("waitlist_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "waitlist_user_id_fkey"
		}).onDelete("restrict"),
]);

export const shop_products = pgTable("shop_products", {
	id: serial().primaryKey().notNull(),
	slug: text().notNull(),
	kind: text().default('merch').notNull(),
	name_en: text().notNull(),
	name_vi: text().default('').notNull(),
	desc_en: text().default('').notNull(),
	desc_vi: text().default('').notNull(),
	price_cents: integer().notNull(),
	images: jsonb().default([]).notNull(),
	has_fit: boolean().default(true).notNull(),
	has_sizes: boolean().default(true).notNull(),
	size_chart_men: text(),
	size_chart_women: text(),
	active: boolean().default(true).notNull(),
	sort: integer().default(0).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	unique("shop_products_slug_key").on(table.tenant_id, table.slug),
]);

export const webhook_endpoints = pgTable("webhook_endpoints", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	url: text().notNull(),
	secret: text().notNull(),
	events: text().array().notNull(),
	active: boolean().default(true).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	last_status: text(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "webhook_endpoints_player_id_fkey"
		}).onDelete("restrict"),
]);

export const shop_stock_log = pgTable("shop_stock_log", {
	id: serial().primaryKey().notNull(),
	variant_id: integer().notNull(),
	change: text().notNull(),
	stock_after: integer().notNull(),
	by_whom: text().default('admin').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const webhook_deliveries = pgTable("webhook_deliveries", {
	id: serial().primaryKey().notNull(),
	endpoint_id: integer().notNull(),
	event: text().notNull(),
	payload: jsonb().notNull(),
	status: text().default('pending').notNull(),
	attempts: integer().default(0).notNull(),
	last_error: text(),
	next_attempt_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	delivered_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("webhook_deliveries_due_idx").using("btree", table.status.asc().nullsLast(), table.next_attempt_at.asc().nullsLast()),
	foreignKey({
			columns: [table.endpoint_id],
			foreignColumns: [webhook_endpoints.id],
			name: "webhook_deliveries_endpoint_id_fkey"
		}).onDelete("cascade"),
	check("webhook_deliveries_status_check", sql`status = ANY (ARRAY['pending'::text, 'delivered'::text, 'failed'::text])`),
]);

// Lane H (audit H6): one counter per limited thing, shared by every server
// instance. key_hash is a SHA-256: no address or email is stored.
export const rate_limits = pgTable("rate_limits", {
	key_hash: text().primaryKey().notNull(),
	count: integer().notNull(),
	reset_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("rate_limits_reset_at_idx").using("btree", table.reset_at.asc().nullsLast()),
]);

export const sms_sends = pgTable("sms_sends", {
	id: serial().primaryKey().notNull(),
	purpose: text().notNull(),
	phone_hash: text().notNull(),
	ip_hash: text(),
	sent_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("sms_sends_sent_at_idx").using("btree", table.sent_at.asc().nullsLast()),
]);

// Lane H (audit H3): Stripe events handled to the end, so one delivered
// again is skipped.
export const stripe_events = pgTable("stripe_events", {
	event_id: text().primaryKey().notNull(),
	type: text().notNull(),
	processed_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("stripe_events_processed_at_idx").using("btree", table.processed_at.asc().nullsLast()),
]);

export const stripe_payouts = pgTable("stripe_payouts", {
	id: text().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amount_cents: bigint({ mode: "number" }).notNull(),
	created_date: date().notNull(),
	arrival_date: date().notNull(),
	status: text(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const shop_orders = pgTable("shop_orders", {
	id: serial().primaryKey().notNull(),
	player_id: integer(),
	email: text().notNull(),
	name: text().default('').notNull(),
	status: text().notNull(),
	payment_method: text().notNull(),
	total_cents: integer().notNull(),
	stripe_payment_intent_id: text(),
	cash_invoice_id: text(),
	hold_expires_at: timestamp({ withTimezone: true, mode: 'string' }),
	reminder_sent_at: timestamp({ withTimezone: true, mode: 'string' }),
	paid_at: timestamp({ withTimezone: true, mode: 'string' }),
	collected_at: timestamp({ withTimezone: true, mode: 'string' }),
	cancelled_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.player_id],
			foreignColumns: [players.id],
			name: "shop_orders_player_id_fkey"
		}).onDelete("restrict"),
	unique("shop_orders_stripe_payment_intent_id_key").on(table.stripe_payment_intent_id),
	check("shop_orders_payment_method_check", sql`payment_method = ANY (ARRAY['card'::text, 'cash'::text])`),
	check("shop_orders_status_check", sql`status = ANY (ARRAY['pending_payment'::text, 'reserved_cash'::text, 'paid'::text, 'collected'::text, 'cancelled'::text, 'expired'::text, 'refunded'::text])`),
]);

export const shop_variants = pgTable("shop_variants", {
	id: serial().primaryKey().notNull(),
	product_id: integer().notNull(),
	fit: text().notNull(),
	size: text().notNull(),
	stock: integer().default(0).notNull(),
	reserved: integer().default(0).notNull(),
	sold: integer().default(0).notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.product_id],
			foreignColumns: [shop_products.id],
			name: "shop_variants_product_id_fkey"
		}).onDelete("cascade"),
	unique("shop_variants_product_id_fit_size_key").on(table.product_id, table.fit, table.size),
	check("shop_variants_reserved_check", sql`reserved >= 0`),
	check("shop_variants_stock_check", sql`stock >= 0`),
]);

export const wv_labels = pgTable("wv_labels", {
	id: serial().primaryKey().notNull(),
	player_id: integer(),
	video_name: text().notNull(),
	duration: real(),
	hits: jsonb().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const wv_models = pgTable("wv_models", {
	id: serial().primaryKey().notNull(),
	kind: text().notNull(),
	weights: jsonb().notNull(),
	n: integer().notNull(),
	sessions: integer().default(0).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const wv_passes = pgTable("wv_passes", {
	id: serial().primaryKey().notNull(),
	player_id: integer().notNull(),
	kind: text().notNull(),
	status: text().default('pending').notNull(),
	amount_cents: integer().notNull(),
	test: boolean().default(false).notNull(),
	stripe_session: text(),
	challenge_id: integer(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	paid_at: timestamp({ withTimezone: true, mode: 'string' }),
	used_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("wv_passes_player").using("btree", table.player_id.asc().nullsLast(), table.status.asc().nullsLast()),
	unique("wv_passes_stripe_session_key").on(table.stripe_session),
]);

export const wv_updates = pgTable("wv_updates", {
	id: serial().primaryKey().notNull(),
	kind: text().notNull(),
	weights: jsonb().notNull(),
	n: integer().notNull(),
	player_id: integer(),
	meta: jsonb(),
	merged: boolean().default(false).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
});

export const shop_order_items = pgTable("shop_order_items", {
	id: serial().primaryKey().notNull(),
	order_id: integer().notNull(),
	product_id: integer().notNull(),
	variant_id: integer().notNull(),
	qty: integer().notNull(),
	unit_price_cents: integer().notNull(),
	label: text().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.order_id],
			foreignColumns: [shop_orders.id],
			name: "shop_order_items_order_id_fkey"
		}).onDelete("cascade"),
]);

export const arena_pair_members = pgTable("arena_pair_members", {
	pair_id: integer().notNull(),
	player_id: integer().notNull(),
	active: boolean().default(true).notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// One per club.
	uniqueIndex("arena_pair_members_one_active").using("btree", table.tenant_id.asc().nullsLast(), table.player_id.asc().nullsLast()).where(sql`active`),
	primaryKey({ columns: [table.pair_id, table.player_id], name: "arena_pair_members_pkey"}),
]);

export const membership_reminders_sent = pgTable("membership_reminders_sent", {
	membership_id: integer().notNull(),
	session_date: date().notNull(),
	sent_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	primaryKey({ columns: [table.membership_id, table.session_date], name: "membership_reminders_sent_pkey"}),
]);

export const player_absences = pgTable("player_absences", {
	session_date: date().notNull(),
	email: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("player_absences_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.session_date, table.email], name: "player_absences_pkey"}),
	index("player_absences_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "player_absences_user_id_fkey"
		}).onDelete("restrict"),
]);

export const pv_arena_pair_members = pgTable("pv_arena_pair_members", {
	pair_id: integer().notNull(),
	player_id: integer().notNull(),
	active: boolean().default(true).notNull(),
}, (table) => [
	uniqueIndex("pv_arena_pair_members_one_active").using("btree", table.player_id.asc().nullsLast()).where(sql`active`),
	primaryKey({ columns: [table.pair_id, table.player_id], name: "pv_arena_pair_members_pkey"}),
]);

export const schema_runs = pgTable("schema_runs", {
	name: text().notNull(),
	deploy: text().notNull(),
	ran_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	primaryKey({ columns: [table.name, table.deploy], name: "schema_runs_pkey"}),
]);

export const bank_matches = pgTable("bank_matches", {
	bank_txn_id: integer().notNull(),
	entry_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.bank_txn_id],
			foreignColumns: [bank_transactions.id],
			name: "bank_matches_bank_txn_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.entry_id],
			foreignColumns: [finance_entries.id],
			name: "bank_matches_entry_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.bank_txn_id, table.entry_id], name: "bank_matches_pkey"}),
	unique("bank_matches_entry_id_key").on(table.entry_id),
]);

export const arena_after_game = pgTable("arena_after_game", {
	challenge_id: integer().notNull(),
	player_id: integer().notNull(),
	keep_pair: boolean(),
	again: boolean(),
	answered_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	primaryKey({ columns: [table.challenge_id, table.player_id], name: "arena_after_game_pkey"}),
]);

export const mini_game_scores = pgTable("mini_game_scores", {
	draw_id: integer().notNull(),
	match_id: text().notNull(),
	score_a: integer().notNull(),
	score_b: integer().notNull(),
	locked_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	foreignKey({
			columns: [table.draw_id],
			foreignColumns: [mini_game_draws.id],
			name: "mini_game_scores_draw_id_fkey"
		}),
	primaryKey({ columns: [table.draw_id, table.match_id], name: "mini_game_scores_pkey"}),
]);

export const pv_arena_after_game = pgTable("pv_arena_after_game", {
	challenge_id: integer().notNull(),
	player_id: integer().notNull(),
	keep_pair: boolean(),
	again: boolean(),
	answered_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	primaryKey({ columns: [table.challenge_id, table.player_id], name: "pv_arena_after_game_pkey"}),
]);

export const attendance = pgTable("attendance", {
	session_date: date().notNull(),
	email: text().notNull(),
	source: text().notNull(),
	verified: boolean().default(true).notNull(),
	removed: boolean().default(false).notNull(),
	recorded_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
	// Phase 3 step 3: the account this row belongs to, when there is one. The
	// email stays as the contact field; people without an account have no link.
	user_id: integer(),
}, (table) => [
	// Lane O (0036): the players_link_rows trigger's lookup, lower(trim(email)).
	index("attendance_email_lower_idx").using("btree", sql`lower(TRIM(BOTH FROM email))`),
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.session_date, table.email], name: "attendance_pkey"}),
	index("attendance_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "attendance_user_id_fkey"
		}).onDelete("restrict"),
	index("attendance_email_idx").using("btree", table.email.asc().nullsLast(), table.session_date.asc().nullsLast()),
]);

export const rr_results = pgTable("rr_results", {
	draw_id: integer().notNull(),
	mg_name: text().notNull(),
	session_date: date().notNull(),
	team_id: integer().notNull(),
	wins: integer().notNull(),
	losses: integer().notNull(),
	points_for: integer().notNull(),
	points_against: integer().notNull(),
	rr_points: integer().notNull(),
	finish_place: integer().notNull(),
	teams_count: integer().notNull(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	index("rr_results_name_idx").using("btree", sql`lower(mg_name)`, sql`session_date`),
	primaryKey({ columns: [table.draw_id, table.mg_name], name: "rr_results_pkey"}),
]);

// Business config (Phase 2 PR 6): moved out of Sanity, edited in Admin →
// Settings. Locale fields are { en, vi } objects, as they were in Sanity.
export const pricing_plans = pgTable("pricing_plans", {
	plan_id: text().notNull(),
	name: jsonb().default({}).notNull(),
	description: jsonb().default({}).notNull(),
	price_nzd: numeric({ precision: 10, scale: 2 }),
	period_label: jsonb().default({}).notNull(),
	featured: boolean().default(false).notNull(),
	features: jsonb().default([]).notNull(),
	stripe_price_id: text(),
	sort: integer().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_by: integer(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.plan_id], name: "pricing_plans_pkey"}),
	// A well-formed id, any club's (0021; it used to be Three Wolves' five).
	check("pricing_plans_plan_id_check", sql`plan_id ~ '^[a-z][A-Za-z0-9-]*$'::text`),
]);

export const club_settings = pgTable("club_settings", {
	key: text().notNull(),
	value: jsonb(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_by: integer(),
	// Phase 3 step 2: the club that owns the row. Nullable with a default until step 10.
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull().references(() => tenants.id, { onDelete: "restrict" }),
}, (table) => [
	// The key is per club.
	primaryKey({ columns: [table.tenant_id, table.key], name: "club_settings_pkey"}),
]);

// ---------------------------------------------------------------------------
// Phase 3: multi-tenant core (build plan §6.1). Additive: nothing above
// changes in this step.
// ---------------------------------------------------------------------------

// A club. Three Wolves is club #1 (migration 0003). Every club lives in
// exactly one region (§6.9); money is minor units in `currency`.
export const tenants = pgTable("tenants", {
	id: serial().primaryKey().notNull(),
	slug: text().notNull(),
	name: text().notNull(),
	status: text().default('active').notNull(),
	country: text().notNull(),
	region: text().notNull(),
	timezone: text().notNull(),
	currency: text().notNull(),
	languages: text().array().default(["en"]).notNull(),
	sports: text().array().default([]).notNull(),
	payment_mode: text().default('free').notNull(),
	incorporated: text().default('unsure').notNull(),
	stripe_status: text().default('none').notNull(),
	bank_details: jsonb(),
	theme: jsonb().default({}).notNull(),
	terms: jsonb().default({}).notNull(),
	custom_domain: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Who can join (build sheet item 1.2; migration 0044): public (anyone, today's
	// behaviour), request (an owner or admin approves) or private (invite link only).
	privacy: text().default('public').notNull(),
	// The code in the club's invite link (/c/<club>?invite=<code>); NULL until one is made.
	invite_code: text(),
}, (table) => [
	unique("tenants_slug_key").on(table.slug),
	unique("tenants_custom_domain_key").on(table.custom_domain),
	unique("tenants_invite_code_key").on(table.invite_code),
	check("tenants_slug_check", sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text`),
	check("tenants_status_check", sql`status = ANY (ARRAY['setup'::text, 'active'::text, 'suspended'::text, 'closed'::text])`),
	check("tenants_country_check", sql`country ~ '^[A-Z]{2}$'::text`),
	check("tenants_region_check", sql`region ~ '^[a-z][a-z0-9-]*$'::text`),
	check("tenants_currency_check", sql`currency ~ '^[A-Z]{3}$'::text`),
	check("tenants_payment_mode_check", sql`payment_mode = ANY (ARRAY['free'::text, 'offline'::text, 'online'::text])`),
	check("tenants_incorporated_check", sql`incorporated = ANY (ARRAY['yes'::text, 'no'::text, 'unsure'::text])`),
	check("tenants_stripe_status_check", sql`stripe_status = ANY (ARRAY['none'::text, 'connecting'::text, 'connected'::text])`),
	check("tenants_custom_domain_check", sql`custom_domain = lower(custom_domain)`),
	check("tenants_privacy_check", sql`privacy = ANY (ARRAY['public'::text, 'request'::text, 'private'::text])`),
	check("tenants_invite_code_check", sql`(invite_code IS NULL) OR (invite_code ~ '^[A-Za-z0-9_-]{22}$'::text)`),
]);

// Which modules a club has on (§6.2.3), with each module's settings. Core
// modules have a row too, for their settings; they can't be switched off.
// `locked` is a platform admin's lock: the club's owners can't change it and
// see `lock_reason`.
export const tenant_modules = pgTable("tenant_modules", {
	tenant_id: integer().notNull(),
	module_id: text().notNull(),
	enabled: boolean().default(true).notNull(),
	settings: jsonb().default({}).notNull(),
	enabled_at: timestamp({ withTimezone: true, mode: 'string' }),
	locked: text(),
	lock_reason: text(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_by: integer(),
}, (table) => [
	foreignKey({
			columns: [table.tenant_id],
			foreignColumns: [tenants.id],
			name: "tenant_modules_tenant_id_fkey"
		}).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.module_id], name: "tenant_modules_pkey"}),
	check("tenant_modules_locked_check", sql`locked = ANY (ARRAY['on'::text, 'off'::text])`),
]);

// A person's place in a club: one row per club and account. The account
// (players, the global identity) is never deleted, only soft-deleted, so the
// link is ON DELETE RESTRICT. `status` is the club's own decision: a disabled
// member loses that club's spaces and keeps the account and data.
// Until reads switch (Phase 3 step 11), club_roles stays the source for
// owner/admin/coach and this table mirrors it.
export const club_members = pgTable("club_members", {
	tenant_id: integer().notNull(),
	user_id: integer().notNull(),
	role: text().default('member').notNull(),
	status: text().default('active').notNull(),
	joined_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	leaderboard_visible: boolean().default(true).notNull(),
	global_profile_visible: boolean().default(false).notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("club_members_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	foreignKey({
			columns: [table.tenant_id],
			foreignColumns: [tenants.id],
			name: "club_members_tenant_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.user_id],
			foreignColumns: [players.id],
			name: "club_members_user_id_fkey"
		}).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.user_id], name: "club_members_pkey"}),
	check("club_members_role_check", sql`role = ANY (ARRAY['owner'::text, 'admin'::text, 'coach'::text, 'member'::text, 'guest'::text])`),
	check("club_members_status_check", sql`status = ANY (ARRAY['active'::text, 'disabled'::text])`),
]);

// A person asking to join a request-to-join club (build sheet item 1.2;
// migration 0044): pending, then approved or declined by an owner or admin.
// At most one open request per person per club. Withdrawing deletes it.
export const club_join_requests = pgTable("club_join_requests", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	player_id: integer().notNull(),
	status: text().default('pending').notNull(),
	// The note to the club's admins; NULL when none was written.
	message: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The owner or admin who decided, and when. NULL while pending.
	decided_by: integer(),
	decided_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("club_join_requests_one_open").using("btree", table.tenant_id.asc().nullsLast(), table.player_id.asc().nullsLast()).where(sql`(status = 'pending'::text)`),
	index("club_join_requests_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	index("club_join_requests_decided_by_idx").using("btree", table.decided_by.asc().nullsLast()),
	index("club_join_requests_tenant_status_idx").using("btree", table.tenant_id.asc().nullsLast(), table.status.asc().nullsLast(), table.created_at.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "club_join_requests_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "club_join_requests_player_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.decided_by], foreignColumns: [players.id], name: "club_join_requests_decided_by_fkey" }).onDelete("restrict"),
	check("club_join_requests_status_check", sql`status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text])`),
	check("club_join_requests_message_check", sql`(message IS NULL) OR ((char_length(message) >= 1) AND (char_length(message) <= 300))`),
	check("club_join_requests_decided_check", sql`((status = 'pending'::text) = (decided_at IS NULL)) AND ((decided_at IS NULL) = (decided_by IS NULL))`),
]);

// Paying for a membership in cash (0052): a member's request to join, or to
// renew a one-time membership, paid in cash to the club. Pending until an
// owner or admin confirms the cash was received (then membership_id is the
// membership made) or rejects it. Withdrawing deletes it.
export const membership_cash_requests = pgTable("membership_cash_requests", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	player_id: integer().notNull(),
	// join, or renew (continues renewal_of; another plan is a plan change).
	kind: text().notNull(),
	plan: text().notNull(),
	day: text().notNull(),
	// The price when asked, in the club's minor units: what the admin collects.
	amount_cents: integer().notNull(),
	renewal_of: integer(),
	status: text().default('pending').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	decided_by: integer(),
	decided_at: timestamp({ withTimezone: true, mode: 'string' }),
	membership_id: integer(),
}, (table) => [
	uniqueIndex("membership_cash_requests_one_open").using("btree", table.tenant_id.asc().nullsLast(), table.player_id.asc().nullsLast()).where(sql`(status = 'pending'::text)`),
	index("membership_cash_requests_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	index("membership_cash_requests_decided_by_idx").using("btree", table.decided_by.asc().nullsLast()),
	index("membership_cash_requests_renewal_of_idx").using("btree", table.renewal_of.asc().nullsLast()),
	index("membership_cash_requests_membership_id_idx").using("btree", table.membership_id.asc().nullsLast()),
	index("membership_cash_requests_tenant_status_idx").using("btree", table.tenant_id.asc().nullsLast(), table.status.asc().nullsLast(), table.created_at.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "membership_cash_requests_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "membership_cash_requests_player_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.decided_by], foreignColumns: [players.id], name: "membership_cash_requests_decided_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.renewal_of], foreignColumns: [memberships.id], name: "membership_cash_requests_renewal_of_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.membership_id], foreignColumns: [memberships.id], name: "membership_cash_requests_membership_id_fkey" }).onDelete("restrict"),
	check("membership_cash_requests_kind_check", sql`(kind = ANY (ARRAY['join'::text, 'renew'::text])) AND ((kind = 'renew'::text) = (renewal_of IS NOT NULL))`),
	check("membership_cash_requests_plan_check", sql`plan = ANY (ARRAY['monthly'::text, 'quarterly'::text])`),
	check("membership_cash_requests_day_check", sql`day = ANY (ARRAY['friday'::text, 'wednesday'::text])`),
	check("membership_cash_requests_amount_check", sql`amount_cents >= 0`),
	check("membership_cash_requests_status_check", sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'rejected'::text])`),
	check("membership_cash_requests_decided_check", sql`((status = 'pending'::text) = (decided_at IS NULL)) AND ((decided_at IS NULL) = (decided_by IS NULL)) AND ((membership_id IS NULL) OR (status = 'confirmed'::text))`),
]);

// Junior accounts (§6.8): a child's profile has no login, email or phone. A
// guardian (a normal account) manages it. Created empty in Phase 3 so
// nothing is reshaped later; the features are Phase 3b.
export const junior_profiles = pgTable("junior_profiles", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	// Who created the profile. NOT who may act for the child: that is guardianships.
	guardian_user_id: integer(),
	name: text().notNull(),
	birth_year: smallint(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	deleted_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("junior_profiles_guardian_user_id_idx").using("btree", table.guardian_user_id.asc().nullsLast()),
	// A junior's rows must be in the junior's own club: the target of their foreign keys.
	unique("junior_profiles_tenant_id_id_key").on(table.tenant_id, table.id),
	foreignKey({
			columns: [table.tenant_id],
			foreignColumns: [tenants.id],
			name: "junior_profiles_tenant_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.guardian_user_id],
			foreignColumns: [players.id],
			name: "junior_profiles_guardian_user_id_fkey"
		}).onDelete("restrict"),
]);

// Phase 3b: a junior's bookings and attendance. Tables of their own, because
// the adults' tables are keyed by an account's email and everything that
// reads them assumes someone who can be emailed (build plan §6.8).
export const junior_bookings = pgTable("junior_bookings", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	junior_profile_id: integer().notNull(),
	session_date: date().notNull(),
	// The guardian who booked, and who pays. Never the child.
	booked_by_user_id: integer().notNull(),
	payment_intent_id: text(),
	// In the currency's smallest unit, with the currency beside it.
	amount_minor: integer(),
	currency: text(),
	status: text().default('pending').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelled_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("junior_bookings_one_live").using("btree", table.tenant_id.asc().nullsLast(), table.junior_profile_id.asc().nullsLast(), table.session_date.asc().nullsLast()).where(sql`(status = ANY (ARRAY['pending'::text, 'confirmed'::text]))`),
	index("junior_bookings_junior_profile_id_idx").using("btree", table.junior_profile_id.asc().nullsLast()),
	index("junior_bookings_session_idx").using("btree", table.tenant_id.asc().nullsLast(), table.session_date.asc().nullsLast()),
	index("junior_bookings_booked_by_user_id_idx").using("btree", table.booked_by_user_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "junior_bookings_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.junior_profile_id], foreignColumns: [junior_profiles.id], name: "junior_bookings_junior_profile_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.junior_profile_id], foreignColumns: [junior_profiles.tenant_id, junior_profiles.id], name: "junior_bookings_junior_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.session_date], foreignColumns: [sessions.tenant_id, sessions.date], name: "junior_bookings_session_date_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.booked_by_user_id], foreignColumns: [players.id], name: "junior_bookings_booked_by_user_id_fkey" }).onDelete("restrict"),
	// Whoever booked is (or was) a guardian of this child, in this club.
	foreignKey({ columns: [table.tenant_id, table.booked_by_user_id, table.junior_profile_id], foreignColumns: [guardianships.tenant_id, guardianships.guardian_user_id, guardianships.junior_profile_id], name: "junior_bookings_booked_by_guardian_fkey" }).onDelete("restrict"),
	unique("junior_bookings_payment_intent_id_key").on(table.payment_intent_id),
	check("junior_bookings_status_check", sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'cancelled'::text, 'refunded'::text])`),
	check("junior_bookings_amount_check", sql`((amount_minor IS NULL) AND (currency IS NULL)) OR ((amount_minor >= 0) AND (currency ~ '^[A-Z]{3}$'::text))`),
]);

export const junior_attendance = pgTable("junior_attendance", {
	tenant_id: integer().notNull(),
	session_date: date().notNull(),
	junior_profile_id: integer().notNull(),
	source: text().notNull(),
	removed: boolean().default(false).notNull(),
	recorded_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The coach or admin who marked it.
	recorded_by_user_id: integer(),
}, (table) => [
	index("junior_attendance_junior_profile_id_idx").using("btree", table.junior_profile_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "junior_attendance_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.junior_profile_id], foreignColumns: [junior_profiles.id], name: "junior_attendance_junior_profile_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.junior_profile_id], foreignColumns: [junior_profiles.tenant_id, junior_profiles.id], name: "junior_attendance_junior_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.recorded_by_user_id], foreignColumns: [players.id], name: "junior_attendance_recorded_by_user_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.session_date], foreignColumns: [sessions.tenant_id, sessions.date], name: "junior_attendance_session_date_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.session_date, table.junior_profile_id], name: "junior_attendance_pkey"}),
	check("junior_attendance_source_check", sql`source = ANY (ARRAY['roster'::text, 'coach'::text, 'admin'::text])`),
]);

// Phase 3b step 4: a club's forms and waivers. The text is never edited: new
// wording is a new version (a new row), so a signature points at exact words.
export const club_forms = pgTable("club_forms", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	// The form's stable name within the club, e.g. "junior-waiver".
	slug: text().notNull(),
	version: integer().notNull(),
	kind: text().notNull(),
	title: text().notNull(),
	body: text().notNull(),
	published_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	published_by_user_id: integer().notNull(),
	// Set when the club stops asking for this form. Its signatures are kept.
	retired_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("club_forms_published_by_user_id_idx").using("btree", table.published_by_user_id.asc().nullsLast()),
	unique("club_forms_tenant_id_id_key").on(table.tenant_id, table.id),
	unique("club_forms_one_per_version").on(table.tenant_id, table.slug, table.version),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "club_forms_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.published_by_user_id], foreignColumns: [players.id], name: "club_forms_published_by_user_id_fkey" }).onDelete("restrict"),
	check("club_forms_kind_check", sql`kind = ANY (ARRAY['waiver'::text, 'consent'::text])`),
	check("club_forms_version_check", sql`version >= 1`),
	check("club_forms_slug_check", sql`slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text`),
]);

// Who signed which version of a form, for which child. Never updated.
export const form_signatures = pgTable("form_signatures", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	form_id: integer().notNull(),
	// The child the form was signed for.
	junior_profile_id: integer().notNull(),
	// The guardian who signed, and the name they typed as their signature.
	signed_by_user_id: integer().notNull(),
	signed_name: text().notNull(),
	signed_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("form_signatures_junior_profile_id_idx").using("btree", table.junior_profile_id.asc().nullsLast()),
	index("form_signatures_signed_by_user_id_idx").using("btree", table.signed_by_user_id.asc().nullsLast()),
	index("form_signatures_form_idx").using("btree", table.tenant_id.asc().nullsLast(), table.form_id.asc().nullsLast()),
	unique("form_signatures_once").on(table.tenant_id, table.form_id, table.junior_profile_id, table.signed_by_user_id),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "form_signatures_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.form_id], foreignColumns: [club_forms.tenant_id, club_forms.id], name: "form_signatures_form_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.junior_profile_id], foreignColumns: [junior_profiles.id], name: "form_signatures_junior_profile_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.junior_profile_id], foreignColumns: [junior_profiles.tenant_id, junior_profiles.id], name: "form_signatures_junior_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.signed_by_user_id], foreignColumns: [players.id], name: "form_signatures_signed_by_user_id_fkey" }).onDelete("restrict"),
]);

// Phase 3b step 7: a guardian's request to delete a child's information,
// waiting for the club. Once confirmed it no longer points at a child.
export const junior_deletion_requests = pgTable("junior_deletion_requests", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	// The child, while they exist. NULL once a request for them is confirmed: the child is gone.
	junior_profile_id: integer(),
	// The guardian who asked.
	requested_by_user_id: integer().notNull(),
	requested_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	status: text().default('pending').notNull(),
	// The owner or admin who confirmed, or the guardian who cancelled.
	decided_by_user_id: integer(),
	decided_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("junior_deletion_requests_one_pending").using("btree", table.tenant_id.asc().nullsLast(), table.junior_profile_id.asc().nullsLast()).where(sql`(status = 'pending'::text)`),
	index("junior_deletion_requests_junior_profile_id_idx").using("btree", table.tenant_id.asc().nullsLast(), table.junior_profile_id.asc().nullsLast()),
	index("junior_deletion_requests_requested_by_user_id_idx").using("btree", table.requested_by_user_id.asc().nullsLast()),
	index("junior_deletion_requests_decided_by_user_id_idx").using("btree", table.decided_by_user_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "junior_deletion_requests_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.junior_profile_id], foreignColumns: [junior_profiles.tenant_id, junior_profiles.id], name: "junior_deletion_requests_junior_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.requested_by_user_id], foreignColumns: [players.id], name: "junior_deletion_requests_requested_by_user_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.decided_by_user_id], foreignColumns: [players.id], name: "junior_deletion_requests_decided_by_user_id_fkey" }).onDelete("restrict"),
	check("junior_deletion_requests_status_check", sql`status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'cancelled'::text])`),
	check("junior_deletion_requests_child_check", sql`((status <> 'pending'::text) OR (junior_profile_id IS NOT NULL)) AND ((status <> 'confirmed'::text) OR (junior_profile_id IS NULL))`),
]);

// What the payment code needs after a child is deleted: that this payment was
// settled for this club, and for how much. No child, no guardian, no play day.
export const junior_payment_records = pgTable("junior_payment_records", {
	tenant_id: integer().notNull(),
	payment_intent_id: text().notNull(),
	amount_minor: integer().notNull(),
	currency: text().notNull(),
	recorded_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "junior_payment_records_tenant_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.payment_intent_id], name: "junior_payment_records_pkey"}),
]);

// Phase 3b step 6: the safety check a club records for a coach or volunteer.
// That a check exists and when it expires: never its document or result.
export const junior_safety_checks = pgTable("junior_safety_checks", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	// The coach or volunteer the check is about.
	user_id: integer().notNull(),
	kind: text().notNull(),
	// The club's own reference for where the record is kept. Optional.
	reference: text(),
	checked_on: date().notNull(),
	expires_on: date().notNull(),
	recorded_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The owner who recorded it.
	recorded_by_user_id: integer().notNull(),
	// Set when the club withdraws the record before it expires.
	revoked_at: timestamp({ withTimezone: true, mode: 'string' }),
	revoked_by_user_id: integer(),
}, (table) => [
	index("junior_safety_checks_user_idx").using("btree", table.tenant_id.asc().nullsLast(), table.user_id.asc().nullsLast()),
	index("junior_safety_checks_user_id_idx").using("btree", table.user_id.asc().nullsLast()),
	index("junior_safety_checks_recorded_by_user_id_idx").using("btree", table.recorded_by_user_id.asc().nullsLast()),
	index("junior_safety_checks_revoked_by_user_id_idx").using("btree", table.revoked_by_user_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "junior_safety_checks_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.user_id], foreignColumns: [players.id], name: "junior_safety_checks_user_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.recorded_by_user_id], foreignColumns: [players.id], name: "junior_safety_checks_recorded_by_user_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.revoked_by_user_id], foreignColumns: [players.id], name: "junior_safety_checks_revoked_by_user_id_fkey" }).onDelete("restrict"),
	check("junior_safety_checks_kind_check", sql`kind = ANY (ARRAY['police-vet'::text, 'working-with-children'::text, 'other'::text])`),
	check("junior_safety_checks_dates_check", sql`expires_on > checked_on`),
]);

// Phase 3b step 4: who to call for a child. Club-owned; written by a guardian.
export const junior_emergency_contacts = pgTable("junior_emergency_contacts", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	junior_profile_id: integer().notNull(),
	// 1 is who to call first.
	position: smallint().default(1).notNull(),
	name: text().notNull(),
	phone: text().notNull(),
	relationship: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The guardian who wrote it.
	updated_by_user_id: integer().notNull(),
}, (table) => [
	index("junior_emergency_contacts_junior_profile_id_idx").using("btree", table.junior_profile_id.asc().nullsLast()),
	index("junior_emergency_contacts_updated_by_user_id_idx").using("btree", table.updated_by_user_id.asc().nullsLast()),
	unique("junior_emergency_contacts_one_per_position").on(table.tenant_id, table.junior_profile_id, table.position),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "junior_emergency_contacts_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.junior_profile_id], foreignColumns: [junior_profiles.id], name: "junior_emergency_contacts_junior_profile_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.junior_profile_id], foreignColumns: [junior_profiles.tenant_id, junior_profiles.id], name: "junior_emergency_contacts_junior_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.updated_by_user_id], foreignColumns: [players.id], name: "junior_emergency_contacts_updated_by_user_id_fkey" }).onDelete("restrict"),
	check("junior_emergency_contacts_position_check", sql`("position" >= 1) AND ("position" <= 3)`),
]);

// A child's medical note, as sealed text only: encrypted by the application
// (bound to the club and the child) before it reaches the database.
export const junior_medical_notes = pgTable("junior_medical_notes", {
	tenant_id: integer().notNull(),
	junior_profile_id: integer().notNull(),
	// Encrypted by the application. Never plain text.
	sealed: text().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The guardian who wrote it.
	updated_by_user_id: integer().notNull(),
}, (table) => [
	index("junior_medical_notes_junior_profile_id_idx").using("btree", table.junior_profile_id.asc().nullsLast()),
	index("junior_medical_notes_updated_by_user_id_idx").using("btree", table.updated_by_user_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "junior_medical_notes_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.junior_profile_id], foreignColumns: [junior_profiles.id], name: "junior_medical_notes_junior_profile_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.junior_profile_id], foreignColumns: [junior_profiles.tenant_id, junior_profiles.id], name: "junior_medical_notes_junior_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.updated_by_user_id], foreignColumns: [players.id], name: "junior_medical_notes_updated_by_user_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.junior_profile_id], name: "junior_medical_notes_pkey"}),
	check("junior_medical_notes_sealed_check", sql`sealed ~ '^v1\\.[a-z0-9-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$'::text`),
]);

// One child can have two guardians, one guardian several children. The one
// source of truth for who may act for a child. Club-owned: the child's club.
export const guardianships = pgTable("guardianships", {
	guardian_user_id: integer().notNull(),
	junior_profile_id: integer().notNull(),
	consent_at: timestamp({ withTimezone: true, mode: 'string' }),
	consent_scope: jsonb().default({}).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	tenant_id: integer().notNull(),
	// A guardian who stepped away: the row stays for its history, and gives no access.
	ended_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "guardianships_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.junior_profile_id], foreignColumns: [junior_profiles.tenant_id, junior_profiles.id], name: "guardianships_junior_in_club_fkey" }).onDelete("restrict"),
	unique("guardianships_tenant_guardian_junior_key").on(table.tenant_id, table.guardian_user_id, table.junior_profile_id),
	index("guardianships_junior_profile_id_idx").using("btree", table.junior_profile_id.asc().nullsLast()),
	foreignKey({
			columns: [table.guardian_user_id],
			foreignColumns: [players.id],
			name: "guardianships_guardian_user_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.junior_profile_id],
			foreignColumns: [junior_profiles.id],
			name: "guardianships_junior_profile_id_fkey"
		}).onDelete("restrict"),
	primaryKey({ columns: [table.guardian_user_id, table.junior_profile_id], name: "guardianships_pkey"}),
]);

// Phase 3 step 9: plans, what each club is on, and usage per club (build
// plan §6.5, §11.2). Platform-wide: what a plan includes, for which country
// and sport, and what it costs (minor units + currency).
export const plans = pgTable("plans", {
	id: text().primaryKey().notNull(),
	name: text().notNull(),
	country: text(),
	sport: text(),
	tiers: text().array().default(sql`ARRAY['free']::text[]`).notNull(),
	price_minor: integer().default(0).notNull(),
	currency: text().notNull(),
	billing_interval: text(),
	limits: jsonb().default({}).notNull(),
	active: boolean().default(true).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	check("plans_id_check", sql`id ~ '^[a-z][a-z0-9-]*$'::text`),
	check("plans_country_check", sql`country ~ '^[A-Z]{2}$'::text`),
	check("plans_currency_check", sql`currency ~ '^[A-Z]{3}$'::text`),
	check("plans_price_minor_check", sql`price_minor >= 0`),
	check("plans_billing_interval_check", sql`billing_interval = ANY (ARRAY['month'::text, 'year'::text])`),
]);

// A new club being set up from the platform console (lane O, migration
// 0036): the wizard's answers, saved as you go, and the club once created.
// Platform-wide: it exists before the club does, so it has club_id, not tenant_id.
export const club_onboardings = pgTable("club_onboardings", {
	id: serial().primaryKey().notNull(),
	answers: jsonb().default({}).notNull(),
	step: smallint().default(1).notNull(),
	status: text().default('draft').notNull(),
	// The spreadsheet's column mapping, by its header row (never the rows).
	import_mapping: jsonb(),
	// Counts of the last import (never names or addresses).
	last_import: jsonb(),
	club_id: integer(),
	created_by: integer(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// 0070: 'console' (the platform admin's wizard) or 'self_serve' (the public
	// application a platform admin approves or declines).
	source: text().default('console').notNull(),
	applicant_player_id: integer(),
	submitted_at: timestamp({ withTimezone: true, mode: 'string' }),
	terms_version: text(),
	// A platform admin's reason for declining (emailed to the applicant).
	review_note: text(),
}, (table) => [
	uniqueIndex("club_onboardings_applicant_open_key").using("btree", table.applicant_player_id.asc().nullsLast()).where(sql`((source = 'self_serve'::text) AND (status = ANY (ARRAY['draft'::text, 'submitted'::text])))`),
	unique("club_onboardings_club_id_key").on(table.club_id),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "club_onboardings_club_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.created_by], foreignColumns: [players.id], name: "club_onboardings_created_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.applicant_player_id], foreignColumns: [players.id], name: "club_onboardings_applicant_player_id_fkey" }).onDelete("restrict"),
	check("club_onboardings_step_check", sql`(step >= 1) AND (step <= 4)`),
	check("club_onboardings_status_check", sql`status = ANY (ARRAY['draft'::text, 'submitted'::text, 'created'::text, 'declined'::text, 'abandoned'::text])`),
	check("club_onboardings_created_check", sql`(status = 'created'::text) = (club_id IS NOT NULL)`),
	check("club_onboardings_source_check", sql`source = ANY (ARRAY['console'::text, 'self_serve'::text])`),
	check("club_onboardings_applicant_check", sql`(source = 'self_serve'::text) = (applicant_player_id IS NOT NULL)`),
	check("club_onboardings_submitted_check", sql`(status <> ALL (ARRAY['submitted'::text, 'declined'::text])) OR ((source = 'self_serve'::text) AND (submitted_at IS NOT NULL) AND (terms_version IS NOT NULL))`),
	check("club_onboardings_review_check", sql`((review_note IS NULL) OR (char_length(review_note) <= 1000)) AND ((terms_version IS NULL) OR ((char_length(terms_version) >= 1) AND (char_length(terms_version) <= 40)))`),
]);

// Which plan a club is on, and since when. One current row per club (ends_at
// IS NULL); a change of plan closes the row and opens another.
export const club_plans = pgTable("club_plans", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().notNull(),
	plan_id: text().notNull(),
	status: text().default('active').notNull(),
	starts_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	ends_at: timestamp({ withTimezone: true, mode: 'string' }),
	note: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("club_plans_current_idx").using("btree", table.tenant_id.asc().nullsLast().op("int4_ops")).where(sql`(ends_at IS NULL)`),
	index("club_plans_plan_id_idx").using("btree", table.plan_id.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.tenant_id],
			foreignColumns: [tenants.id],
			name: "club_plans_tenant_id_fkey"
		}).onDelete("restrict"),
	foreignKey({
			columns: [table.plan_id],
			foreignColumns: [plans.id],
			name: "club_plans_plan_id_fkey"
		}).onDelete("restrict"),
	check("club_plans_status_check", sql`status = ANY (ARRAY['active'::text, 'trial'::text, 'past_due'::text, 'canceled'::text])`),
	check("club_plans_period_check", sql`ends_at IS NULL OR ends_at > starts_at`),
]);

// One number per club, metric and calendar month (period = the 1st).
export const usage_counters = pgTable("usage_counters", {
	tenant_id: integer().notNull(),
	metric: text().notNull(),
	period: date().notNull(),
	quantity: bigint({ mode: "number" }).default(0).notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.tenant_id],
			foreignColumns: [tenants.id],
			name: "usage_counters_tenant_id_fkey"
		}).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.metric, table.period], name: "usage_counters_pkey"}),
	check("usage_counters_metric_check", sql`metric ~ '^[a-z][a-z0-9_.]*$'::text`),
	check("usage_counters_period_check", sql`EXTRACT(day FROM period) = 1`),
	check("usage_counters_quantity_check", sql`quantity >= 0`),
]);

// ── Social and moderation (lane S; migration 0023). Platform-wide: no
// tenant_id and no row-level security. A row in one club's space says so in
// club_id. ──

// A person's opt-in social profile. public_id is what other people see.
export const social_profiles = pgTable("social_profiles", {
	player_id: integer().primaryKey().notNull(),
	public_id: text().notNull(),
	display_name: text().notNull(),
	bio: text(),
	visibility: text().default('club').notNull(),
	adult_confirmed_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	rules_version: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "social_profiles_player_id_fkey" }).onDelete("restrict"),
	unique("social_profiles_public_id_key").on(table.public_id),
	check("social_profiles_public_id_check", sql`public_id ~ '^[0-9A-Za-z]{12}$'::text`),
	check("social_profiles_display_name_check", sql`char_length(display_name) BETWEEN 1 AND 40`),
	check("social_profiles_bio_check", sql`char_length(bio) <= 160`),
	check("social_profiles_visibility_check", sql`visibility = ANY (ARRAY['club'::text, 'everyone'::text])`),
	check("social_profiles_rules_version_check", sql`char_length(rules_version) BETWEEN 1 AND 20`),
]);

export const social_follows = pgTable("social_follows", {
	follower_id: integer().notNull(),
	followee_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("social_follows_followee_id_idx").using("btree", table.followee_id.asc().nullsLast()),
	foreignKey({ columns: [table.follower_id], foreignColumns: [players.id], name: "social_follows_follower_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.followee_id], foreignColumns: [players.id], name: "social_follows_followee_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.follower_id, table.followee_id], name: "social_follows_pkey" }),
	check("social_follows_not_self_check", sql`follower_id <> followee_id`),
]);

// A post in one club's space. Automatic posts carry ref_key, unique per author and kind.
export const social_posts = pgTable("social_posts", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	author_id: integer().notNull(),
	club_id: integer().notNull(),
	kind: text().notNull(),
	body: text(),
	ref_key: text(),
	photo_id: integer(),
	state: text().default('visible').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// 0038: who can see it. 'club' (the default, every post before 0038) or 'everyone' (Community, across clubs).
	visibility: text().default('club').notNull(),
	// 0050: when its author last changed the words; NULL = never ("edited" in the app). No history is kept.
	edited_at: timestamp({ withTimezone: true, mode: 'string' }),
	// 0064: the link preview it shows ({url, host, siteName, title}; {url, off: true} when its author removed it), copied
	// from link_previews when the words are written or edited. NULL: no link that gets a preview.
	link_preview: jsonb(),
}, (table) => [
	index("social_posts_created_idx").using("btree", table.created_at.desc().nullsFirst(), table.id.desc().nullsFirst()),
	index("social_posts_club_created_idx").using("btree", table.club_id.asc().nullsLast(), table.created_at.desc().nullsFirst(), table.id.desc().nullsFirst()),
	index("social_posts_author_created_idx").using("btree", table.author_id.asc().nullsLast(), table.created_at.desc().nullsFirst(), table.id.desc().nullsFirst()),
	// One post per side of a match, whoever of the pair writes it.
	uniqueIndex("social_posts_match_ref_key").using("btree", table.ref_key.asc().nullsLast()).where(sql`(kind = 'match'::text)`),
	// 0025: one photo is in at most one post.
	uniqueIndex("social_posts_photo_id_key").using("btree", table.photo_id.asc().nullsLast()).where(sql`(photo_id IS NOT NULL)`),
	foreignKey({ columns: [table.author_id], foreignColumns: [players.id], name: "social_posts_author_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "social_posts_club_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.photo_id], foreignColumns: [player_photos.id], name: "social_posts_photo_id_fkey" }).onDelete("restrict"),
	unique("social_posts_author_kind_ref_key").on(table.author_id, table.kind, table.ref_key),
	check("social_posts_kind_check", sql`kind = ANY (ARRAY['match'::text, 'rank_up'::text, 'photo'::text, 'text'::text])`),
	check("social_posts_state_check", sql`state = ANY (ARRAY['visible'::text, 'held'::text, 'hidden'::text, 'removed'::text])`),
	check("social_posts_body_check", sql`char_length(body) <= 500`),
	check("social_posts_ref_key_check", sql`char_length(ref_key) BETWEEN 1 AND 80`),
	check("social_posts_text_has_body_check", sql`kind <> 'text'::text OR (body IS NOT NULL AND char_length(body) >= 1)`),
	check("social_posts_auto_has_key_check", sql`(kind <> ALL (ARRAY['match'::text, 'rank_up'::text])) OR ref_key IS NOT NULL`),
	check("social_posts_visibility_check", sql`visibility = ANY (ARRAY['club'::text, 'everyone'::text])`),
	// Only a person's own words or photo may be shared with everyone; automatic posts stay in their club.
	check("social_posts_everyone_kind_check", sql`visibility = 'club'::text OR (kind = ANY (ARRAY['text'::text, 'photo'::text]))`),
	check("social_posts_link_preview_check", sql`(link_preview IS NULL) OR ((jsonb_typeof(link_preview) = 'object'::text) AND (octet_length((link_preview)::text) <= 4000))`),
]);

// A post's photos after its first (build sheet C8, the carousel; 0065): positions 2 to 6, the first is
// social_posts.photo_id. Rows of player_photos (purpose 'social'), one photo in one post. Written once, never updated.
export const social_post_photos = pgTable("social_post_photos", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	post_id: bigint({ mode: "number" }).notNull(),
	position: smallint().notNull(),
	photo_id: integer().notNull(),
}, (table) => [
	foreignKey({ columns: [table.post_id], foreignColumns: [social_posts.id], name: "social_post_photos_post_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.photo_id], foreignColumns: [player_photos.id], name: "social_post_photos_photo_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.post_id, table.position], name: "social_post_photos_pkey" }),
	unique("social_post_photos_photo_id_key").on(table.photo_id),
	check("social_post_photos_position_check", sql`"position" BETWEEN 2 AND 6`),
]);

// A club's weekly recap (build sheet item 2.5; 0058): a system post by the club, one per club and ISO week
// (the unique key is what makes the job once-only). People are named when it is read, by the profile gate.
export const social_club_recaps = pgTable("social_club_recaps", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	club_id: integer().notNull(),
	// ISO 8601 week of the Monday the recap is about: "2026-W50".
	week_key: text().notNull(),
	week_start: date({ mode: 'string' }).notNull(),
	payload: jsonb().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("social_club_recaps_club_week_idx").using("btree", table.club_id.asc().nullsLast(), table.week_start.desc().nullsFirst()),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "social_club_recaps_club_id_fkey" }).onDelete("restrict"),
	unique("social_club_recaps_club_week_key").on(table.club_id, table.week_key),
	check("social_club_recaps_week_key_check", sql`week_key ~ '^[0-9]{4}-W[0-9]{2}$'::text`),
	check("social_club_recaps_payload_check", sql`(jsonb_typeof(payload) = 'object'::text) AND (octet_length((payload)::text) <= 8000)`),
]);

export const social_comments = pgTable("social_comments", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	post_id: bigint({ mode: "number" }).notNull(),
	author_id: integer().notNull(),
	body: text().notNull(),
	state: text().default('visible').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// 0050: the top-level comment a reply hangs under (NULL: a comment on the post), the comment it answers, when its
	// author last changed the words, and when its reply notice was sent (claimed once).
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	parent_id: bigint({ mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	reply_to_id: bigint({ mode: "number" }),
	edited_at: timestamp({ withTimezone: true, mode: 'string' }),
	reply_notified_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("social_comments_post_idx").using("btree", table.post_id.asc().nullsLast(), table.created_at.asc().nullsLast(), table.id.asc().nullsLast()),
	index("social_comments_author_id_idx").using("btree", table.author_id.asc().nullsLast()),
	foreignKey({ columns: [table.post_id], foreignColumns: [social_posts.id], name: "social_comments_post_id_fkey" }).onDelete("cascade"),
	index("social_comments_parent_id_idx").using("btree", table.parent_id.asc().nullsLast()).where(sql`parent_id IS NOT NULL`),
	index("social_comments_reply_to_id_idx").using("btree", table.reply_to_id.asc().nullsLast()).where(sql`reply_to_id IS NOT NULL`),
	foreignKey({ columns: [table.author_id], foreignColumns: [players.id], name: "social_comments_author_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.parent_id], foreignColumns: [table.id], name: "social_comments_parent_id_fkey" }).onDelete("set null"),
	foreignKey({ columns: [table.reply_to_id], foreignColumns: [table.id], name: "social_comments_reply_to_id_fkey" }).onDelete("set null"),
	check("social_comments_parent_not_self_check", sql`(parent_id <> id)`),
	check("social_comments_body_check", sql`char_length(body) BETWEEN 1 AND 300`),
	check("social_comments_state_check", sql`state = ANY (ARRAY['visible'::text, 'held'::text, 'hidden'::text, 'removed'::text])`),
]);

export const social_kudos = pgTable("social_kudos", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	post_id: bigint({ mode: "number" }).notNull(),
	player_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// 0063: which reaction (REACTIONS in @luvallplay/core/social); every row before it is kudos.
	reaction: text().default('kudos').notNull(),
}, (table) => [
	index("social_kudos_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.post_id], foreignColumns: [social_posts.id], name: "social_kudos_post_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "social_kudos_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.post_id, table.player_id], name: "social_kudos_pkey" }),
	check("social_kudos_reaction_check", sql`reaction = ANY (ARRAY['kudos'::text, 'well_played'::text, 'fire'::text, 'brilliant'::text, 'funny'::text])`),
]);

// A person tagged in one post or one comment (0048). The words carry the person's public id; this row is the tag.
export const social_tags = pgTable("social_tags", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	post_id: bigint({ mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	comment_id: bigint({ mode: "number" }),
	tagged_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	removed_at: timestamp({ withTimezone: true, mode: 'string' }),
	notified_at: timestamp({ withTimezone: true, mode: 'string' }),
	// 0050: removed from the words by an edit (removed_at is set too), kept so putting the person back never tells them twice.
	dropped_by_edit: boolean().default(false).notNull(),
}, (table) => [
	uniqueIndex("social_tags_post_tagged_key").using("btree", table.post_id.asc().nullsLast(), table.tagged_id.asc().nullsLast()).where(sql`post_id IS NOT NULL`),
	uniqueIndex("social_tags_comment_tagged_key").using("btree", table.comment_id.asc().nullsLast(), table.tagged_id.asc().nullsLast()).where(sql`comment_id IS NOT NULL`),
	index("social_tags_tagged_id_idx").using("btree", table.tagged_id.asc().nullsLast()),
	foreignKey({ columns: [table.post_id], foreignColumns: [social_posts.id], name: "social_tags_post_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.comment_id], foreignColumns: [social_comments.id], name: "social_tags_comment_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.tagged_id], foreignColumns: [players.id], name: "social_tags_tagged_id_fkey" }).onDelete("restrict"),
	check("social_tags_one_target_check", sql`(post_id IS NULL) <> (comment_id IS NULL)`),
]);

// A club switches a person off in its own space.
export const social_club_bans = pgTable("social_club_bans", {
	club_id: integer().notNull(),
	player_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	created_by: integer(),
}, (table) => [
	index("social_club_bans_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "social_club_bans_club_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "social_club_bans_player_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.created_by], foreignColumns: [players.id], name: "social_club_bans_created_by_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.club_id, table.player_id], name: "social_club_bans_pkey" }),
]);

// One person blocks another (shared with the Marketplace).
export const user_blocks = pgTable("user_blocks", {
	blocker_id: integer().notNull(),
	blocked_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Which public id the block was made with (0035): the blocked list shows that identity only.
	blocked_via: text().default('social').notNull(),
}, (table) => [
	index("user_blocks_blocked_id_idx").using("btree", table.blocked_id.asc().nullsLast()),
	foreignKey({ columns: [table.blocker_id], foreignColumns: [players.id], name: "user_blocks_blocker_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.blocked_id], foreignColumns: [players.id], name: "user_blocks_blocked_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.blocker_id, table.blocked_id], name: "user_blocks_pkey" }),
	check("user_blocks_blocked_via_check", sql`blocked_via IN ('social', 'market')`),
	check("user_blocks_not_self_check", sql`blocker_id <> blocked_id`),
]);

// One player hides another's Arena notes, pair name and photo from
// themselves, in one club (store launch U7, migration 0029). Club-owned, with
// row-level security; not Social's user_blocks, which is platform-wide.
export const player_blocks = pgTable("player_blocks", {
	tenant_id: integer().notNull(),
	blocker_id: integer().notNull(),
	blocked_id: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("player_blocks_blocker_id_idx").using("btree", table.blocker_id.asc().nullsLast()),
	index("player_blocks_blocked_id_idx").using("btree", table.blocked_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "player_blocks_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.blocker_id], foreignColumns: [players.id], name: "player_blocks_blocker_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.blocked_id], foreignColumns: [players.id], name: "player_blocks_blocked_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.blocker_id, table.blocked_id], name: "player_blocks_pkey" }),
	check("player_blocks_not_self_check", sql`blocker_id <> blocked_id`),
]);

// A moderator's decisions about a person. Insert only (the app's role can't
// update or delete); the latest row wins. player_id and created_by have no
// foreign key on purpose: the row outlives the account. The email and phone
// are kept only as keyed indexes.
export const player_suspensions = pgTable("player_suspensions", {
	// The database gives the id (GENERATED ALWAYS); the app's role can't write it or created_at.
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
	player_id: integer(),
	action: text().default('suspend').notNull(),
	scope: text().notNull(),
	until: timestamp({ withTimezone: true, mode: 'string' }),
	reason_code: text().notNull(),
	email_index: text(),
	phone_index: text(),
	index_kid: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	created_by: integer(),
}, (table) => [
	index("player_suspensions_player_idx").using("btree", table.player_id.asc().nullsLast(), table.id.desc().nullsFirst()).where(sql`(player_id IS NOT NULL)`),
	index("player_suspensions_email_index_idx").using("btree", table.email_index.asc().nullsLast(), table.id.desc().nullsFirst()).where(sql`(email_index IS NOT NULL)`),
	index("player_suspensions_phone_index_idx").using("btree", table.phone_index.asc().nullsLast(), table.id.desc().nullsFirst()).where(sql`(phone_index IS NOT NULL)`),
	check("player_suspensions_action_check", sql`action = ANY (ARRAY['suspend'::text, 'unsuspend'::text])`),
	check("player_suspensions_scope_check", sql`scope = ANY (ARRAY['social'::text, 'market'::text, 'all'::text])`),
	check("player_suspensions_reason_code_check", sql`reason_code ~ '^[a-z][a-z0-9_]{0,39}$'::text`),
	check("player_suspensions_email_index_check", sql`email_index ~ '^[A-Za-z0-9_-]{43}$'::text`),
	check("player_suspensions_phone_index_check", sql`phone_index ~ '^[A-Za-z0-9_-]{43}$'::text`),
	check("player_suspensions_index_kid_check", sql`(index_kid IS NOT NULL) = (email_index IS NOT NULL OR phone_index IS NOT NULL)`),
	check("player_suspensions_names_someone_check", sql`player_id IS NOT NULL OR email_index IS NOT NULL OR phone_index IS NOT NULL`),
	check("player_suspensions_unsuspend_has_no_end_check", sql`action <> 'unsuspend'::text OR until IS NULL`),
	check("player_suspensions_unsuspend_names_account_check", sql`action <> 'unsuspend'::text OR (player_id IS NOT NULL AND email_index IS NULL AND phone_index IS NULL)`),
]);

// A report about a profile, a post or a comment (later a listing or a
// question). It names the target by type and id and holds no content; the
// reporter's words are kept only sealed. target_id and handled_by have no
// foreign key: the report outlives its target and its moderator's account.
export const content_reports = pgTable("content_reports", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	reporter_id: integer(),
	target_type: text().notNull(),
	target_id: bigint({ mode: "number" }).notNull(),
	club_id: integer(),
	reason: text().notNull(),
	severity: text().notNull(),
	queue: text().notNull(),
	details_sealed: text(),
	status: text().default('open').notNull(),
	due_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	alerted_at: timestamp({ withTimezone: true, mode: 'string' }),
	handled_by: integer(),
	handled_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The moderators were emailed that it went past its deadline (0026).
	escalation_alerted_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("content_reports_one_open_idx").using("btree", table.reporter_id.asc().nullsLast(), table.target_type.asc().nullsLast(), table.target_id.asc().nullsLast()).where(sql`(status = 'open'::text)`),
	index("content_reports_status_due_idx").using("btree", table.status.asc().nullsLast(), table.due_at.asc().nullsLast()),
	index("content_reports_club_idx").using("btree", table.club_id.asc().nullsLast(), table.status.asc().nullsLast(), table.due_at.asc().nullsLast()).where(sql`(club_id IS NOT NULL)`),
	index("content_reports_target_idx").using("btree", table.target_type.asc().nullsLast(), table.target_id.asc().nullsLast()),
	foreignKey({ columns: [table.reporter_id], foreignColumns: [players.id], name: "content_reports_reporter_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "content_reports_club_id_fkey" }).onDelete("restrict"),
	check("content_reports_target_type_check", sql`target_type = ANY (ARRAY['profile'::text, 'post'::text, 'comment'::text, 'listing'::text, 'question'::text, 'answer'::text, 'arena_note'::text, 'pair_name'::text, 'avatar'::text, 'gallery_photo'::text, 'tag'::text, 'club_cover'::text, 'trade_rating'::text])`),
	check("content_reports_reason_check", sql`reason = ANY (ARRAY['spam'::text, 'harassment'::text, 'hate'::text, 'sexual'::text, 'violence'::text, 'self_harm'::text, 'child_safety'::text, 'scam'::text, 'prohibited_item'::text, 'other'::text])`),
	check("content_reports_severity_check", sql`severity = ANY (ARRAY['normal'::text, 'serious'::text])`),
	check("content_reports_queue_check", sql`queue = ANY (ARRAY['club'::text, 'platform'::text])`),
	check("content_reports_status_check", sql`status = ANY (ARRAY['open'::text, 'actioned'::text, 'dismissed'::text])`),
	check("content_reports_serious_is_platform_check", sql`severity <> 'serious'::text OR queue = 'platform'::text`),
	check("content_reports_club_queue_has_club_check", sql`queue <> 'club'::text OR club_id IS NOT NULL`),
	check("content_reports_handled_check", sql`(status = 'open'::text) = (handled_at IS NULL)`),
	check("content_reports_details_sealed_check", sql`details_sealed ~ '^v1\\.[a-z0-9-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$'::text`),
]);

// Everything a moderator does, one row each. Insert only (the app's role
// can't update or delete). Ids and a short reason, never content. actor_id
// has no foreign key on purpose: the record outlives the account.
export const moderation_actions = pgTable("moderation_actions", {
	// The database gives the id (GENERATED ALWAYS); the app's role can't write it or created_at.
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
	actor_id: integer(),
	target_type: text().notNull(),
	target_id: bigint({ mode: "number" }).notNull(),
	action: text().notNull(),
	reason: text(),
	report_id: bigint({ mode: "number" }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The club whose admin acted; null: a platform moderator (or the system) (0026).
	club_id: integer(),
}, (table) => [
	index("moderation_actions_target_idx").using("btree", table.target_type.asc().nullsLast(), table.target_id.asc().nullsLast(), table.id.desc().nullsFirst()),
	index("moderation_actions_report_id_idx").using("btree", table.report_id.asc().nullsLast()).where(sql`(report_id IS NOT NULL)`),
	foreignKey({ columns: [table.report_id], foreignColumns: [content_reports.id], name: "moderation_actions_report_id_fkey" }).onDelete("restrict"),
	check("moderation_actions_target_type_check", sql`target_type = ANY (ARRAY['profile'::text, 'post'::text, 'comment'::text, 'listing'::text, 'question'::text, 'answer'::text, 'arena_note'::text, 'pair_name'::text, 'avatar'::text, 'gallery_photo'::text, 'tag'::text, 'club_cover'::text, 'trade_rating'::text])`),
	check("moderation_actions_action_check", sql`action = ANY (ARRAY['hide'::text, 'restore'::text, 'remove'::text, 'suspend'::text, 'unsuspend'::text, 'club_ban'::text, 'club_unban'::text, 'dismiss'::text])`),
	check("moderation_actions_reason_check", sql`char_length(reason) >= 1 AND char_length(reason) <= 200`),
]);

// For a child_safety report: a sealed copy of the content as it was when
// reported, and the author's account id (no foreign key: it stands when the
// account goes). Insert only.
export const moderation_evidence = pgTable("moderation_evidence", {
	report_id: bigint({ mode: "number" }).primaryKey().notNull(),
	sealed: text().notNull(),
	author_player_id: integer(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.report_id], foreignColumns: [content_reports.id], name: "moderation_evidence_report_id_fkey" }).onDelete("restrict"),
	check("moderation_evidence_sealed_check", sql`sealed ~ '^v1\\.[a-z0-9-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$'::text`),
]);

// ── The Marketplace (lane S; migration 0031). Platform-wide: no tenant_id and
// no row-level security. club_id is the club a listing was made from;
// seller_club_id is set only for a club's own listing. pg_trgm (the search
// index's operator class) comes with the migration. ──

// A person who joined the Marketplace. public_id and display_name are what other people see.
export const market_members = pgTable("market_members", {
	player_id: integer().primaryKey().notNull(),
	public_id: text().notNull(),
	display_name: text().notNull(),
	adult_confirmed_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	rules_version: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "market_members_player_id_fkey" }).onDelete("restrict"),
	unique("market_members_public_id_key").on(table.public_id),
	check("market_members_public_id_check", sql`public_id ~ '^[0-9A-Za-z]{12}$'::text`),
	check("market_members_display_name_check", sql`char_length(display_name) BETWEEN 1 AND 40`),
	check("market_members_rules_version_check", sql`char_length(rules_version) BETWEEN 1 AND 20`),
]);

// An item for sale. terms_version goes up when what a buyer commits to changes.
export const market_listings = pgTable("market_listings", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	seller_player_id: integer().notNull(),
	club_id: integer().notNull(),
	seller_club_id: integer(),
	sport: text().notNull(),
	category: text().notNull(),
	condition: text().notNull(),
	title: text().notNull(),
	description: text().default('').notNull(),
	search_text: text().notNull(),
	price_minor: integer().notNull(),
	currency: text().notNull(),
	city: text(),
	status: text().default('active').notNull(),
	renewals: smallint().default(0).notNull(),
	terms_version: integer().default(1).notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	hidden_at: timestamp({ withTimezone: true, mode: 'string' }),
	removed_by_moderation: boolean().default(false).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),	// When terms_version last went up (0035); null: never since it was listed.
	terms_changed_at: timestamp({ withTimezone: true, mode: 'string' }),
	// How the item gets to its buyer (0069): any of delivery, pickup, meetup; at least one, in that order.
	delivery_options: text().array().default(sql`ARRAY['pickup', 'meetup']::text[]`).notNull(),
}, (table) => [
	index("market_listings_status_created_idx").using("btree", table.status.asc().nullsLast(), table.created_at.desc().nullsFirst(), table.id.desc().nullsFirst()),
	index("market_listings_seller_status_idx").using("btree", table.seller_player_id.asc().nullsLast(), table.status.asc().nullsLast()),
	index("market_listings_sport_category_status_idx").using("btree", table.sport.asc().nullsLast(), table.category.asc().nullsLast(), table.status.asc().nullsLast()),
	index("market_listings_seller_club_idx").using("btree", table.seller_club_id.asc().nullsLast(), table.status.asc().nullsLast()).where(sql`(seller_club_id IS NOT NULL)`),
	index("market_listings_expiry_idx").using("btree", table.expires_at.asc().nullsLast()).where(sql`(status = 'active'::text)`),
	index("market_listings_search_text_trgm_idx").using("gin", table.search_text.op("gin_trgm_ops")),
	foreignKey({ columns: [table.seller_player_id], foreignColumns: [players.id], name: "market_listings_seller_player_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "market_listings_club_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.seller_club_id], foreignColumns: [tenants.id], name: "market_listings_seller_club_id_fkey" }).onDelete("restrict"),
	check("market_listings_seller_club_check", sql`seller_club_id IS NULL OR seller_club_id = club_id`),
	check("market_listings_sport_check", sql`char_length(sport) BETWEEN 1 AND 40`),
	check("market_listings_category_check", sql`category = ANY (ARRAY['racquets'::text, 'shoes'::text, 'clothing'::text, 'bags'::text, 'balls_shuttles'::text, 'strings_grips'::text, 'training'::text, 'other'::text])`),
	check("market_listings_condition_check", sql`condition = ANY (ARRAY['new'::text, 'like_new'::text, 'good'::text, 'fair'::text])`),
	check("market_listings_title_check", sql`char_length(title) BETWEEN 3 AND 80`),
	check("market_listings_description_check", sql`char_length(description) <= 2000`),
	check("market_listings_search_text_check", sql`char_length(search_text) <= 4200`),
	check("market_listings_price_minor_check", sql`price_minor BETWEEN 0 AND 10000000`),
	check("market_listings_currency_check", sql`currency ~ '^[A-Z]{3}$'::text`),
	check("market_listings_city_check", sql`char_length(city) BETWEEN 2 AND 40 AND city !~ '[0-9]'::text`),
	check("market_listings_status_check", sql`status = ANY (ARRAY['active'::text, 'committed'::text, 'sold'::text, 'expired'::text, 'removed'::text])`),
	check("market_listings_renewals_check", sql`renewals BETWEEN 0 AND 3`),
	check("market_listings_terms_version_check", sql`terms_version >= 1`),
	check("market_listings_removed_by_moderation_check", sql`NOT removed_by_moderation OR status = 'removed'::text`),
	check("market_listings_delivery_options_check", sql`cardinality(delivery_options) BETWEEN 1 AND 3 AND delivery_options <@ ARRAY['delivery', 'pickup', 'meetup']::text[] AND delivery_options IN (ARRAY['delivery'], ARRAY['pickup'], ARRAY['meetup'], ARRAY['delivery', 'pickup'], ARRAY['delivery', 'meetup'], ARRAY['pickup', 'meetup'], ARRAY['delivery', 'pickup', 'meetup'])`),
]);

// A listing's photos in order (the first is the cover). One photo, one listing.
export const market_listing_photos = pgTable("market_listing_photos", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	listing_id: bigint({ mode: "number" }).notNull(),
	position: smallint().notNull(),
	photo_id: integer().notNull(),
}, (table) => [
	foreignKey({ columns: [table.listing_id], foreignColumns: [market_listings.id], name: "market_listing_photos_listing_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.photo_id], foreignColumns: [player_photos.id], name: "market_listing_photos_photo_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.listing_id, table.position], name: "market_listing_photos_pkey" }),
	unique("market_listing_photos_photo_id_key").on(table.photo_id),
	check("market_listing_photos_position_check", sql`"position" BETWEEN 1 AND 10`),
]);

// Public questions on a listing, and the seller's answer.
export const market_questions = pgTable("market_questions", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	listing_id: bigint({ mode: "number" }).notNull(),
	asker_id: integer().notNull(),
	body: text().notNull(),
	answer: text(),
	answered_at: timestamp({ withTimezone: true, mode: 'string' }),
	state: text().default('visible').notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("market_questions_listing_idx").using("btree", table.listing_id.asc().nullsLast(), table.created_at.asc().nullsLast(), table.id.asc().nullsLast()),
	index("market_questions_asker_idx").using("btree", table.asker_id.asc().nullsLast(), table.created_at.asc().nullsLast()),
	foreignKey({ columns: [table.listing_id], foreignColumns: [market_listings.id], name: "market_questions_listing_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.asker_id], foreignColumns: [players.id], name: "market_questions_asker_id_fkey" }).onDelete("restrict"),
	check("market_questions_body_check", sql`char_length(body) BETWEEN 1 AND 300`),
	check("market_questions_answer_check", sql`char_length(answer) BETWEEN 1 AND 600`),
	check("market_questions_answered_check", sql`(answer IS NULL) = (answered_at IS NULL)`),
	check("market_questions_state_check", sql`state = ANY (ARRAY['visible'::text, 'held'::text, 'hidden'::text, 'removed'::text])`),
]);

// "I want to buy": one per buyer per listing, ever; at most one confirmed per listing.
export const market_commitments = pgTable("market_commitments", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	listing_id: bigint({ mode: "number" }).notNull(),
	buyer_id: integer().notNull(),
	state: text().default('requested').notNull(),
	terms_version: integer().notNull(),
	email_share_consented_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("market_commitments_one_confirmed_key").using("btree", table.listing_id.asc().nullsLast()).where(sql`(state = 'confirmed'::text)`),
	index("market_commitments_buyer_state_idx").using("btree", table.buyer_id.asc().nullsLast(), table.state.asc().nullsLast()),
	foreignKey({ columns: [table.listing_id], foreignColumns: [market_listings.id], name: "market_commitments_listing_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.buyer_id], foreignColumns: [players.id], name: "market_commitments_buyer_id_fkey" }).onDelete("restrict"),
	unique("market_commitments_listing_buyer_key").on(table.listing_id, table.buyer_id),
	check("market_commitments_state_check", sql`state = ANY (ARRAY['requested'::text, 'confirmed'::text, 'declined'::text, 'withdrawn'::text, 'released'::text])`),
	check("market_commitments_terms_version_check", sql`terms_version >= 1`),
]);

// Each time the contact button gave someone an email. Insert only, no foreign keys: the ids outlive the listing and the accounts.
export const market_contact_reveals = pgTable("market_contact_reveals", {
	// The database gives the id (GENERATED ALWAYS); the app's role can't write it or created_at.
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	listing_id: bigint({ mode: "number" }).notNull(),
	viewer_id: integer().notNull(),
	// The person whose email was given; NULL when it was a club's contact address (other_club_id, 0033).
	other_id: integer(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	other_club_id: integer(),
}, (table) => [
	index("market_contact_reveals_listing_idx").using("btree", table.listing_id.asc().nullsLast()),
	check("market_contact_reveals_other_check", sql`(other_id IS NULL) <> (other_club_id IS NULL)`),
]);

// A person's Marketplace notices (in-app only): ids and a kind, no words, names or email.
export const market_notices = pgTable("market_notices", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	player_id: integer().notNull(),
	kind: text().notNull(),
	listing_id: bigint({ mode: "number" }).notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	read_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("market_notices_player_idx").using("btree", table.player_id.asc().nullsLast(), table.created_at.desc().nullsFirst(), table.id.desc().nullsFirst()),
	index("market_notices_listing_idx").using("btree", table.listing_id.asc().nullsLast()),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "market_notices_player_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.listing_id], foreignColumns: [market_listings.id], name: "market_notices_listing_id_fkey" }).onDelete("cascade"),
	check("market_notices_kind_check", sql`kind = ANY (ARRAY['wants_to_buy'::text, 'confirmed'::text, 'answered'::text, 'terms_changed'::text])`),
]);

// A sale to the buyer the seller had confirmed (0069): what trade ratings hang off. One per listing, ever.
// seller_id, buyer_id and listing_id empty once that account (or the listing's row) is gone.
export const market_trades = pgTable("market_trades", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	listing_id: bigint({ mode: "number" }),
	seller_id: integer(),
	buyer_id: integer(),
	club_id: integer().notNull(),
	status: text().default('awaiting_buyer').notNull(),
	sold_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// When it completes by itself if the buyer says nothing.
	confirm_by: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	completed_at: timestamp({ withTimezone: true, mode: 'string' }),
	completed_by: text(),
	rating_closes_at: timestamp({ withTimezone: true, mode: 'string' }),
	disputed_at: timestamp({ withTimezone: true, mode: 'string' }),
	// Each notice is claimed once.
	confirm_asked_at: timestamp({ withTimezone: true, mode: 'string' }),
	rate_asked_at: timestamp({ withTimezone: true, mode: 'string' }),
	dispute_told_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("market_trades_seller_idx").using("btree", table.seller_id.asc().nullsLast(), table.sold_at.desc().nullsFirst(), table.id.desc().nullsFirst()),
	index("market_trades_buyer_idx").using("btree", table.buyer_id.asc().nullsLast(), table.sold_at.desc().nullsFirst(), table.id.desc().nullsFirst()),
	index("market_trades_confirm_by_idx").using("btree", table.confirm_by.asc().nullsLast()).where(sql`(status = 'awaiting_buyer'::text)`),
	index("market_trades_club_idx").using("btree", table.club_id.asc().nullsLast()),
	foreignKey({ columns: [table.listing_id], foreignColumns: [market_listings.id], name: "market_trades_listing_id_fkey" }).onDelete("set null"),
	foreignKey({ columns: [table.seller_id], foreignColumns: [players.id], name: "market_trades_seller_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.buyer_id], foreignColumns: [players.id], name: "market_trades_buyer_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.club_id], foreignColumns: [tenants.id], name: "market_trades_club_id_fkey" }).onDelete("restrict"),
	unique("market_trades_listing_id_key").on(table.listing_id),
	check("market_trades_status_check", sql`status = ANY (ARRAY['awaiting_buyer'::text, 'completed'::text, 'disputed'::text, 'cancelled'::text])`),
	check("market_trades_completed_by_check", sql`completed_by = ANY (ARRAY['buyer'::text, 'auto'::text])`),
	check("market_trades_completed_check", sql`((status = 'completed'::text) = (completed_at IS NOT NULL)) AND ((completed_at IS NULL) = (completed_by IS NULL)) AND ((completed_at IS NULL) = (rating_closes_at IS NULL))`),
	check("market_trades_parties_check", sql`seller_id IS NULL OR buyer_id IS NULL OR seller_id <> buyer_id`),
	check("market_trades_confirm_by_check", sql`confirm_by > sold_at`),
]);

// One side's TRADE rating of the other (0069; not a skill rating). Blind until published_at.
// rater_id empty once the writer's account is deleted (the stars stay, the comment goes).
export const market_trade_ratings = pgTable("market_trade_ratings", {
	id: bigserial({ mode: "number" }).primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	trade_id: bigint({ mode: "number" }).notNull(),
	rater_role: text().notNull(),
	rater_id: integer(),
	ratee_id: integer().notNull(),
	stars: smallint().notNull(),
	comment: text(),
	state: text().default('visible').notNull(),
	published_at: timestamp({ withTimezone: true, mode: 'string' }),
	told_at: timestamp({ withTimezone: true, mode: 'string' }),
	edited_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("market_trade_ratings_ratee_idx").using("btree", table.ratee_id.asc().nullsLast(), table.rater_role.asc().nullsLast(), table.published_at.desc().nullsFirst(), table.id.desc().nullsFirst()).where(sql`((state = 'visible'::text) AND (published_at IS NOT NULL))`),
	index("market_trade_ratings_about_idx").using("btree", table.ratee_id.asc().nullsLast()),
	index("market_trade_ratings_rater_idx").using("btree", table.rater_id.asc().nullsLast()),
	index("market_trade_ratings_unpublished_idx").using("btree", table.trade_id.asc().nullsLast()).where(sql`(published_at IS NULL)`),
	foreignKey({ columns: [table.trade_id], foreignColumns: [market_trades.id], name: "market_trade_ratings_trade_id_fkey" }).onDelete("cascade"),
	foreignKey({ columns: [table.rater_id], foreignColumns: [players.id], name: "market_trade_ratings_rater_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.ratee_id], foreignColumns: [players.id], name: "market_trade_ratings_ratee_id_fkey" }).onDelete("restrict"),
	unique("market_trade_ratings_trade_role_key").on(table.trade_id, table.rater_role),
	check("market_trade_ratings_rater_role_check", sql`rater_role = ANY (ARRAY['seller'::text, 'buyer'::text])`),
	check("market_trade_ratings_stars_check", sql`stars BETWEEN 1 AND 5`),
	check("market_trade_ratings_comment_check", sql`char_length(comment) BETWEEN 1 AND 300`),
	check("market_trade_ratings_state_check", sql`state = ANY (ARRAY['visible'::text, 'hidden'::text, 'removed'::text])`),
	check("market_trade_ratings_self_check", sql`rater_id IS NULL OR rater_id <> ratee_id`),
]);

// Availability polls (3-week build sheet, item 1.3; migration 0040): a club
// admin offers 2 to 4 times, members answer yes, maybe or no for each. Club
// tables with row-level security. A poll and its times are closed, never deleted.
export const polls = pgTable("polls", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	title: text().notNull(),
	created_by: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// Answers are taken until then; NULL: until an admin closes it.
	closes_at: timestamp({ withTimezone: true, mode: 'string' }),
	// An admin closed it early.
	closed_at: timestamp({ withTimezone: true, mode: 'string' }),
	closed_by: integer(),
}, (table) => [
	index("polls_tenant_created_idx").using("btree", table.tenant_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	index("polls_created_by_idx").using("btree", table.created_by.asc().nullsLast()),
	index("polls_closed_by_idx").using("btree", table.closed_by.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "polls_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.created_by], foreignColumns: [players.id], name: "polls_created_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.closed_by], foreignColumns: [players.id], name: "polls_closed_by_fkey" }).onDelete("restrict"),
	unique("polls_tenant_id_id_key").on(table.tenant_id, table.id),
	check("polls_title_check", sql`(char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 120)`),
	check("polls_closed_check", sql`(closed_at IS NULL) = (closed_by IS NULL)`),
]);

// A poll's times, 1 the earliest (at most 4: positions 1 to 4, one row each).
export const poll_options = pgTable("poll_options", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	poll_id: integer().notNull(),
	position: smallint().notNull(),
	starts_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	ends_at: timestamp({ withTimezone: true, mode: 'string' }),
	// How many can play at that time; NULL: no limit given.
	capacity: integer(),
}, (table) => [
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "poll_options_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.poll_id], foreignColumns: [polls.tenant_id, polls.id], name: "poll_options_poll_in_club_fkey" }).onDelete("restrict"),
	unique("poll_options_tenant_poll_id_key").on(table.tenant_id, table.poll_id, table.id),
	unique("poll_options_one_per_position").on(table.poll_id, table.position),
	check("poll_options_position_check", sql`(position >= 1) AND (position <= 4)`),
	check("poll_options_ends_check", sql`(ends_at IS NULL) OR (ends_at > starts_at)`),
	check("poll_options_capacity_check", sql`(capacity IS NULL) OR ((capacity >= 1) AND (capacity <= 500))`),
]);

// One answer per member per time; changing it updates the row.
export const poll_votes = pgTable("poll_votes", {
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	poll_id: integer().notNull(),
	option_id: integer().notNull(),
	player_id: integer().notNull(),
	answer: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("poll_votes_poll_idx").using("btree", table.tenant_id.asc().nullsLast(), table.poll_id.asc().nullsLast(), table.option_id.asc().nullsLast()),
	index("poll_votes_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "poll_votes_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.poll_id, table.option_id], foreignColumns: [poll_options.tenant_id, poll_options.poll_id, poll_options.id], name: "poll_votes_option_in_poll_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "poll_votes_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.option_id, table.player_id], name: "poll_votes_pkey" }),
	check("poll_votes_answer_check", sql`answer = ANY (ARRAY['yes'::text, 'maybe'::text, 'no'::text])`),
]);

// Lineups with a waiting list (3-week build sheet, item 1.4; migration 0042):
// at most one per poll, for one of its times; a draft until an admin
// publishes it. `version` goes up with every change. Never deleted.
export const poll_lineups = pgTable("poll_lineups", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	poll_id: integer().notNull(),
	// The time this lineup is for.
	option_id: integer().notNull(),
	courts: smallint().notNull(),
	per_court: smallint().notNull(),
	// One more with every change (optimistic concurrency).
	version: integer().default(1).notNull(),
	created_by: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// NULL: a draft, seen by club admins only.
	published_at: timestamp({ withTimezone: true, mode: 'string' }),
	published_by: integer(),
}, (table) => [
	index("poll_lineups_option_idx").using("btree", table.tenant_id.asc().nullsLast(), table.poll_id.asc().nullsLast(), table.option_id.asc().nullsLast()),
	index("poll_lineups_created_by_idx").using("btree", table.created_by.asc().nullsLast()),
	index("poll_lineups_published_by_idx").using("btree", table.published_by.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "poll_lineups_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.poll_id], foreignColumns: [polls.tenant_id, polls.id], name: "poll_lineups_poll_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.poll_id, table.option_id], foreignColumns: [poll_options.tenant_id, poll_options.poll_id, poll_options.id], name: "poll_lineups_option_in_poll_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.created_by], foreignColumns: [players.id], name: "poll_lineups_created_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.published_by], foreignColumns: [players.id], name: "poll_lineups_published_by_fkey" }).onDelete("restrict"),
	unique("poll_lineups_tenant_id_id_key").on(table.tenant_id, table.id),
	unique("poll_lineups_one_per_poll").on(table.tenant_id, table.poll_id),
	check("poll_lineups_courts_check", sql`(courts >= 1) AND (courts <= 20)`),
	check("poll_lineups_per_court_check", sql`(per_court >= 1) AND (per_court <= 8)`),
	check("poll_lineups_version_check", sql`version >= 1`),
	check("poll_lineups_published_check", sql`(published_at IS NULL) = (published_by IS NULL)`),
]);

// One row per person on a lineup: playing (a court), waiting (a place, 1 next
// in) or withdrawn (left, kept on the record).
export const poll_lineup_entries = pgTable("poll_lineup_entries", {
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	lineup_id: integer().notNull(),
	player_id: integer().notNull(),
	status: text().notNull(),
	// While playing: their court (1 is the first).
	court: smallint(),
	// While waiting: their place in the list (1 is next in).
	wait_position: integer(),
	source: text().notNull(),
	// First come, first served: their answer's time, or when they asked to join.
	joined_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	// When they moved from the waiting list onto a court.
	promoted_at: timestamp({ withTimezone: true, mode: 'string' }),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("poll_lineup_entries_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "poll_lineup_entries_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.lineup_id], foreignColumns: [poll_lineups.tenant_id, poll_lineups.id], name: "poll_lineup_entries_lineup_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "poll_lineup_entries_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.lineup_id, table.player_id], name: "poll_lineup_entries_pkey" }),
	check("poll_lineup_entries_status_check", sql`status = ANY (ARRAY['playing'::text, 'waiting'::text, 'withdrawn'::text])`),
	check("poll_lineup_entries_source_check", sql`source = ANY (ARRAY['yes'::text, 'maybe'::text, 'late'::text])`),
	check("poll_lineup_entries_court_check", sql`(court IS NULL) OR ((court >= 1) AND (court <= 20))`),
	check("poll_lineup_entries_wait_position_check", sql`(wait_position IS NULL) OR (wait_position >= 1)`),
	check("poll_lineup_entries_playing_check", sql`(status = 'playing'::text) = (court IS NOT NULL)`),
	check("poll_lineup_entries_waiting_check", sql`(status = 'waiting'::text) = (wait_position IS NOT NULL)`),
]);

// Open matches (3-week build sheet, item 1.6; migration 0046): a game posted by
// a member that needs more players. `filled` is how many are in it (kept equal
// to the rows in open_match_players by single-statement writes; filled <= slots
// is the backstop for two people taking the last slot). Cancelled, never deleted.
export const open_matches = pgTable("open_matches", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	created_by: integer().notNull(),
	starts_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	// How many players the game takes in all, and how many are in it now.
	slots: smallint().notNull(),
	filled: smallint().default(1).notNull(),
	place: text(),
	level: text(),
	discipline: text(),
	note: text(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// NULL until the poster cancels it.
	cancelled_at: timestamp({ withTimezone: true, mode: 'string' }),
	// When the club was last told that a full game has a slot again (0056); NULL = never. Claimed by one UPDATE.
	slot_freed_notified_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("open_matches_created_by_idx").using("btree", table.created_by.asc().nullsLast()),
	index("open_matches_tenant_starts_idx").using("btree", table.tenant_id.asc().nullsLast(), table.starts_at.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "open_matches_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.created_by], foreignColumns: [players.id], name: "open_matches_created_by_fkey" }).onDelete("restrict"),
	unique("open_matches_tenant_id_id_key").on(table.tenant_id, table.id),
	check("open_matches_slots_check", sql`(slots >= 2) AND (slots <= 8)`),
	check("open_matches_filled_check", sql`(filled >= 1) AND (filled <= slots)`),
	check("open_matches_place_check", sql`(place IS NULL) OR ((char_length(place) >= 1) AND (char_length(place) <= 80))`),
	check("open_matches_note_check", sql`(note IS NULL) OR ((char_length(note) >= 1) AND (char_length(note) <= 200))`),
	check("open_matches_level_check", sql`(level IS NULL) OR (level = ANY (ARRAY['beginner'::text, 'improver'::text, 'intermediate'::text, 'advanced'::text, 'competitive'::text]))`),
	check("open_matches_discipline_check", sql`(discipline IS NULL) OR (discipline = ANY (ARRAY['singles'::text, 'doubles'::text, 'mixed'::text]))`),
]);

// A club's cover picture, the record of every one an owner or admin tried to set (build sheet C3; migration 0049).
// Only an approved cover has a file; the club's current one is the single approved row. Marked removed, never deleted.
export const club_covers = pgTable("club_covers", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	uploaded_by: integer().notNull(),
	status: text().notNull(),
	// The stored picture's address: only an approved cover has one.
	file_url: text(),
	alt: text().notNull(),
	width: integer().notNull(),
	height: integer().notNull(),
	bytes: integer().notNull(),
	safesearch: jsonb(),
	reason: text().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// When it stopped being the cover (replaced or removed); NULL while it is.
	removed_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("club_covers_one_current").using("btree", table.tenant_id.asc().nullsLast()).where(sql`(status = 'approved'::text)`),
	index("club_covers_uploaded_by_idx").using("btree", table.uploaded_by.asc().nullsLast()),
	index("club_covers_tenant_created_idx").using("btree", table.tenant_id.asc().nullsLast(), table.created_at.desc().nullsFirst()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "club_covers_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.uploaded_by], foreignColumns: [players.id], name: "club_covers_uploaded_by_fkey" }).onDelete("restrict"),
	check("club_covers_status_check", sql`status = ANY (ARRAY['approved'::text, 'needs_review'::text, 'rejected'::text, 'removed'::text])`),
	check("club_covers_reason_check", sql`reason = ANY (ARRAY['checked'::text, 'not_configured'::text, 'error'::text])`),
	check("club_covers_alt_check", sql`(char_length(alt) >= 3) AND (char_length(alt) <= 140)`),
	check("club_covers_size_check", sql`((width >= 1) AND (width <= 20000)) AND ((height >= 1) AND (height <= 20000)) AND ((bytes >= 1) AND (bytes <= 10485760))`),
	check("club_covers_file_check", sql`((status = 'approved'::text) = (file_url IS NOT NULL)) AND ((file_url IS NULL) OR (file_url ~ '^https://'::text))`),
	check("club_covers_removed_check", sql`(status = 'removed'::text) = (removed_at IS NOT NULL)`),
]);

// Who is in an open match, the poster included; leaving deletes the row.
export const open_match_players = pgTable("open_match_players", {
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	match_id: integer().notNull(),
	player_id: integer().notNull(),
	joined_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("open_match_players_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "open_match_players_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.match_id], foreignColumns: [open_matches.tenant_id, open_matches.id], name: "open_match_players_match_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "open_match_players_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.match_id, table.player_id], name: "open_match_players_pkey" }),
]);

// Recorded game results (3-week build sheet, item 1.5; migration 0047): the
// scores a player of an open match typed, checked against the sport's scoring
// rules before they are saved. `games` is [[a, b], ...] with side a first (the
// side of the person who entered it); `rules` is what it was played to, kept on
// the row. status: entered (waiting for the other side), validated, disputed or
// void; validated_by says how it became validated. At most one result per game
// that isn't void. Voided, never deleted.
export const match_results = pgTable("match_results", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	open_match_id: integer().notNull(),
	sport: text().notNull(),
	discipline: text().notNull(),
	rules: jsonb().notNull(),
	games: jsonb().notNull(),
	games_a: smallint().notNull(),
	games_b: smallint().notNull(),
	winner: text().notNull(),
	played_on: date({ mode: 'string' }).notNull(),
	status: text().default('entered').notNull(),
	confirmation_required: boolean().notNull(),
	validated_by: text(),
	validated_at: timestamp({ withTimezone: true, mode: 'string' }),
	entered_by: integer().notNull(),
	entered_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	confirmed_by: integer(),
	confirmed_at: timestamp({ withTimezone: true, mode: 'string' }),
	disputed_by: integer(),
	disputed_at: timestamp({ withTimezone: true, mode: 'string' }),
	dispute_note: text(),
	resolved_by: integer(),
	resolved_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("match_results_one_live_idx").using("btree", table.tenant_id.asc().nullsLast(), table.open_match_id.asc().nullsLast()).where(sql`(status <> 'void'::text)`),
	index("match_results_entered_by_idx").using("btree", table.entered_by.asc().nullsLast()),
	index("match_results_confirmed_by_idx").using("btree", table.confirmed_by.asc().nullsLast()),
	index("match_results_disputed_by_idx").using("btree", table.disputed_by.asc().nullsLast()),
	index("match_results_resolved_by_idx").using("btree", table.resolved_by.asc().nullsLast()),
	index("match_results_tenant_status_idx").using("btree", table.tenant_id.asc().nullsLast(), table.status.asc().nullsLast(), table.entered_at.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "match_results_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.open_match_id], foreignColumns: [open_matches.tenant_id, open_matches.id], name: "match_results_match_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.entered_by], foreignColumns: [players.id], name: "match_results_entered_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.confirmed_by], foreignColumns: [players.id], name: "match_results_confirmed_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.disputed_by], foreignColumns: [players.id], name: "match_results_disputed_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.resolved_by], foreignColumns: [players.id], name: "match_results_resolved_by_fkey" }).onDelete("restrict"),
	unique("match_results_tenant_id_id_key").on(table.tenant_id, table.id),
	check("match_results_discipline_check", sql`discipline = ANY (ARRAY['singles'::text, 'doubles'::text])`),
	check("match_results_status_check", sql`status = ANY (ARRAY['entered'::text, 'validated'::text, 'disputed'::text, 'void'::text])`),
	check("match_results_winner_check", sql`winner = ANY (ARRAY['a'::text, 'b'::text])`),
	check("match_results_validated_by_check", sql`(validated_by IS NULL) OR (validated_by = ANY (ARRAY['rules'::text, 'confirmed'::text, 'admin'::text]))`),
	check("match_results_games_check", sql`(jsonb_typeof(games) = 'array'::text) AND ((jsonb_array_length(games) >= 1) AND (jsonb_array_length(games) <= 5))`),
	check("match_results_rules_check", sql`jsonb_typeof(rules) = 'object'::text`),
	check("match_results_games_won_check", sql`(games_a BETWEEN 0 AND 3) AND (games_b BETWEEN 0 AND 3)`),
	check("match_results_note_check", sql`(dispute_note IS NULL) OR ((char_length(dispute_note) >= 1) AND (char_length(dispute_note) <= 300))`),
	check("match_results_validated_check", sql`((status = 'validated'::text) = (validated_by IS NOT NULL)) OR (status = 'void'::text)`),
]);

// Who played on each side of a recorded result; side a is the side of the person who entered it.
export const match_result_players = pgTable("match_result_players", {
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	result_id: integer().notNull(),
	player_id: integer().notNull(),
	side: text().notNull(),
}, (table) => [
	index("match_result_players_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "match_result_players_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.result_id], foreignColumns: [match_results.tenant_id, match_results.id], name: "match_result_players_result_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "match_result_players_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.result_id, table.player_id], name: "match_result_players_pkey" }),
	check("match_result_players_side_check", sql`side = ANY (ARRAY['a'::text, 'b'::text])`),
]);

// Rotating-partner social nights (3-week build sheet, item 2.3; migration 0057;
// module `round-robin`). event -> rounds -> matches -> side scores -> standings:
// the standings are never stored, they are worked out from the scores. `format`
// says which generator planned the night (americano; mexicano in item 2.6;
// king_of_court in item 2.7, migration 0059).
// status: draft (being set up), live (a round has started), finished or cancelled.
// Never deleted. Social results never move ratings.
export const rotation_events = pgTable("rotation_events", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	format: text().default('americano').notNull(),
	title: text().notNull(),
	played_on: date({ mode: 'string' }).notNull(),
	courts: smallint().notNull(),
	points_per_match: smallint().notNull(),
	rounds_planned: smallint().notNull(),
	seed: integer().notNull(),
	status: text().default('draft').notNull(),
	created_by: integer().notNull(),
	started_at: timestamp({ withTimezone: true, mode: 'string' }),
	finished_at: timestamp({ withTimezone: true, mode: 'string' }),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("rotation_events_created_by_idx").using("btree", table.created_by.asc().nullsLast()),
	index("rotation_events_tenant_status_idx").using("btree", table.tenant_id.asc().nullsLast(), table.status.asc().nullsLast(), table.played_on.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "rotation_events_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.created_by], foreignColumns: [players.id], name: "rotation_events_created_by_fkey" }).onDelete("restrict"),
	unique("rotation_events_tenant_id_id_key").on(table.tenant_id, table.id),
	check("rotation_events_format_check", sql`format IN ('americano', 'mexicano', 'king_of_court')`),
	check("rotation_events_status_check", sql`status IN ('draft', 'live', 'finished', 'cancelled')`),
	check("rotation_events_title_check", sql`char_length(title) BETWEEN 1 AND 80`),
	check("rotation_events_courts_check", sql`courts BETWEEN 1 AND 12`),
	check("rotation_events_points_check", sql`points_per_match BETWEEN 4 AND 99`),
	check("rotation_events_rounds_check", sql`rounds_planned BETWEEN 1 AND 40`),
	check("rotation_events_finished_check", sql`(status = 'finished') = (finished_at IS NOT NULL)`),
	check("rotation_events_started_check", sql`(status IN ('live', 'finished')) = (started_at IS NOT NULL) OR status = 'cancelled'`),
]);

// Who is playing a night, in the order the admin picked them (the standings' last tie-break).
export const rotation_event_players = pgTable("rotation_event_players", {
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	event_id: integer().notNull(),
	player_id: integer().notNull(),
	seat: smallint().notNull(),
}, (table) => [
	index("rotation_event_players_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "rotation_event_players_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.event_id], foreignColumns: [rotation_events.tenant_id, rotation_events.id], name: "rotation_event_players_event_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "rotation_event_players_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.event_id, table.player_id], name: "rotation_event_players_pkey" }),
	unique("rotation_event_players_seat_key").on(table.tenant_id, table.event_id, table.seat),
	check("rotation_event_players_seat_check", sql`seat BETWEEN 0 AND 47`),
]);

// One round of a night: pending (planned), live (started: the players were told) or done (every match has a score).
export const rotation_rounds = pgTable("rotation_rounds", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	event_id: integer().notNull(),
	round_no: smallint().notNull(),
	status: text().default('pending').notNull(),
	started_at: timestamp({ withTimezone: true, mode: 'string' }),
	completed_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "rotation_rounds_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.event_id], foreignColumns: [rotation_events.tenant_id, rotation_events.id], name: "rotation_rounds_event_in_club_fkey" }).onDelete("restrict"),
	unique("rotation_rounds_tenant_id_id_key").on(table.tenant_id, table.id),
	unique("rotation_rounds_round_no_key").on(table.tenant_id, table.event_id, table.round_no),
	check("rotation_rounds_round_no_check", sql`round_no BETWEEN 1 AND 40`),
	check("rotation_rounds_status_check", sql`status IN ('pending', 'live', 'done')`),
	check("rotation_rounds_started_check", sql`(status = 'pending') = (started_at IS NULL)`),
	check("rotation_rounds_completed_check", sql`(status = 'done') = (completed_at IS NOT NULL)`),
]);

// One match of a round, on a court, with the two side scores (both set or both empty; side a is the first pair listed).
export const rotation_matches = pgTable("rotation_matches", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	round_id: integer().notNull(),
	court_no: smallint().notNull(),
	score_a: smallint(),
	score_b: smallint(),
	scored_by: integer(),
	scored_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("rotation_matches_scored_by_idx").using("btree", table.scored_by.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "rotation_matches_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.round_id], foreignColumns: [rotation_rounds.tenant_id, rotation_rounds.id], name: "rotation_matches_round_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.scored_by], foreignColumns: [players.id], name: "rotation_matches_scored_by_fkey" }).onDelete("restrict"),
	unique("rotation_matches_tenant_id_id_key").on(table.tenant_id, table.id),
	unique("rotation_matches_tenant_id_id_round_key").on(table.tenant_id, table.id, table.round_id),
	unique("rotation_matches_court_key").on(table.tenant_id, table.round_id, table.court_no),
	check("rotation_matches_court_check", sql`court_no BETWEEN 1 AND 12`),
	check("rotation_matches_scores_check", sql`(score_a IS NULL) = (score_b IS NULL) AND (score_a IS NULL) = (scored_by IS NULL) AND (score_a IS NULL) = (scored_at IS NULL)`),
	check("rotation_matches_score_range_check", sql`(score_a IS NULL OR score_a BETWEEN 0 AND 99) AND (score_b IS NULL OR score_b BETWEEN 0 AND 99)`),
]);

// Who is on each side of a match; one row per person per round, so nobody is in two matches of a round.
export const rotation_match_players = pgTable("rotation_match_players", {
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	match_id: integer().notNull(),
	round_id: integer().notNull(),
	player_id: integer().notNull(),
	side: text().notNull(),
}, (table) => [
	index("rotation_match_players_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "rotation_match_players_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.match_id, table.round_id], foreignColumns: [rotation_matches.tenant_id, rotation_matches.id, rotation_matches.round_id], name: "rotation_match_players_match_in_round_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "rotation_match_players_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.match_id, table.player_id], name: "rotation_match_players_pkey" }),
	unique("rotation_match_players_one_per_round_key").on(table.tenant_id, table.round_id, table.player_id),
	check("rotation_match_players_side_check", sql`side IN ('a', 'b')`),
]);

// Who sits a round out.
export const rotation_byes = pgTable("rotation_byes", {
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	round_id: integer().notNull(),
	player_id: integer().notNull(),
}, (table) => [
	index("rotation_byes_player_id_idx").using("btree", table.player_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "rotation_byes_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.round_id], foreignColumns: [rotation_rounds.tenant_id, rotation_rounds.id], name: "rotation_byes_round_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_id], foreignColumns: [players.id], name: "rotation_byes_player_id_fkey" }).onDelete("restrict"),
	primaryKey({ columns: [table.tenant_id, table.round_id, table.player_id], name: "rotation_byes_pkey" }),
]);

// Pairs ladder (build sheet item 2.8, migration 0061; module `polls`): two members
// of a club registered as a standing pair. status: pending (the partner has not
// said yes), active (on the ladder: `position` is set, 1 is the top) or retired
// (`retired_at` set). Positions are unique among a club's active pairs, checked at
// the end of the statement so two pairs can swap in one UPDATE. Never deleted.
export const ladder_pairs = pgTable("ladder_pairs", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	player_a: integer().notNull(),
	player_b: integer().notNull(),
	name: text(),
	status: text().default('pending').notNull(),
	position: smallint(),
	created_by: integer().notNull(),
	created_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	activated_at: timestamp({ withTimezone: true, mode: 'string' }),
	retired_at: timestamp({ withTimezone: true, mode: 'string' }),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// A holiday pause (0067): paused until this instant (NULL = not paused; a pair is paused while it is ahead), and nobody may challenge the pair before `protected_until` (the grace days after a pause).
	paused_until: timestamp({ withTimezone: true, mode: 'string' }),
	protected_until: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	index("ladder_pairs_player_a_idx").using("btree", table.player_a.asc().nullsLast()),
	index("ladder_pairs_player_b_idx").using("btree", table.player_b.asc().nullsLast()),
	index("ladder_pairs_created_by_idx").using("btree", table.created_by.asc().nullsLast()),
	index("ladder_pairs_tenant_status_idx").using("btree", table.tenant_id.asc().nullsLast(), table.status.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "ladder_pairs_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_a], foreignColumns: [players.id], name: "ladder_pairs_player_a_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.player_b], foreignColumns: [players.id], name: "ladder_pairs_player_b_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.created_by], foreignColumns: [players.id], name: "ladder_pairs_created_by_fkey" }).onDelete("restrict"),
	unique("ladder_pairs_tenant_id_id_key").on(table.tenant_id, table.id),
	// DEFERRABLE INITIALLY DEFERRED in the migration (checked at the end of a statement, so two pairs can swap in one UPDATE); the builder cannot say so.
	unique("ladder_pairs_position_key").on(table.tenant_id, table.position),
	check("ladder_pairs_players_check", sql`player_a < player_b`),
	check("ladder_pairs_creator_check", sql`created_by IN (player_a, player_b)`),
	check("ladder_pairs_status_check", sql`status IN ('pending', 'active', 'retired')`),
	check("ladder_pairs_name_check", sql`name IS NULL OR char_length(name) BETWEEN 1 AND 40`),
	check("ladder_pairs_position_check", sql`position IS NULL OR position BETWEEN 1 AND 200`),
	check("ladder_pairs_position_status_check", sql`(status = 'active') = (position IS NOT NULL)`),
	check("ladder_pairs_retired_check", sql`(status = 'retired') = (retired_at IS NOT NULL)`),
	check("ladder_pairs_activated_check", sql`status <> 'active' OR activated_at IS NOT NULL`),
]);

// A challenge from one pair to a pair up to three places above (build sheet item 2.8,
// migration 0061). Accepted: it has an open game (`open_match_id`) whose validated
// result settles it (the winner, whether the pairs swapped, the bonus ladder points).
// A pair is in at most one open (pending or accepted) challenge as challenger and one as defender.
// Never deleted.
export const ladder_challenges = pgTable("ladder_challenges", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	challenger_pair_id: integer().notNull(),
	defender_pair_id: integer().notNull(),
	challenger_position: smallint().notNull(),
	defender_position: smallint().notNull(),
	status: text().default('pending').notNull(),
	issued_by: integer().notNull(),
	issued_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	respond_by: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	responded_by: integer(),
	responded_at: timestamp({ withTimezone: true, mode: 'string' }),
	open_match_id: integer(),
	play_by: timestamp({ withTimezone: true, mode: 'string' }),
	settled_at: timestamp({ withTimezone: true, mode: 'string' }),
	winner_pair_id: integer(),
	forfeit: boolean().default(false).notNull(),
	swapped: boolean().default(false).notNull(),
	bonus: smallint().default(0).notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// The "about 2 days left" reminders, each sent once (0066): when the defender pair was told to answer, when both pairs were told to play.
	reminded_at: timestamp({ withTimezone: true, mode: 'string' }),
	play_reminded_at: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("ladder_challenges_open_challenger_key").using("btree", table.tenant_id.asc().nullsLast(), table.challenger_pair_id.asc().nullsLast()).where(sql`(status = ANY (ARRAY['pending'::text, 'accepted'::text]))`),
	uniqueIndex("ladder_challenges_open_defender_key").using("btree", table.tenant_id.asc().nullsLast(), table.defender_pair_id.asc().nullsLast()).where(sql`(status = ANY (ARRAY['pending'::text, 'accepted'::text]))`),
	uniqueIndex("ladder_challenges_open_match_key").using("btree", table.tenant_id.asc().nullsLast(), table.open_match_id.asc().nullsLast()).where(sql`(open_match_id IS NOT NULL)`),
	index("ladder_challenges_challenger_idx").using("btree", table.tenant_id.asc().nullsLast(), table.challenger_pair_id.asc().nullsLast()),
	index("ladder_challenges_defender_idx").using("btree", table.tenant_id.asc().nullsLast(), table.defender_pair_id.asc().nullsLast()),
	index("ladder_challenges_winner_idx").using("btree", table.tenant_id.asc().nullsLast(), table.winner_pair_id.asc().nullsLast()),
	index("ladder_challenges_open_match_idx").using("btree", table.tenant_id.asc().nullsLast(), table.open_match_id.asc().nullsLast()),
	index("ladder_challenges_issued_by_idx").using("btree", table.issued_by.asc().nullsLast()),
	index("ladder_challenges_responded_by_idx").using("btree", table.responded_by.asc().nullsLast()),
	index("ladder_challenges_due_idx").using("btree", table.tenant_id.asc().nullsLast(), table.status.asc().nullsLast(), table.respond_by.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "ladder_challenges_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.challenger_pair_id], foreignColumns: [ladder_pairs.tenant_id, ladder_pairs.id], name: "ladder_challenges_challenger_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.defender_pair_id], foreignColumns: [ladder_pairs.tenant_id, ladder_pairs.id], name: "ladder_challenges_defender_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.winner_pair_id], foreignColumns: [ladder_pairs.tenant_id, ladder_pairs.id], name: "ladder_challenges_winner_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.open_match_id], foreignColumns: [open_matches.tenant_id, open_matches.id], name: "ladder_challenges_match_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.issued_by], foreignColumns: [players.id], name: "ladder_challenges_issued_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.responded_by], foreignColumns: [players.id], name: "ladder_challenges_responded_by_fkey" }).onDelete("restrict"),
	unique("ladder_challenges_tenant_id_id_key").on(table.tenant_id, table.id),
	check("ladder_challenges_status_check", sql`status IN ('pending', 'accepted', 'declined', 'lapsed', 'played', 'expired', 'cancelled')`),
	check("ladder_challenges_pairs_check", sql`challenger_pair_id <> defender_pair_id`),
	check("ladder_challenges_positions_check", sql`challenger_position BETWEEN 1 AND 200 AND defender_position BETWEEN 1 AND 200 AND defender_position < challenger_position`),
	check("ladder_challenges_bonus_check", sql`bonus BETWEEN 0 AND 1000`),
	check("ladder_challenges_settled_check", sql`(status IN ('pending', 'accepted')) = (settled_at IS NULL)`),
	check("ladder_challenges_game_check", sql`(open_match_id IS NULL) = (play_by IS NULL)`),
	check("ladder_challenges_accepted_check", sql`status <> 'accepted' OR (open_match_id IS NOT NULL AND responded_at IS NOT NULL)`),
	check("ladder_challenges_pending_check", sql`status <> 'pending' OR (open_match_id IS NULL AND responded_at IS NULL)`),
	check("ladder_challenges_winner_check", sql`winner_pair_id IS NULL OR winner_pair_id IN (challenger_pair_id, defender_pair_id)`),
	check("ladder_challenges_played_check", sql`CASE status WHEN 'played' THEN winner_pair_id IS NOT NULL AND NOT forfeit WHEN 'lapsed' THEN (forfeit AND winner_pair_id = challenger_pair_id) OR (NOT forfeit AND winner_pair_id IS NULL) ELSE winner_pair_id IS NULL AND NOT forfeit END`),
	check("ladder_challenges_forfeit_check", sql`NOT forfeit OR (status = 'lapsed' AND swapped AND bonus = 0)`),
]);

// One holiday pause of a pair (0067): the history the "twice in 12 months" rule counts, and the open one
// (`ended_at` NULL, at most one per pair). `ended_by` is the player who ended it early; NULL when it ran out.
export const ladder_pauses = pgTable("ladder_pauses", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	pair_id: integer().notNull(),
	started_by: integer().notNull(),
	started_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	until_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
	ended_at: timestamp({ withTimezone: true, mode: 'string' }),
	ended_by: integer(),
	cancelled_challenges: smallint().default(0).notNull(),
}, (table) => [
	uniqueIndex("ladder_pauses_open_key").using("btree", table.tenant_id.asc().nullsLast(), table.pair_id.asc().nullsLast()).where(sql`(ended_at IS NULL)`),
	index("ladder_pauses_pair_idx").using("btree", table.tenant_id.asc().nullsLast(), table.pair_id.asc().nullsLast(), table.started_at.asc().nullsLast()),
	index("ladder_pauses_started_by_idx").using("btree", table.started_by.asc().nullsLast()),
	index("ladder_pauses_ended_by_idx").using("btree", table.ended_by.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "ladder_pauses_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.pair_id], foreignColumns: [ladder_pairs.tenant_id, ladder_pairs.id], name: "ladder_pauses_pair_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.started_by], foreignColumns: [players.id], name: "ladder_pauses_started_by_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.ended_by], foreignColumns: [players.id], name: "ladder_pauses_ended_by_fkey" }).onDelete("restrict"),
	check("ladder_pauses_length_check", sql`until_at > started_at AND until_at <= started_at + interval '21 days'`),
	check("ladder_pauses_ended_check", sql`ended_at IS NULL OR ended_at >= started_at`),
	check("ladder_pauses_cancelled_check", sql`cancelled_challenges BETWEEN 0 AND 2`),
]);

// A club's ended season (0067): when, and by which admin. A pair's ladder points are the bonuses of the challenges
// settled after the club's latest season ended. A record: written once, never changed or deleted.
export const ladder_seasons = pgTable("ladder_seasons", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	ended_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	ended_by: integer().notNull(),
}, (table) => [
	index("ladder_seasons_club_idx").using("btree", table.tenant_id.asc().nullsLast(), table.ended_at.desc().nullsFirst()),
	index("ladder_seasons_ended_by_idx").using("btree", table.ended_by.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "ladder_seasons_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.ended_by], foreignColumns: [players.id], name: "ladder_seasons_ended_by_fkey" }).onDelete("restrict"),
	unique("ladder_seasons_tenant_id_id_key").on(table.tenant_id, table.id),
]);

// A season's final table (0067): each active pair's position and ladder points at the moment it ended. Never changed.
export const ladder_season_results = pgTable("ladder_season_results", {
	id: serial().primaryKey().notNull(),
	tenant_id: integer().default(sql`COALESCE(app_tenant_id(), 1)`).notNull(),
	season_id: integer().notNull(),
	pair_id: integer().notNull(),
	position: smallint().notNull(),
	points: integer().notNull(),
}, (table) => [
	index("ladder_season_results_pair_idx").using("btree", table.tenant_id.asc().nullsLast(), table.pair_id.asc().nullsLast()),
	foreignKey({ columns: [table.tenant_id], foreignColumns: [tenants.id], name: "ladder_season_results_tenant_id_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.season_id], foreignColumns: [ladder_seasons.tenant_id, ladder_seasons.id], name: "ladder_season_results_season_in_club_fkey" }).onDelete("restrict"),
	foreignKey({ columns: [table.tenant_id, table.pair_id], foreignColumns: [ladder_pairs.tenant_id, ladder_pairs.id], name: "ladder_season_results_pair_in_club_fkey" }).onDelete("restrict"),
	unique("ladder_season_results_pair_key").on(table.tenant_id, table.season_id, table.pair_id),
	unique("ladder_season_results_position_key").on(table.tenant_id, table.season_id, table.position),
	check("ladder_season_results_position_check", sql`position BETWEEN 1 AND 200`),
	check("ladder_season_results_points_check", sql`points >= 0`),
]);

// Link previews (build sheet C8c; 0064): a platform cache of public web pages' titles and site names, keyed by the link
// in its normalised form. It names no person, post or club (which post shows a link is social_posts.link_preview).
// `failed` rows are negative cache entries (a shorter expiry); expired rows are deleted by the app now and then.
export const link_previews = pgTable("link_previews", {
	url_key: text().primaryKey().notNull(),
	status: text().notNull(),
	title: text(),
	site_name: text(),
	fetched_at: timestamp({ withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expires_at: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
}, (table) => [
	index("link_previews_expires_idx").using("btree", table.expires_at.asc().nullsLast()),
	check("link_previews_url_key_check", sql`(url_key ~ '^https://'::text) AND (char_length(url_key) <= 2048)`),
	check("link_previews_status_check", sql`status = ANY (ARRAY['ok'::text, 'failed'::text])`),
	check("link_previews_ok_has_title_check", sql`(status <> 'ok'::text) OR (title IS NOT NULL)`),
	check("link_previews_title_check", sql`(title IS NULL) OR ((char_length(title) >= 1) AND (char_length(title) <= 200))`),
	check("link_previews_site_name_check", sql`(site_name IS NULL) OR ((char_length(site_name) >= 1) AND (char_length(site_name) <= 60))`),
]);
