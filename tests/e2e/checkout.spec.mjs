import { test as base, expect } from '@playwright/test';
import { startSite } from '../../tools/site-dev.mjs';
import { hmacHex } from '../../site/src/security.js';
import { fulfillCaptured } from '../../site/src/gateway.js';

const test = base.extend({
  site: async ({}, use) => {
    const original = globalThis.fetch;
    const env = { RAZORPAY_MODE: 'test', RAZORPAY_KEY_ID: 'rzp_test_browser', RAZORPAY_KEY_SECRET: 'browser-fixture', RAZORPAY_WEBHOOK_SECRET: 'webhook-fixture', RAZORPAY_TEST_INTERNATIONAL: 'on' };
    let n = 0; const orders = new Map();
    globalThis.fetch = async (url, options) => {
      if (String(url) === 'https://api.razorpay.com/v1/orders') {
        const body = JSON.parse(options.body), id = 'order_fixture' + (++n);
        orders.set(id, body); return Response.json({ id, amount: body.amount, currency: body.currency });
      }
      if (String(url).startsWith('https://api.razorpay.com/v1/payments/pay_fixture')) {
        const id = String(url).split('/').pop(), orderId = id.replace('pay_', 'order_'), row = orders.get(orderId);
        return Response.json({ id, order_id: orderId, amount: row.amount, currency: row.currency, status: 'captured', captured: true });
      }
      return original(url, options);
    };
    const site = await startSite({ env });
    site.sign = id => hmacHex(env.RAZORPAY_KEY_SECRET, `${id}|${id.replace('order_', 'pay_')}`);
    site.capture = async id => {
      const row = orders.get(id);
      await fulfillCaptured({ ...env, DB: site.db }, { id: id.replace('order_', 'pay_'), order_id: id, amount: row.amount, currency: row.currency, status: 'captured', captured: true });
    };
    try { await use(site); } finally { await site.close(); globalThis.fetch = original; }
  },
});
test.use({ channel: 'chromium' });

async function sdk(page, site, dismiss = false) {
  await page.exposeFunction('fixtureSignature', site.sign);
  await page.route('https://checkout.razorpay.com/**', route => route.fulfill({ contentType: 'text/javascript', body: `
    window.Razorpay = class { constructor(options) { this.options = options; } on() {} async open() {
      window.fixtureCheckout = this.options;
      ${dismiss ? 'this.options.modal.ondismiss();' : `this.options.handler({ razorpay_payment_id: this.options.order_id.replace('order_', 'pay_'), razorpay_signature: await window.fixtureSignature(this.options.order_id) });`}
    } };` }));
}
test('test checkout verifies payment, displays the key, and recovers it after reload', async ({ page, site }) => {
  await sdk(page, site);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(site.url + '/buy');
  await expect(page.locator('#gateway-notice')).toBeVisible();
  await page.locator('[data-product="pass_pro_60"]').click();
  await expect(page.locator('#key-box')).toBeVisible();
  const key = await page.locator('#key').textContent();
  expect(key).toMatch(/^MBX-/);
  expect(await page.evaluate(() => window.fixtureCheckout.amount)).toBe(1500);
  expect(await page.evaluate(() => location.search + location.hash)).not.toContain('recovery');
  await page.reload();
  await expect(page.locator('#key')).toHaveText(key);
  expect(errors).toEqual([]);
});
test('dismissed checkout grants nothing; a later verified capture can be recovered', async ({ page, site }) => {
  await sdk(page, site, true);
  await page.goto(site.url + '/buy');
  await page.locator('[data-product="char_bunny"]').click();
  await expect(page.locator('#gateway-message')).toContainText('Checkout closed');
  await expect(page.locator('#key-box')).toBeHidden();
  const id = await page.evaluate(() => window.fixtureCheckout.order_id);
  await site.capture(id);
  await page.locator('#gateway-check').click();
  await expect(page.locator('#key-box')).toBeVisible();
});
test('explicit international test configuration uses server USD subunits', async ({ page, site }) => {
  await sdk(page, site);
  await page.goto(site.url + '/buy');
  await page.locator('#checkout-currency').selectOption('USD');
  await expect(page.locator('[data-product="pass_max_60"]')).toContainText('$3.49');
  await page.locator('[data-product="pass_max_60"]').click();
  await expect(page.locator('#key-box')).toBeVisible();
  expect(await page.evaluate(() => ({ currency: window.fixtureCheckout.currency, amount: window.fixtureCheckout.amount }))).toEqual({ currency: 'USD', amount: 349 });
});

