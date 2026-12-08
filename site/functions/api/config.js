// GET /api/config: public settings the static pages need. The Turnstile site key, and for
// the /buy page the products, prices and whether UPI payments are set up.
import { json, methodNotAllowed } from '../../src/http.js';
import { forSale, VPA_RE } from '../../src/shop.js';
import { gatewayEnabled, gatewayCurrencies, gatewayMode } from '../../src/gateway.js';
import { seasonalProducts, purchasesOn } from '../../src/seasons.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  return json({
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
    payments: !!(env.UPI_ID && VPA_RE.test(env.UPI_ID)) || gatewayEnabled(env),
    // mode is whatever the gateway is really in, never a fixed word: the page tells buyers
    // which it is, and it must not say test over a live payment.
    checkout: gatewayEnabled(env)
      ? { provider: 'razorpay', mode: gatewayMode(env), currencies: gatewayCurrencies(env), purchasesEnabled: purchasesOn(env) }
      : null,
    phonkEnabled: env.PHONK_MODE !== 'off',
    seasonalProducts: await seasonalProducts(env),
    products: Object.fromEntries(forSale().map(([id, p]) => [id, { name: p.name, inr: p.inr, usd: p.usd, unlimited: p.unlimited, pictureSlots: p.pictureSlots, proSeconds: p.proSeconds, maxSeconds: p.maxSeconds, addons: p.addons }])),
  }, 200, { 'Cache-Control': 'public, max-age=300' });
}
