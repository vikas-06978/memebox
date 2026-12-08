// PURCHASES_ENABLED=off closes the shop.
//
// It used to be reported to the page and nothing more, so the buttons went away while the
// endpoint behind them kept taking orders: anyone posting straight to /api/checkout could buy
// from a shop that was supposed to be shut. These tests hold the switch to what it claims.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { D1 } from '../../tools/d1-sqlite.mjs';
import { onRequest as checkout } from '../../site/functions/api/checkout.js';
import { onRequest as config } from '../../site/functions/api/config.js';
import { purchasesOn } from '../../site/src/seasons.js';

const base = {
  RAZORPAY_MODE: 'live', RAZORPAY_KEY_ID: 'rzp_live_fixture',
  RAZORPAY_KEY_SECRET: 'fixture-only', RAZORPAY_WEBHOOK_SECRET: 'webhook-fixture',
};
const env = (extra = {}) => ({ DB: new D1(), ...base, ...extra });
const post = (env, body) => checkout({
  request: new Request('https://memebox.site/api/checkout', { method: 'POST', body: JSON.stringify(body) }),
  env,
});

test('the shop is open unless it is explicitly switched off', () => {
  assert.equal(purchasesOn({}), true);
  assert.equal(purchasesOn({ PURCHASES_ENABLED: 'on' }), true);
  assert.equal(purchasesOn({ PURCHASES_ENABLED: 'off' }), false);
});

test('with purchases off, the endpoint refuses to start one', async () => {
  const r = await post(env({ PURCHASES_ENABLED: 'off' }), { action: 'create', product: 'pass_pro_60' });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).ok, false);
});

test('someone who already paid can still reach their key while the shop is shut', async () => {
  // 'status' and 'confirm' must not be caught by the switch: the money is already gone.
  const e = env({ PURCHASES_ENABLED: 'off' });
  for (const action of ['status', 'confirm']) {
    const r = await post(e, { action, orderId: 'MBAAAAAAAAA1', recoveryToken: 'a'.repeat(64) });
    // Refused for not being a real order, never for the shop being closed.
    assert.notEqual(r.status, 503, `${action} was shut out by the purchases switch`);
    assert.doesNotMatch((await r.json()).error || '', /closed/i, `${action} blamed the switch`);
  }
});

test('the page is told the same thing the endpoint enforces', async () => {
  const answer = async (extra) => (await (await config({ request: new Request('https://x/api/config'), env: env(extra) })).json()).checkout;
  assert.equal((await answer({})).purchasesEnabled, true);
  assert.equal((await answer({ PURCHASES_ENABLED: 'off' })).purchasesEnabled, false);
});
