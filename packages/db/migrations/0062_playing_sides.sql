-- How you play, preferred side: two more answers, "front" and "back" (the app now lists Left, Right, Front, Back, Any;
-- "either" stays the stored word for Any, so no row changes). Only the CHECK is rewritten: it accepts the old three
-- and the two new ones, so every existing row still passes. Locks: ACCESS EXCLUSIVE on player_sport_profiles for the
-- moment the constraint is validated (a table of one row per person and sport); the runner's lock_timeout of 3 s makes
-- it give up, changing nothing, if a long query holds it.
--
-- To undo (before anyone picks Front or Back): the same two statements with the old list ('left', 'right', 'either').
ALTER TABLE player_sport_profiles DROP CONSTRAINT player_sport_profiles_side_check;
--> statement-breakpoint
ALTER TABLE player_sport_profiles ADD CONSTRAINT player_sport_profiles_side_check CHECK (side IS NULL OR side IN ('left', 'right', 'front', 'back', 'either'));
