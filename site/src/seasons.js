// Seasonal (festival) content for the installed extension.
//
// The code that built these answers is gone (site/src/snapshots/README.md). What is left is
// a recording of what the live site served, which we replay so that every installed 2.0.0 keeps
// working. Two things are NOT replayed, because they must stay changeable without a deploy:
//
//   prices and approval -> read from the festival_products table in D1, as they are today
//   purchases on or off -> read from the environment, like the rest of the shop
//
// Everything else (titles, effects, the calendar) comes from the recording and is frozen until
// the real system is written again.

import seasonsSnapshot from './snapshots/seasons.js';
import scheduleSnapshot from './snapshots/festival-schedule.js';

// The shop is open unless it is explicitly switched off.
export const purchasesOn = (env) => (env && env.PURCHASES_ENABLED) !== 'off';

// festival_products holds one row per festival: the price in the smallest unit (paise / cents)
// and whether it may be sold. A festival with no row keeps whatever the recording said.
async function festivalPrices(db) {
  if (!db) return new Map();
  try {
    const rows = (await db.prepare('SELECT festival, inr, usd, approved FROM festival_products').all()).results || [];
    return new Map(rows.map((r) => [String(r.festival), {
      inr: Number(r.inr) / 100,
      usd: Number(r.usd) / 100,
      approved: Number(r.approved) === 1,
    }]));
  } catch {
    return new Map(); // table missing: fall back to the recording rather than failing the call
  }
}

const clone = (x) => JSON.parse(JSON.stringify(x));

// GET /api/seasons
export async function seasonsAnswer(env) {
  const out = clone(seasonsSnapshot);
  const prices = await festivalPrices(env && env.DB);
  out.purchasesEnabled = purchasesOn(env);
  for (const bundle of out.festivalBundles || []) {
    const p = prices.get(String(bundle.festival));
    if (!p) continue;
    bundle.inr = p.inr;
    bundle.usd = p.usd;
    bundle.approved = p.approved;
    bundle.status = p.approved ? bundle.status : 'draft';
  }
  return out;
}

// GET /api/festival-schedule
export function scheduleAnswer() {
  return clone(scheduleSnapshot);
}

// The seasonal entries /api/config lists, built from the same two sources.
export async function seasonalProducts(env) {
  const prices = await festivalPrices(env && env.DB);
  const out = {};
  // The per-festival weeks, plus the one standalone bundle that sits beside them.
  const all = [...(seasonsSnapshot.festivalBundles || [])];
  if (seasonsSnapshot.bundle && seasonsSnapshot.bundle.status === 'live') all.push(seasonsSnapshot.bundle);
  for (const bundle of all) {
    const p = prices.get(String(bundle.festival));
    if (p && !p.approved) continue;          // not for sale
    out[`season_${bundle.id}`] = {
      name: bundle.title,
      inr: p ? p.inr : bundle.inr,
      usd: p ? p.usd : bundle.usd,
      kind: 'season',
      accessTerm: bundle.accessTerm || 'seven-days',
      accessUntil: 0,
      bundle: !!bundle.bundle,
      minimumVersion: bundle.minimumVersion || seasonsSnapshot.minimumVersion,
      proSeconds: 0,
      maxSeconds: 0,
      addons: [`season:${bundle.id}`],
    };
  }
  return out;
}
