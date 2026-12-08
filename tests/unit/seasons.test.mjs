// Seasonal content is a recording of what the live site served, with two things read live.
//
// The recording keeps installed extensions working (site/src/snapshots/README.md). What must
// NOT come from it is price and approval: those are in the festival_products table so that
// changing what a festival costs is one UPDATE and no deployment. These tests hold that line,
// because a frozen price nobody can change is the whole trap this is meant to avoid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { D1 } from '../../tools/d1-sqlite.mjs';
import { seasonsAnswer, seasonalProducts, scheduleAnswer } from '../../site/src/seasons.js';

const priced = async (festival, inr, usd, approved = 1) => {
  const db = new D1();
  await db.prepare('INSERT INTO festival_products (festival, inr, usd, approved) VALUES (?, ?, ?, ?)')
    .bind(festival, inr, usd, approved).run();
  return db;
};
const bundleOf = (answer, festival) => answer.festivalBundles.find((b) => b.festival === festival);

test('a price changed in the database is what the extension is told', async () => {
  const db = await priced('halloween', 9900, 499);     // paise and cents
  const halloween = bundleOf(await seasonsAnswer({ DB: db }), 'halloween');
  assert.equal(halloween.inr, 99);
  assert.equal(halloween.usd, 4.99);
  // ...and what the buy page lists.
  const products = await seasonalProducts({ DB: db });
  assert.equal(products['season_week-halloween'].inr, 99);
  assert.equal(products['season_week-halloween'].usd, 4.99);
});

test('a festival that is not approved is not offered for sale', async () => {
  const db = await priced('holi', 4900, 249, 0);
  const products = await seasonalProducts({ DB: db });
  assert.equal(products['season_week-holi'], undefined, 'an unapproved festival was still on sale');
  // It still appears in the catalogue, marked as a draft, rather than vanishing mid-season.
  assert.equal(bundleOf(await seasonsAnswer({ DB: db }), 'holi').status, 'draft');
});

test('festivals with no row keep what the recording says', async () => {
  const db = await priced('halloween', 9900, 499);
  const christmas = bundleOf(await seasonsAnswer({ DB: db }), 'christmas');
  assert.equal(christmas.inr, 49);
  assert.equal(christmas.usd, 2.49);
});

test('a missing table is not an outage', async () => {
  // Nothing has run the migration yet: the answer still has to be served.
  const db = new D1();
  await db.prepare('DROP TABLE IF EXISTS festival_products').run();
  const answer = await seasonsAnswer({ DB: db });
  assert.equal(answer.ok, true);
  assert.equal(answer.festivalBundles.length, 29);
  assert.equal(Object.keys(await seasonalProducts({ DB: db })).length, 30);
  assert.equal((await seasonsAnswer({})).ok, true);        // and with no database at all
});

test('one caller cannot change what the next one is served', async () => {
  const first = await seasonsAnswer({});
  first.festivalBundles.length = 0;
  first.featured.length = 0;
  assert.equal((await seasonsAnswer({})).festivalBundles.length, 29);
  const schedule = scheduleAnswer();
  schedule.calendar.length = 0;
  assert.ok(scheduleAnswer().calendar.length > 0);
});
