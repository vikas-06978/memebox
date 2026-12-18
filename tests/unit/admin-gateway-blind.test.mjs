// The admin overview read only `orders`, the older manual-UPI table. Every Razorpay order,
// payment and refund counted as zero, so a site taking card payments showed "0 checkouts
// started" and "₹0 earned" while the provider's own dashboard listed plenty. These tests hold
// the overview to counting both ways of paying.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { D1 } from '../../tools/d1-sqlite.mjs';
import { loadActivity, activitySection } from '../../site/src/admin.js';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../../site/db/schema.sql', import.meta.url), 'utf8');
const today = new Date().toISOString().slice(0, 10);
const at = (h = 10) => `${today}T${String(h).padStart(2, '0')}:00:00.000Z`;

async function db() {
  const d = new D1();
  for (const stmt of schema.split(';')) if (stmt.trim()) await d.prepare(stmt).run();
  return d;
}
// A paid card order, optionally refunded by `refunded` minor units.
async function gatewayOrder(d, { id, product = 'pass_pro_30', currency = 'INR', amount = 900, status = 'fulfilled', refunded = 0 }) {
  await d.prepare(`INSERT INTO gateway_orders (id, created_at, product, currency, amount, snapshot, recovery_hash,
    gateway_id, payment_id, license_key, status, fulfilled_at, refunded_amount)
    VALUES (?, ?, ?, ?, ?, '{}', 'x', ?, ?, ?, ?, ?, ?)`)
    .bind(id, at(), product, currency, amount, 'order_' + id, 'pay_' + id, 'MBX-' + id, status, at(), refunded).run();
}

test('card checkouts appear in the overview, not just manual UPI orders', async () => {
  const d = await db();
  await gatewayOrder(d, { id: 'A1' });
  await gatewayOrder(d, { id: 'A2', status: 'pending' });
  // A pending order is started but not paid: the provider shows it, nobody paid for it.
  await d.prepare("UPDATE gateway_orders SET payment_id = NULL, fulfilled_at = NULL WHERE id = 'A2'").run();
  const a = await loadActivity(d);
  assert.equal(a.funnel.started, 2, 'both card checkouts should count as started');
  assert.equal(a.funnel.paid, 1, 'only the paid one should count as paid');
  assert.equal(a.gateway.funnel.started, 2);
});

test('card earnings show up, and a refund takes itself back out', async () => {
  const d = await db();
  await gatewayOrder(d, { id: 'B1', amount: 900 });
  await gatewayOrder(d, { id: 'B2', amount: 900, status: 'refunded', refunded: 900 });
  const a = await loadActivity(d);
  // ₹9 earned and ₹9 refunded: the dashboard should show what was kept, not what passed through.
  assert.equal(a.revenue.reduce((t, x) => t + x.n, 0), 9);
});

test('dollars are reported on their own, never added to rupees', async () => {
  const d = await db();
  await gatewayOrder(d, { id: 'C1', currency: 'USD', amount: 149 });
  await gatewayOrder(d, { id: 'C2', amount: 900 });
  const a = await loadActivity(d);
  assert.equal(a.dollars, 1.49);
  assert.equal(a.revenue.reduce((t, x) => t + x.n, 0), 9, 'dollars must not leak into the rupee total');
  const html = activitySection(a);
  assert.match(html, /\$1\.49/);
  assert.match(html, /₹9/);
});

test('a product bought both ways is one row, not two', async () => {
  const d = await db();
  await gatewayOrder(d, { id: 'D1', product: 'pass_pro_30', amount: 900 });
  await d.prepare(`INSERT INTO orders (id, created_at, product, amount_inr, status, decided_at, for_key, utr, license_key)
    VALUES ('o1', ?, 'pass_pro_30', 9, 'approved', ?, '', 'u1', 'MBX-D2')`).bind(at(), at()).run();
  const a = await loadActivity(d);
  const rows = a.byProduct.filter((r) => r.product === 'pass_pro_30');
  assert.equal(rows.length, 1, 'the product should appear once');
  assert.equal(rows[0].n, 2, 'both sales should be counted');
});

test('a fully refunded order is not counted as a sale', async () => {
  const d = await db();
  await gatewayOrder(d, { id: 'E1', product: 'pass_pro_30', amount: 900, status: 'refunded', refunded: 900 });
  await gatewayOrder(d, { id: 'E2', product: 'pass_pro_60', amount: 1500 });
  const a = await loadActivity(d);
  assert.deepEqual(a.byProduct.map((r) => r.product), ['pass_pro_60'], 'the refunded product should not be listed as selling');
  assert.equal(a.refundedOrders, 1);
  assert.match(activitySection(a), /fully refunded order/);
});

test('the licenses tab reports card earnings too, not just manual UPI', async () => {
  const { loadShop } = await import('../../site/src/shop.js');
  const d = await db();
  await gatewayOrder(d, { id: 'F1', amount: 900 });
  await gatewayOrder(d, { id: 'F2', currency: 'USD', amount: 149 });
  const shop = await loadShop(d);
  assert.equal(shop.earnedInr, 9, 'the card rupees should be in the earnings figure');
  assert.equal(shop.earnedUsd, 1.49);
  assert.equal(shop.paidOrders, 2);
});
