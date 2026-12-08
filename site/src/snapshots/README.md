# Recorded answers, not generated ones

`/api/seasons` and `/api/festival-schedule` are called by every installed MemeBox
2.0.0. The code that produced them was deployed from an agent's container and was
never pushed, so it is gone: see `recovered/live-site-2026-12-08/README.md`.

These two files are what the live site answered on 2026-12-08, fetched from it.
Serving them keeps installed extensions working exactly as they do today, which is
what lets this repository be deployed at all. Without them a deploy 404s for
everyone who has 2.0.0.

They are a stopgap and they say so out loud:

- The festival **calendar is frozen** at the dates recorded here. It will not roll
  forward into a new year on its own.
- The **catalogue is frozen** too: new seasonal effects need this file updated.
- Prices and approval are **not** frozen. Those are read from the `festival_products`
  table in D1 at request time, so changing a price is still one UPDATE, as it is today.

Nothing here is user data: both answers are public and were fetched without signing in.

Replace this with real logic when the seasonal system is rewritten; until then,
changing seasonal content means re-recording these files from the live site.
