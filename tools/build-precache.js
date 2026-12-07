// Writes precache.json: the list of files the service worker stores for offline use, plus a version hash.
// Called by validate.js (and by the deploy workflow). Stockfish is included so that play and analysis work offline.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SKIP_DIRS = new Set(['.git', '.github', 'node_modules', 'tools', 'relay']);
const SKIP_FILES = new Set(['package.json', 'README.md', 'CLAUDE.md', 'precache.json', '.gitignore']);

export function buildPrecache(root) {
  const files = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      const rel = path.relative(root, p).split(path.sep).join('/');
      if (f.isDirectory()) { if (!SKIP_DIRS.has(rel)) walk(p); } else if (!SKIP_FILES.has(rel) && !rel.endsWith('.map')) files.push(rel);
    }
  };
  walk(root);
  files.sort();
  const hash = crypto.createHash('sha1');
  const BUILD_RE = /const BUILD = '[^']*';/;
  for (const f of files) {
    hash.update(f);
    let buf = fs.readFileSync(path.join(root, f));
    if (f === 'sw.js') buf = Buffer.from(buf.toString('utf8').replace(BUILD_RE, "const BUILD = '';")); // the stamp itself must not change the hash
    hash.update(buf);
  }
  const version = hash.digest('hex');
  // Stamp the version into sw.js: browsers only install a new service worker when sw.js itself changes byte-wise.
  const swPath = path.join(root, 'sw.js');
  const sw = fs.readFileSync(swPath, 'utf8');
  const stamped = sw.replace(BUILD_RE, `const BUILD = '${version}';`);
  if (stamped !== sw) fs.writeFileSync(swPath, stamped);
  const out = { version, files };
  fs.writeFileSync(path.join(root, 'precache.json'), JSON.stringify(out, null, 1) + '\n');
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const r = buildPrecache(root);
  console.log(`precache.json: ${r.files.length} files, version ${r.version.slice(0, 8)}`);
}
