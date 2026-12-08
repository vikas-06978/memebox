# What this is

The files the live site at memebox.site was serving on 2026-12-08, fetched from the
site itself. They are a **record, not a build**: nothing here is deployed from, and
nothing here should be copied into `site/` without reading the rest of this file.

## Why they are here

The code the live site runs was never pushed. It was deployed from an agent's
container with `wrangler pages deploy`, and that container is gone. Cloudflare
labels the deployment `main bef99d5`, but `bef99d5` is only what git said inside
that container: the files uploaded included changes that were never committed.

So until now, the only copy of the client code was the running deployment. If that
deployment went, it went with it. These files are the client half, recovered.

## What is here, and what is not

Here: every file the site serves publicly — the buy page and its script, pricing,
the home page, the stylesheet, the English strings. `api-config.json` is the live
`/api/config` answer, and `headers-buy.txt` the live response headers for `/buy`.

Not here, and not recoverable this way: everything under `site/functions/` and
`site/src/`. That code runs on Cloudflare and is never sent to a browser.

## How far `bef99d5` is from live

Measured, not guessed:

- **Products: the same 36.** Every product the live site sells exists in
  `bef99d5`'s `site/src/shop.js`. One price differs: `filters_fifteen` is
  Rs 249 / $5.99 in the repo and **Rs 99 / $4.99** live.
- **Seasonal products: missing entirely.** Live serves 30 of them
  (`season_week-halloween`, `season_week-holi`, ...) with `accessTerm`,
  `accessUntil` and `minimumVersion`. There is no trace of this in `bef99d5`,
  and the live database has `festival_products` to go with it.
- **`/api/config` answers more**: `checkout.purchasesEnabled`,
  `checkout.mode` (reporting `live`, where `bef99d5` hardcodes `test`), and
  `seasonalProducts`.
- **A second gateway**: the live `buy.js` can drive Cashfree as well as Razorpay
  (`gateway.provider`). `bef99d5` knows only Razorpay.

So the client is recovered and the catalogue is nearly identical, but the server
grew a whole subsystem that would have to be written again from scratch.

## Known faults in the live files

Found while reading these, both still live:

1. **The buy page's CSP blocks Razorpay.** `connect-src` names
   `api.razorpay.com` but not `lumberjack.razorpay.com`, which Razorpay Checkout
   calls on every open. Every buyer's browser blocks it. The same header also
   still allows `sandbox.cashfree.com` and `payments-test.cashfree.com` — test
   endpoints, on the live site.
2. **No `prefill` on the Razorpay options.** Checkout therefore always opens on
   "Enter mobile & email to continue", with the phone box defaulted to +91. In
   three days 19 people reached that screen and not one of them went past it:
   the provider recorded zero payment attempts.

Neither is why a payment was *refused*. Nobody got far enough to be refused.
