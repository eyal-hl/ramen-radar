-- Meals worth ordering at a place, as JSON: [{ name, recommendation 1-4, notes? }].
ALTER TABLE places ADD COLUMN meals TEXT NOT NULL DEFAULT '[]';
