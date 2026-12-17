#!/usr/bin/env node
/**
 * Fails when the first page load downloads more than the budget (D-171, D-186): the JS and CSS that `dist/index.html`
 * loads before the board is up (its entry script, modulepreloads, and stylesheets), gzipped. Lazy chunks aren't
 * counted; the largest one gets its own cap so a deferred chunk can't quietly swallow the app.
 *
 *   node scripts/bundle-budget.mjs [distDir]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = { initialJs: 244, initialCss: 18, largestLazyJs: 25 };

const dist = process.argv[2] ?? 'dist';
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const gz = (file) => gzipSync(readFileSync(join(dist, 'assets', file)), { level: 9 }).length / 1024;
const assetsIn = (pattern) => [...html.matchAll(pattern)].map((m) => m[1].split('/assets/').pop());

const initialJs = new Set([...assetsIn(/<script[^>]+src="([^"]+\.js)"/g), ...assetsIn(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)]);
const initialCss = new Set(assetsIn(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+\.css)"/g));
if (initialJs.size === 0) throw new Error(`No entry script found in ${dist}/index.html`);

const lazyJs = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js') && !initialJs.has(f));
const sum = (files) => [...files].reduce((s, f) => s + gz(f), 0);
const largestLazy = lazyJs.map((f) => [f, gz(f)]).sort((a, b) => b[1] - a[1])[0] ?? ['none', 0];

const rows = [
  ['initialJs', sum(initialJs), [...initialJs].join(', ')],
  ['initialCss', sum(initialCss), [...initialCss].join(', ')],
  ['largestLazyJs', largestLazy[1], largestLazy[0]],
];
let failed = false;
for (const [name, kb, files] of rows) {
  const over = kb > BUDGET_KB[name];
  failed ||= over;
  console.log(`${over ? '✘' : '✓'} ${name.padEnd(14)} ${kb.toFixed(1).padStart(6)} kB gz  (budget ${BUDGET_KB[name]} kB)  ${files}`);
}
if (failed) {
  console.error('\nOver the bundle budget. Lazy-load what the first paint doesn’t need, or record a decision for a new budget.');
  process.exit(1);
}