test('USD pricing links retain currency through checkout', async ({ page, site }) => {
  await sdk(page, site);
  await page.goto(site.url + '/pricing?cur=usd');
  const buy = page.locator('#passes-max a.button').first();
  await expect(buy).toHaveAttribute('href', '/buy?product=pass_max_60&currency=USD');
  await buy.click();
  await expect(page.locator('#key-box')).toBeVisible();
  expect(await page.evaluate(() => window.fixtureCheckout.currency)).toBe('USD');
});

test('multiple purchases retain separate recovery receipts on this browser', async ({ page, site }) => {
  await sdk(page, site);
  await page.goto(site.url + '/buy');
  await page.locator('[data-product="pass_pro_60"]').click();
  await expect(page.locator('#key-box')).toBeVisible();
  const firstKey = await page.locator('#key').textContent();
  const firstOrder = await page.locator('#order-id').textContent();
  await page.locator('#gateway-new').click();
  await page.locator('[data-product="char_bunny"]').click();
  await expect(page.locator('#order-id')).not.toHaveText(firstOrder);
  await expect(page.locator('#key-box')).toBeVisible();
  await page.locator('#gateway-history').selectOption(firstOrder);
  await expect(page.locator('#key')).toHaveText(firstKey);
  await page.reload();
  await page.locator('#gateway-history').selectOption(firstOrder);
  await expect(page.locator('#key')).toHaveText(firstKey);
});

test('small add-ons are offered as their bundle in dollars, and one by one in rupees', async ({ page, site }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(site.url + '/buy');
  await expect(page.locator('#gateway-notice')).toBeVisible();

  // In rupees a UPI payment is one tap, so every small thing is worth selling on its own.
  await expect(page.locator('[data-product="filter_vintage"]')).toBeVisible();
  await expect(page.locator('[data-product="char_bunny"]')).toBeVisible();
  await expect(page.locator('[data-product="filters_fifteen"]')).toBeVisible();

  // In dollars the same purchase means a card number and a one-time code from the bank, which
  // nobody does for a $0.49 filter: the small ones give way to the bundle that contains them.
  await page.locator('#checkout-currency').selectOption('USD');
  await expect(page.locator('[data-product="filter_vintage"]')).toHaveCount(0);
  await expect(page.locator('[data-product="char_bunny"]')).toHaveCount(0);
  await expect(page.locator('[data-product="outfit_hoodie"]')).toHaveCount(0);
  await expect(page.locator('[data-product="filters_fifteen"]')).toBeVisible();
  await expect(page.locator('[data-product="chars_eight"]')).toBeVisible();
  await expect(page.locator('#products')).toContainText('Switch to ₹');

  // Time passes have no bundle to fall back on, so they stay whatever the currency.
  await expect(page.locator('[data-product="pass_pro_30"]')).toBeVisible();

  // A bundle is named for what it grants. "has addons" once meant "is a character", so the
  // filter and costume bundles were headed "Character: Filters_fifteen" and described as
  // sitting in the corner reacting to sounds.
  const card = id => page.locator('#products .product').filter({ has: page.locator(`[data-product="${id}"]`) });
  await expect(card('filters_fifteen')).toContainText('All 15 Pro filters');
  await expect(card('filters_fifteen')).not.toContainText('Character');
  await expect(card('filters_fifteen')).not.toContainText('corner');
  await expect(card('outfits_three')).toContainText('All 3 Pro costumes');
  await expect(card('outfits_three')).not.toContainText('Character');
  // Real characters keep their own wording.
  await expect(card('chars_eight')).not.toContainText('chars_eight');

  // And the choice is not one-way.
  await page.locator('#checkout-currency').selectOption('INR');
  await expect(page.locator('[data-product="filter_vintage"]')).toBeVisible();
  await expect(page.locator('#products')).not.toContainText('Switch to ₹');

  // The bundle still buys: hiding a card must not break the one that is left.
  await expect(page.locator('[data-product="filters_fifteen"]')).toBeEnabled();
  expect(errors).toEqual([]);
});

