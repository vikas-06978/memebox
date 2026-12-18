// Automated traffic was opening live orders on a half-hourly schedule and never paying them:
// 48 a day against a shared cap of 50. The next real buyer would have been told to try tomorrow.
// These tests hold the per-caller allowance that stops one source from spending the shared cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { D1 } from '../../tools/d1-sqlite.mjs';
import { onRequest as checkout } from '../../site/functions/api/checkout.js';

const env = () => ({
  DB: new D1(), RAZORPAY_MODE: 'live', RAZORPAY_KEY_ID: 'rzp_live_fixture',
  RAZORPAY_KEY_SECRET: 'fixture-only', RAZORPAY_WEBHOOK_SECRET: 'webhook-fixture',
});

// Counts the orders that actually reached the payment provider, so a refusal that never got
// that far is visible as a call that did not happen.
function stubProvider() {
  const original = globalThis.fetch;
  const state = { calls: 0, restore: () => { globalThis.fetch = original; } };
  globalThis.fetch = async (_url, options) => {
    state.calls += 1;
    const body = JSON.parse(options.body);
    return Response.json({ id: 'order_' + crypto.randomUUID().replaceAll('-', ''), amount: body.amount, currency: body.currency });
  };
  return state;
}

const create = (e, ip) => checkout({
  request: new Request('https://memebox.site/api/checkout', {
    method: 'POST', headers: { 'CF-Connecting-IP': ip }, body: JSON.stringify({ action: 'create', product: 'pass_pro_30' }),
  }),
  env: e,
});

test('one caller may start ten checkouts a day, and is refused the eleventh', async () => {
  const e = env(), provider = stubProvider();
  try {
    for (let i = 1; i <= 10; i += 1) {
      const r = await create(e, '203.0.113.7');
      assert.equal(r.status, 200, `order ${i} was refused`);
    }
    const r = await create(e, '203.0.113.7');
    assert.equal(r.status, 429);
    assert.match((await r.json()).error, /from here/i);
  } finally { provider.restore(); }
});

test('a refused caller never spends from the shared daily cap', async () => {
  const e = env(), provider = stubProvider();
  try {
    for (let i = 0; i < 10; i += 1) await create(e, '203.0.113.7');
    for (let i = 0; i < 25; i += 1) await create(e, '203.0.113.7');
    // Only the ten allowed ones reached the provider; the flood behind them cost nothing.
    assert.equal(provider.calls, 10);
  } finally { provider.restore(); }
});

test('one flooded address does not shut the shop for everybody else', async () => {
  const e = env(), provider = stubProvider();
  try {
    for (let i = 0; i < 40; i += 1) await create(e, '203.0.113.7');
    // A real buyer arriving after the flood still gets a checkout.
    const r = await create(e, '198.51.100.22');
    assert.equal(r.status, 200);
  } finally { provider.restore(); }
});
