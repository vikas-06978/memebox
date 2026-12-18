import { json, methodNotAllowed, readJsonLimited, RequestBodyError } from '../../src/http.js';
import { rateLimit, clientIp } from '../../src/security.js';
import { gatewayEnabled, GatewayError, createGatewayOrder, recoveredOrder, gatewayView, confirmGatewayPayment } from '../../src/gateway.js';
import { purchasesOn } from '../../src/seasons.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (!env.DB || !gatewayEnabled(env)) return json({ ok: false, error: 'Checkout is not configured.' }, 503);
  if (request.headers.get('Origin') && request.headers.get('Origin') !== new URL(request.url).origin) return json({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const body = await readJsonLimited(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GatewayError('Send a JSON object.');
    const limit = await rateLimit(env.DB, { salt: env.RATE_SALT || env.ADMIN_KEY || '', ip: clientIp(request), bucket: 'checkout', max: 60 });
    if (!limit.allowed) return json({ ok: false, error: 'Too many requests. Try again later.' }, 429);
    if (body.action === 'status') return json({ ok: true, order: gatewayView(await recoveredOrder(env, body.orderId, body.recoveryToken)) });
    if (body.action === 'confirm') return json({ ok: true, order: await confirmGatewayPayment(env, body) });
    if (body.action !== 'create') throw new GatewayError('Unknown action.');
    // PURCHASES_ENABLED closes the shop. It has to be refused here and not only hidden on the
    // page, or anyone can post straight to this endpoint and buy while it is shut. 'status' and
    // 'confirm' stay open above: someone who has already paid must still be able to get a key.
    if (!purchasesOn(env)) return json({ ok: false, error: 'Purchases are closed right now.' }, 503);
    // One caller may not start many orders a day. Automated traffic was opening orders on a
    // half-hourly schedule and never paying: 48 a day against a shared cap of 50, which would
    // have met a real buyer with "try tomorrow". This is checked BEFORE the shared cap, so a
    // refused caller never spends from it. Carrier NAT puts many real people behind one address,
    // so the allowance is well above what buying a few things one at a time needs.
    const mine = await rateLimit(env.DB, { salt: env.RATE_SALT || env.ADMIN_KEY || '', ip: clientIp(request), bucket: 'checkout-create', max: 10, windowHours: 24 });
    if (!mine.allowed) return json({ ok: false, error: 'Too many checkouts started from here today. Please try again tomorrow.' }, 429);
    // Aggregate cap supplements per-IP limits, including a distributed flood of valid orders.
    const cap = await rateLimit(env.DB, { salt: env.RATE_SALT || env.ADMIN_KEY || '', ip: 'global', bucket: 'checkout-create', max: 500, windowHours: 24 });
    if (!cap.allowed) return json({ ok: false, error: 'Checkout limit reached. Please try tomorrow.' }, 429);
    return json({ ok: true, checkout: await createGatewayOrder(env, body) });
  } catch (error) {
    if (error instanceof GatewayError || error instanceof RequestBodyError) return json({ ok: false, error: error.message }, error.status);
    if (error instanceof SyntaxError) return json({ ok: false, error: 'Send JSON.' }, 400);
    return json({ ok: false, error: 'Checkout could not complete. Please try later.' }, 502);
  }
}
