// Inspect the AppxManifest.xml packaged inside an .appx/.msix so the Store
// identity version can be confirmed (e.g. 0.1.12.0) before upload to Partner Center.
// Usage: node scripts/inspect-appx-manifest.js [path/to/package.appx]
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const config = require('../package.json');
const appxPath = process.argv[2] || path.join(__dirname, '..', 'release', `Turaen ${config.version}.appx`);

if (!fs.existsSync(appxPath)) {
  console.error(`[appx] package not found: ${appxPath}`);
  process.exit(2);
}

// An .appx is a zip. Use PowerShell's Expand-Archive on a temp copy so we do not
// depend on any third-party zip library.
const os = require('os');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'turaen-appx-'));
const zipCopy = path.join(tmpDir, 'package.zip');
fs.copyFileSync(appxPath, zipCopy);

const extractDir = path.join(tmpDir, 'extract');
execFileSync('powershell.exe', [
  '-NoProfile', '-NonInteractive', '-Command',
  `Expand-Archive -LiteralPath '${zipCopy}' -DestinationPath '${extractDir}' -Force`,
], { stdio: 'inherit' });

const manifestPath = path.join(extractDir, 'AppxManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.error('[appx] AppxManifest.xml not found inside package.');
  process.exit(1);
}
const manifest = fs.readFileSync(manifestPath, 'utf8');

const identity = manifest.match(/<Identity[^>]*>/i);
const name = identity?.[0].match(/\bName="([^"]+)"/i);
const version = identity?.[0].match(/\bVersion="([^"]+)"/i);
const publisher = identity?.[0].match(/\bPublisher=["']([^"']+)["']/i);

console.log(`[appx] package: ${appxPath}`);
console.log(`[appx] Identity: ${identity ? identity[0].replace(/\s+/g, ' ') : '(not found)'}`);
console.log(`[appx] Name: ${name ? name[1] : '(not found)'}`);
console.log(`[appx] Version: ${version ? version[1] : '(not found)'}`);
console.log(`[appx] Publisher: ${publisher ? publisher[1] : '(not found)'}`);

fs.rmSync(tmpDir, { recursive: true, force: true });
if (name?.[1] !== config.build.appx.identityName || publisher?.[1] !== config.build.appx.publisher || version?.[1] !== `${config.version}.0`) {
  console.error('[appx] Store identity does not match the release configuration.');
  process.exitCode = 1;
}
