// Diagnostic helper: print which node_modules packages are present in a built app.asar,
// and specifically confirm whether the Electron main-process runtime deps survived packaging.
// Usage: node scripts/inspect-asar.js [path/to/app.asar]
'use strict';

const path = require('path');

const asarPath = process.argv[2] || path.join(__dirname, '..', 'release', 'win-unpacked', 'resources', 'app.asar');

let asar;
try {
  asar = require('@electron/asar');
} catch (error) {
  console.error('Could not load @electron/asar:', error.message);
  process.exit(1);
}

const entries = asar.listPackage(asarPath);
const topLevel = [...new Set(
  entries
    .filter((entry) => entry.startsWith(path.sep + 'node_modules' + path.sep))
    .map((entry) => entry.split(path.sep).slice(2, entry.includes(path.sep + 'node_modules' + path.sep) ? 3 : 3).join(path.sep))
    .filter(Boolean)
)].sort();

console.log(`[asar] ${asarPath}`);
console.log(`[asar] total entries: ${entries.length}`);
console.log(`[asar] packages: ${topLevel.join(', ')}`);

const probes = ['wait-on', 'systeminformation', 'node-pty', 'dotenv'];
for (const name of probes) {
  const present = entries.some((entry) => entry.includes(`${path.sep}node_modules${path.sep}${name}${path.sep}`));
  console.log(`[asar] probe ${name}: ${present ? 'PRESENT' : 'MISSING'}`);
}
