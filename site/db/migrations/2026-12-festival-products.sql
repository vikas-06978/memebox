-- MemeBox: prices and approval for the festival ("season") bundles.
-- Run once:
--   npx wrangler d1 execute memebox-feedback --remote --file=db/migrations/2026-12-festival-products.sql
--
-- The live database already has this table and its rows: the code that created it was deployed
-- from a container that no longer exists (site/src/snapshots/README.md). This file is here so a
-- fresh database has it too, and so the columns are written down somewhere.
--
-- INSERT OR IGNORE: running this against the live database changes nothing. Prices there stay
-- as they are, which is the point -- a price is changed with one UPDATE and no deploy.
--
-- inr and usd are in the smallest unit: paise and cents, so 4900 is Rs 49 and 249 is $2.49.
-- free_effects is left empty here. The live rows carry real values, and nothing in this
-- repository reads the column, so seeding a guess would only be a guess written down.
CREATE TABLE IF NOT EXISTS festival_products (
  festival     TEXT PRIMARY KEY,
  inr          INTEGER NOT NULL,
  usd          INTEGER NOT NULL,
  free_effects TEXT    NOT NULL DEFAULT '[]',
  approved     INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT
);

INSERT OR IGNORE INTO festival_products (festival, inr, usd, free_effects, approved, updated_at) VALUES
  ('halloween', 4900, 249, '[]', 1, '2026-12-08'),
  ('christmas', 4900, 249, '[]', 1, '2026-12-08'),
  ('new-year', 4900, 249, '[]', 1, '2026-12-08'),
  ('holi', 4900, 249, '[]', 1, '2026-12-08'),
  ('makar-sankranti', 4900, 249, '[]', 1, '2026-12-08'),
  ('vaisakhi', 4900, 249, '[]', 1, '2026-12-08'),
  ('navratri', 4900, 249, '[]', 1, '2026-12-08'),
  ('dussehra', 4900, 249, '[]', 1, '2026-12-08'),
  ('ganesh-chaturthi', 4900, 249, '[]', 1, '2026-12-08'),
  ('raksha-bandhan', 4900, 249, '[]', 1, '2026-12-08'),
  ('onam', 4900, 249, '[]', 1, '2026-12-08'),
  ('lunar-new-year', 4900, 249, '[]', 1, '2026-12-08'),
  ('eid-al-fitr', 4900, 249, '[]', 1, '2026-12-08'),
  ('eid-al-adha', 4900, 249, '[]', 1, '2026-12-08'),
  ('ramadan', 4900, 249, '[]', 1, '2026-12-08'),
  ('mid-autumn', 4900, 249, '[]', 1, '2026-12-08'),
  ('vesak', 4900, 249, '[]', 1, '2026-12-08'),
  ('hanukkah', 4900, 249, '[]', 1, '2026-12-08'),
  ('nowruz', 4900, 249, '[]', 1, '2026-12-08'),
  ('carnival', 4900, 249, '[]', 1, '2026-12-08'),
  ('easter', 4900, 249, '[]', 1, '2026-12-08'),
  ('valentines', 4900, 249, '[]', 1, '2026-12-08'),
  ('songkran', 4900, 249, '[]', 1, '2026-12-08'),
  ('pride', 4900, 249, '[]', 1, '2026-12-08'),
  ('day-of-dead', 4900, 249, '[]', 1, '2026-12-08'),
  ('thanksgiving-us', 4900, 249, '[]', 1, '2026-12-08'),
  ('kwanzaa', 4900, 249, '[]', 1, '2026-12-08'),
  ('obon', 4900, 249, '[]', 1, '2026-12-08'),
  ('chuseok', 4900, 249, '[]', 1, '2026-12-08');
