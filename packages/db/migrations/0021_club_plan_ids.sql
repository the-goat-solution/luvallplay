-- Track A step A2, the schema part (build plan §6.2.4; audit C4): two
-- places where the schema itself named Three Wolves' plans and day.
--
-- 1. pricing_plans.plan_id could only be one of Three Wolves' five plan ids
--    (casual, fridayMonthly, fridayQuarterly, wednesdayMonthly,
--    wednesdayQuarterly). Another club's plans ("tuesdayMonthly",
--    "adult-term") were refused by the database. The check now asks for a
--    well-formed id instead: a lower-case letter, then letters, digits or
--    hyphens. Every existing id passes it, so nothing is rewritten.
-- 2. memberships.day defaulted to 'friday': a membership written without a
--    day silently became a Friday one, which is Three Wolves' day, not every
--    club's. The default goes; every insert in the app names the day already
--    (lib/db.ts), so nothing the app writes changes.
--
-- Relaxing only: no row is changed, no column added or removed, and the
-- running version works the same before and after (it never relies on
-- either). Rollback at the bottom.
ALTER TABLE pricing_plans DROP CONSTRAINT pricing_plans_plan_id_check;
ALTER TABLE pricing_plans ADD CONSTRAINT pricing_plans_plan_id_check CHECK (plan_id ~ '^[a-z][A-Za-z0-9-]*$');
ALTER TABLE memberships ALTER COLUMN day DROP DEFAULT;

-- Rollback (only while every plan id is one of the five, and nothing relies
-- on a membership without a day):
--   ALTER TABLE pricing_plans DROP CONSTRAINT pricing_plans_plan_id_check;
--   ALTER TABLE pricing_plans ADD CONSTRAINT pricing_plans_plan_id_check CHECK (plan_id = ANY (ARRAY['casual'::text, 'fridayMonthly'::text, 'fridayQuarterly'::text, 'wednesdayMonthly'::text, 'wednesdayQuarterly'::text]));
--   ALTER TABLE memberships ALTER COLUMN day SET DEFAULT 'friday';