// A second site, configured the way the real one is: live keys, live mode.
const liveTest = base.extend({
  liveSite: async ({}, use) => {
    const original = globalThis.fetch;
    const env = { RAZORPAY_MODE: 'live', RAZORPAY_KEY_ID: 'rzp_live_browser', RAZORPAY_KEY_SECRET: 'browser-fixture', RAZORPAY_WEBHOOK_SECRET: 'webhook-fixture', RAZORPAY_INTERNATIONAL: 'on' };
    let n = 0;
    globalThis.fetch = async (url, options) => {
      if (String(url) === 'https://api.razorpay.com/v1/orders') {
        const body = JSON.parse(options.body);
        return Response.json({ id: 'order_live' + (++n), amount: body.amount, currency: body.currency });
      }
      return original(url, options);
    };
    const site = await startSite({ env });
    try { await use(site); } finally { await site.close(); globalThis.fetch = original; }
  },
});

liveTest('a live checkout never tells the buyer their money is not real', async ({ page, liveSite }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('https://checkout.razorpay.com/**', route => route.fulfill({ contentType: 'text/javascript', body:
    'window.Razorpay = class { constructor(o) { window.fixtureCheckout = o; } on() {} open() {} };' }));
  await page.goto(liveSite.url + '/buy');
  await expect(page.locator('#gateway-notice')).toBeVisible();

  // The words on the page, which said "Test checkout. No real money is collected" while
  // collecting real money.
  await expect(page.locator('#gateway-title')).toHaveText('Secure checkout · Razorpay');
  await expect(page.locator('#gateway-blurb')).not.toContainText('No real money');
  await expect(page.locator('#gateway-notice')).not.toContainText('Test');

  // And the words inside the payment window, the last thing read before paying. It said
  // "TEST: char_bunny": the word TEST on a real payment, and an id instead of a name.
  await page.locator('[data-product="char_bunny"]').click();
  await expect.poll(() => page.evaluate(() => window.fixtureCheckout?.description)).toBe('Character: Bunny (yours for ever)');
  const options = await page.evaluate(() => window.fixtureCheckout);
  expect(options.description).not.toContain('TEST');
  expect(options.name).toBe('MemeBox');
  expect(options.currency).toBe('INR');
  expect(errors).toEqual([]);
});

liveTest('the pricing page shows every add-on, but in dollars only its bundle can be bought', async ({ page, liveSite }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  // The page picks a currency from the browser's time zone, so say which one rather than
  // depending on where the test happens to run.
  await page.goto(liveSite.url + '/pricing?cur=inr');
  const filters = page.locator('#filter-grid');
  const teal = filters.locator('.cosmetic-card', { hasText: 'Teal' }).first();
  const allFilters = filters.locator('.cosmetic-card.all');

  // In rupees UPI is one tap, so each design is worth selling on its own.

  await expect(teal).toContainText('₹9');
  await expect(teal.locator('a.button')).toHaveCount(1);
  await expect(allFilters.locator('a.button')).toHaveCount(1);

  await page.locator('.seg-btn[data-cur="usd"]').click();
  // The item is still listed -- this page is the catalogue, and people should see what exists...
  await expect(teal).toBeVisible();
  await expect(teal).toContainText('$0.49');
  // ...but buying a $0.49 design one at a time means a card number and a code from the bank,
  // so in dollars the way in is the bundle.
  await expect(teal.locator('a.button')).toHaveCount(0);
  await expect(allFilters.locator('a.button')).toHaveCount(1);
  await expect(page.locator('#usd-bundle-note')).toBeVisible();
  await expect(page.locator('#usd-note')).toBeHidden();   // payment is not "coming soon": it works

  // Characters behave the same way, and the passes are untouched: they have no bundle.
  await expect(page.locator('.char-card').filter({ hasText: 'Bunny' }).locator('a.button')).toHaveCount(0);
  await expect(page.locator('.char-card.all a.button')).toHaveCount(1);
  await expect(page.locator('#passes-pro a.button').first()).toBeVisible();

  await page.locator('.seg-btn[data-cur="inr"]').click();
  await expect(teal.locator('a.button')).toHaveCount(1);
  await expect(page.locator('#usd-bundle-note')).toBeHidden();
  expect(errors).toEqual([]);
});
