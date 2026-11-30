-- Symbology AI service: who has signed in, and how many designs each account and each
-- household has used per UTC day. Households are keyed hashes of the address, never the
-- address itself. Apply with: npx wrangler d1 execute symbology-ai --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,          -- 'github:123' or 'google:456'
  name TEXT NOT NULL,           -- login or display name, shown back to the visitor
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,            -- UTC date, 2026-11-30
  subject TEXT NOT NULL,        -- 'user:github:123' or 'ip:<keyed hash>'
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, subject)
);

-- Old days can go: nothing reads them.
-- DELETE FROM usage WHERE day < date('now', '-7 days');
