// The buy page's Content-Security-Policy decides whether a payment can finish.
//
// It was written by naming Razorpay's hosts one at a time, and missed
// lumberjack.razorpay.com, which Razorpay Checkout calls every time it opens. Every buyer's
// browser blocked it. These tests keep that from happening again, and keep the 3-D Secure
// step -- which hands the buyer to their own bank, on a host nobody can list in advance --
// from being shut out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const headers = fs.readFileSync(path.join(ROOT, 'site/public/_headers'), 'utf8');

// The rules under a path, as a { directive: [sources] } map.
function policyFor(route) {
  const lines = headers.split('\n');
  const start = lines.findIndex((l) => l.trim() === route);
  assert.ok(start >= 0, `no rules for ${route}`);
  for (let i = start + 1; i < lines.length && lines[i].startsWith('  '); i++) {
    const m = /^\s*Content-Security-Policy:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    return Object.fromEntries(m[1].split(';').map((p) => p.trim()).filter(Boolean)
      .map((p) => { const [name, ...src] = p.split(/\s+/); return [name, src]; }));
  }
  assert.fail(`no Content-Security-Policy under ${route}`);
}

const allows = (sources, host) => sources.some((s) => s === host || s === 'https:' || s === '*'
  || (s.startsWith('https://*.') && host.endsWith(s.slice('https://*.'.length))));

test('the buy page lets Razorpay Checkout reach every host it uses', () => {
  const csp = policyFor('/*');
  // The one that was missing, and the one it was mistaken for.
  for (const host of ['lumberjack.razorpay.com', 'api.razorpay.com', 'checkout.razorpay.com']) {
    assert.ok(allows(csp['connect-src'], host), `connect-src blocks ${host}`);
  }
  assert.ok(allows(csp['script-src'], 'checkout.razorpay.com'), 'script-src blocks the checkout script');
});

test('a card payment can still be handed to the buyer\'s bank', () => {
  const csp = policyFor('/*');
  // 3-D Secure sends the buyer to their own bank. That host is not knowable in advance, so
  // these two must not be a closed list, or the payment dies on the last screen.
  for (const directive of ['frame-src', 'form-action']) {
    assert.ok(csp[directive].includes('https:'), `${directive} would block the bank's 3-D Secure page`);
  }
});

test('the buy page stays shut to everything else', () => {
  const csp = policyFor('/*');
  assert.deepEqual(csp['object-src'], ['\'none\'']);
  assert.deepEqual(csp['base-uri'], ['\'none\'']);
  assert.deepEqual(csp['frame-ancestors'], ['\'none\'']);
  assert.deepEqual(csp['default-src'], ['\'self\'']);
  // Scripts stay a named list: 'unsafe-inline' or https: here would undo the point of the policy.
  for (const bad of ['\'unsafe-inline\'', '\'unsafe-eval\'', 'https:', '*']) {
    assert.ok(!csp['script-src'].includes(bad), `script-src must not allow ${bad}`);
  }
});

test('no test or sandbox payment host is allowed anywhere', () => {
  // The live site still allows sandbox.cashfree.com and payments-test.cashfree.com.
  assert.doesNotMatch(headers, /sandbox\.|payments-test\./, 'a sandbox payment host is allowed');
});

test('every indented line in _headers is a header, not a comment', () => {
  // Cloudflare reads an indented line as "Name: value". Five comment lines were once put inside
  // the /buy block to explain the policy, and the block stopped applying: the buy page lost its
  // Content-Security-Policy and Razorpay Checkout would not load at all. Comments belong at the
  // left margin, above the path they describe.
  for (const [i, line] of headers.split('\n').entries()) {
    if (!line.startsWith(' ') && !line.startsWith('\t')) continue;
    if (!line.trim()) continue;
    assert.doesNotMatch(line.trim(), /^#/, `_headers line ${i + 1} is a comment inside a block`);
    assert.match(line.trim(), /^[A-Za-z0-9-]+:\s*\S/, `_headers line ${i + 1} is not "Name: value"`);
  }
});

test('no later rule tries to widen the policy, because it cannot', () => {
  // Cloudflare sends every matching rule and the browser enforces all of them, so a path rule
  // can only narrow what /* allows. Listing checkout.razorpay.com under /buy while leaving it
  // out of /* blocked it anyway, and the console blamed the policy that did allow it.
  const lines = headers.split('\n');
  const global = policyFor('/*');
  let route = '';
  for (const line of lines) {
    if (/^\S/.test(line) && !line.startsWith('#')) { route = line.trim(); continue; }
    const m = /^\s*Content-Security-Policy:\s*(.*)$/.exec(line);
    if (!m || route === '/*') continue;
    for (const part of m[1].split(';')) {
      const [name, ...sources] = part.trim().split(/\s+/);
      if (!name || !global[name]) continue;
      for (const source of sources) {
        assert.ok(allows(global[name], source.replace(/^https:\/\//, '')) || global[name].includes(source),
          `${route} allows ${source} under ${name}, but /* does not, so it is blocked anyway`);
      }
    }
  }
});
