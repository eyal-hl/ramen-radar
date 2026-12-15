-- Let a place be marked "avoid": recommendation 0. SQLite can't change a CHECK
-- in place, so the column is swapped for one that allows 0 to 4.
ALTER TABLE places ADD COLUMN recommendation_new INTEGER CHECK (recommendation_new BETWEEN 0 AND 4);
UPDATE places SET recommendation_new = recommendation;
ALTER TABLE places DROP COLUMN recommendation;
ALTER TABLE places RENAME COLUMN recommendation_new TO recommendation;
