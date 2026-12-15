-- Everyone who reviews or signs in. Without an email, a person is only a name on reviews and can't sign in.
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  email_key TEXT UNIQUE, -- normalised, see emailKey()
  google_sub TEXT UNIQUE,
  picture TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  removed_at TEXT
);

-- Website sign-ins ('web') and personal keys for assistants ('key'). Only hashes are stored.
CREATE TABLE tokens (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('web', 'key')),
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT
);
CREATE INDEX tokens_person ON tokens(person_id);

-- Deleting marks a row with deleted_at, so everything can be restored.
CREATE TABLE places (
  id TEXT PRIMARY KEY, -- readable, used in the address: /place/<id>
  name TEXT NOT NULL,
  alternate_name TEXT,
  description TEXT,
  address TEXT,
  city TEXT,
  lat REAL,
  lng REAL,
  map_url TEXT,
  website TEXT,
  menu_url TEXT,
  reservations_url TEXT,
  phone TEXT,
  hours TEXT,
  price INTEGER CHECK (price BETWEEN 1 AND 4),
  styles TEXT NOT NULL DEFAULT '[]', -- JSON lists of text
  dietary TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  closed INTEGER NOT NULL DEFAULT 0,
  cover_photo_id TEXT,
  created_by TEXT REFERENCES people(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE visits (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  notes TEXT,
  dishes TEXT NOT NULL DEFAULT '[]', -- JSON: [{ name, notes? }]
  created_by TEXT REFERENCES people(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX visits_place ON visits(place_id, date);

CREATE TABLE reviews (
  id TEXT PRIMARY KEY,
  visit_id TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id),
  notes TEXT,
  scores TEXT NOT NULL DEFAULT '{}', -- JSON: { broth: 1-10, ... }, only the ones given
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (visit_id, person_id)
);

-- The files are in R2 under photos/<id>/. With a visit_id the photo belongs to that visit, otherwise to the place.
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  visit_id TEXT REFERENCES visits(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  has_thumb INTEGER NOT NULL DEFAULT 0,
  caption TEXT,
  created_by TEXT REFERENCES people(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX photos_place ON photos(place_id);

-- Who changed what, newest first on the Activity page.
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  person_id TEXT REFERENCES people(id),
  via TEXT NOT NULL CHECK (via IN ('site', 'assistant')),
  did TEXT NOT NULL, -- a sentence without the person: "added Torii"
  target_type TEXT, -- 'place', 'visit' or 'photo' when it can be opened or restored
  target_id TEXT,
  place_id TEXT,
  deleted INTEGER NOT NULL DEFAULT 0
);
