// Launch-verification harness for the packaged Electron app.
//
// The packaged MSIX/NSIS builds previously crashed on startup with
// "Error: Cannot find module 'wait-on'" before the window ever appeared because
// main.js required a devDependency at module top level. A module-resolution
// failure in the main process terminates the app within ~1-2 seconds, whereas a
// healthy app keeps the main process alive while it loads the renderer.
//
// This script starts Turaen.exe, waits for a grace period, and reports whether
// the process survived. A survivor means no top-level require() failed.
//
// Usage: node scripts/verify-packaged-launch.js [path/to/Turaen.exe] [graceMs]
'use strict';

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const exePath = process.argv[2] || path.join(__dirname, '..', 'release', 'win-unpacked', 'Turaen.exe');
const graceMs = Number(process.argv[3] || 9000);

if (!fs.existsSync(exePath)) {
  console.error(`[verify] Executable not found: ${exePath}`);
  process.exit(2);
}

console.log(`[verify] Launching ${exePath} (grace ${graceMs}ms)`);
const child = spawn(exePath, [], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false });
let stderr = '';
let stdout = '';
child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

let exited = false;
let exitCode = null;
child.on('exit', (code) => { exited = true; exitCode = code; });

setTimeout(() => {
  if (exited) {
    console.error(`[verify] FAIL: process exited after startup with code ${exitCode}`);
    if (stderr) console.error(`[verify] stderr:\n${stderr}`);
    if (stdout) console.error(`[verify] stdout:\n${stdout}`);
    process.exit(1);
  }
  const combined = `${stdout}\n${stderr}`;
  const moduleError = /Cannot find module|ERR_MODULE_NOT_FOUND/.test(combined);
  if (moduleError) {
    console.error('[verify] FAIL: a module resolution error was emitted during startup:');
    console.error(combined);
    try { child.kill(); } catch { /* already gone */ }
    process.exit(1);
  }
  console.log('[verify] PASS: Turaen.exe survived the grace period with no module errors.');
  if (combined.trim()) console.log(`[verify] startup output:\n${combined}`);
  try { child.kill(); } catch { /* already gone */ }
  process.exit(0);
}, graceMs);
