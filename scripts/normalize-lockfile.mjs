// Keeps package-lock.json portable: `resolved` URLs served by the locally configured npm registry (a mirror) are
// rewritten to their canonical https://registry.npmjs.org/ form. Mirrors serve the same tarballs, so `integrity`
// hashes are unchanged. On install, npm's default `replace-registry-host=npmjs` maps the canonical URLs back to
// whatever registry is configured, so local installs still go through it.
// Usage: node scripts/normalize-lockfile.mjs [--check]
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const CANONICAL = 'https://registry.npmjs.org/';
const LOCKFILE = new URL('../package-lock.json', import.meta.url);
const check = process.argv.includes('--check');

const configured = new URL(
  process.env.npm_config_registry || execSync('npm config get registry', { encoding: 'utf8' }).trim(),
);

/** The canonical tarball path for a package, e.g. "@scope/name/-/name-1.2.3.tgz". */
function tarballPath(name, version) {
  const unscoped = name.startsWith('@') ? name.split('/')[1] : name;
  return `${name}/-/${unscoped}-${version}.tgz`;
}

function packageName(path, entry) {
  if (entry.name) return entry.name;
  const i = path.lastIndexOf('node_modules/');
  return i === -1 ? null : path.slice(i + 'node_modules/'.length);
}

const lock = JSON.parse(readFileSync(LOCKFILE, 'utf8'));
let rewritten = 0;
const foreign = [];

for (const [path, entry] of Object.entries(lock.packages ?? {})) {
  const resolved = entry?.resolved;
  if (typeof resolved !== 'string' || !/^https?:\/\//.test(resolved)) continue;
  if (resolved.startsWith(CANONICAL)) continue;

  const name = packageName(path, entry);
  const expected = name && entry.version ? tarballPath(name, entry.version) : null;
  const sameHost = new URL(resolved).host === configured.host;
  if (sameHost && expected && resolved.endsWith(`/${expected}`)) {
    if (!check) entry.resolved = CANONICAL + expected;
    rewritten++;
  } else {
    foreign.push(path || '(root)');
  }
}

if (foreign.length) {
  console.error(`package-lock.json: ${foreign.length} entries resolve outside the public npm layout:\n  ${foreign.join('\n  ')}`);
  process.exit(1);
}
if (check) {
  if (rewritten) {
    console.error(`package-lock.json: ${rewritten} entries need normalizing. Run: npm run lock:fix`);
    process.exit(1);
  }
} else if (rewritten) {
  writeFileSync(LOCKFILE, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(`package-lock.json: normalized ${rewritten} resolved URLs to ${CANONICAL}`);
}
