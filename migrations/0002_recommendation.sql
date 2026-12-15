-- How strongly a place was recommended to us: 1 heard of it, 4 must go.
-- It orders the places still to try.
ALTER TABLE places ADD COLUMN recommendation INTEGER CHECK (recommendation BETWEEN 1 AND 4);
