// What this repository answers must match what the live site answers.
//
// The live code was never pushed and is gone, so the only description of it we have is what
// it served. tests/fixtures/live-api-config-2026-12-08.json is that answer, fetched from
// memebox.site. Every installed MemeBox 2.0.0 reads it, so a difference here is a difference
// in what 107 people's extensions get.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { onRequest as config } from '../../site/functions/api/config.js';
import { seasonsAnswer, scheduleAnswer } from '../../site/src/seasons.js';

const live = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/live-api-config-2026-12-08.json'), 'utf8'));

// The live site runs Razorpay in live mode with dollars on; match that to compare like with like.
const env = () => ({
  TURNSTILE_SITE_KEY: live.turnstileSiteKey,
  RAZORPAY_MODE: 'live', RAZORPAY_KEY_ID: 'rzp_live_fixture',
  RAZORPAY_KEY_SECRET: 'fixture-only', RAZORPAY_WEBHOOK_SECRET: 'webhook-fixture',
  RAZORPAY_INTERNATIONAL: 'on',
});
const ours = async () => (await config({ request: new Request('https://memebox.site/api/config'), env: env() })).json();

test('/api/config answers the same shape the live site answers', async () => {
  assert.deepEqual(Object.keys(await ours()), Object.keys(live));
});

test('every product the live site sells exists here, at the same price', async () => {
  const mine = (await ours()).products;
  for (const [id, p] of Object.entries(live.products)) {
    assert.ok(mine[id], `live sells ${id} and this repository does not`);
    assert.equal(mine[id].inr, p.inr, `${id} rupees`);
    assert.equal(mine[id].usd, p.usd, `${id} dollars`);
  }
});

test('the seasonal entries match the live ones exactly', async () => {
  assert.deepEqual((await ours()).seasonalProducts, live.seasonalProducts);
});

test('checkout reports the real mode, and says whether buying is open', async () => {
  const mine = (await ours()).checkout;
  assert.deepEqual(Object.keys(mine), Object.keys(live.checkout));
  assert.equal(mine.provider, 'razorpay');
  assert.equal(mine.mode, 'live');            // never the word "test" over a live payment
  assert.deepEqual(mine.currencies, ['INR', 'USD']);
  assert.equal(mine.purchasesEnabled, true);
  // The one switch that closes the shop without a deploy.
  const off = (await (await config({ request: new Request('https://x/api/config'), env: { ...env(), PURCHASES_ENABLED: 'off' } })).json()).checkout;
  assert.equal(off.purchasesEnabled, false);
});

test('the two endpoints installed extensions call answer, and keep their shape', async () => {
  const seasons = await seasonsAnswer({});
  assert.equal(seasons.ok, true);
  assert.equal(seasons.featured.length, 144);
  assert.equal(seasons.festivalBundles.length, 29);
  const schedule = scheduleAnswer();
  assert.equal(schedule.ok, true);
  assert.ok(schedule.calendar.length > 0);
  // The answers are copies: a caller must not be able to change what the next one gets.
  seasons.featured.length = 0;
  assert.equal((await seasonsAnswer({})).featured.length, 144);
});
