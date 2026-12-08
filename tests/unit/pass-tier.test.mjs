// Time is taken from the pass that was actually running.
//
// The extension says which one it is ('pro' or 'max'); the server ignored it and always took
// from Max first. Someone on a Pro pass therefore burned their Pro Max balance, which costs
// more per hour. Nobody has paid for either yet, which is the cheapest possible moment to fix it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { D1 } from '../../tools/d1-sqlite.mjs';
import { createLicense, getLicense, spendPassTime } from '../../site/src/shop.js';
import { onRequest as license } from '../../site/functions/api/license.js';

async function keyWith(db, proSeconds, maxSeconds) {
  const key = await createLicense(db, { kind: 'paid', proSeconds, maxSeconds });
  return getLicense(db, key);
}
const balances = async (db, key) => {
  const r = await getLicense(db, key);
  return { pro: Number(r.pro_seconds), max: Number(r.max_seconds) };
};

test('a Pro pass spends Pro time, leaving Pro Max untouched', async () => {
  const db = new D1(), row = await keyWith(db, 600, 600);
  await spendPassTime(db, row, 100, 'pro');
  assert.deepEqual(await balances(db, row.key), { pro: 500, max: 600 });
});

test('a Pro Max pass spends Pro Max time, leaving Pro untouched', async () => {
  const db = new D1(), row = await keyWith(db, 600, 600);
  await spendPassTime(db, row, 100, 'max');
  assert.deepEqual(await balances(db, row.key), { pro: 600, max: 500 });
});

test('an older extension that says nothing keeps the old order: Max first', async () => {
  const db = new D1(), row = await keyWith(db, 600, 60);
  await spendPassTime(db, row, 100);              // 60 from Max, the remaining 40 from Pro
  assert.deepEqual(await balances(db, row.key), { pro: 560, max: 0 });
});

test('a balance cannot be driven below zero, whatever the tier', async () => {
  const db = new D1(), row = await keyWith(db, 30, 30);
  await spendPassTime(db, row, 600, 'pro');
  assert.deepEqual(await balances(db, row.key), { pro: 0, max: 30 });
});

test('the tier the extension sends reaches the balance', async () => {
  const db = new D1(), row = await keyWith(db, 600, 600);
  const res = await license({
    request: new Request('https://memebox.site/api/license', {
      method: 'POST', headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ key: row.key, spend: 100, tier: 'pro' }),
    }),
    env: { DB: db },
  });
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.license.proSeconds, 500);
  assert.equal(body.license.maxSeconds, 600, 'a Pro pass took Pro Max time');
});

test('a tier that is not one of the two is treated as not said', async () => {
  const db = new D1(), row = await keyWith(db, 600, 60);
  await spendPassTime(db, row, 100, 'free');      // junk: fall back to Max first, never crash
  assert.deepEqual(await balances(db, row.key), { pro: 560, max: 0 });
});
