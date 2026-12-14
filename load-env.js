'use strict';

// Minimal `.env.local` loader for the Electron main process.
//
// Primary path: `dotenv` (already a dependency of this repo).
// Fallback: a zero-dependency parser so the desktop app still receives its
// environment when `dotenv` cannot be resolved (e.g. a pruned production or
// asar install). Neither path ever logs a secret value — only counts and the
// resolved file path are reported.

const fs = require('fs');
const path = require('path');

const ENV_FILE_NAMES = ['.env.local', '.env'];

function candidateEnvPaths(baseDir) {
  const roots = [];
  const push = (value) => {
    if (!value) return;
    const resolved = path.resolve(value);
    if (!roots.includes(resolved)) roots.push(resolved);
  };
  push(baseDir);
  push(process.cwd());
  push(path.dirname(process.execPath));
  if (process.resourcesPath) push(process.resourcesPath);
  return roots.flatMap((root) => ENV_FILE_NAMES.map((name) => path.join(root, name)));
}

function stripWrappingQuotes(value) {
  const text = String(value);
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1);
  }
  return text;
}

function parseEnvSource(source) {
  const parsed = {};
  const lines = String(source || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice('export '.length).trim();

    const separator = line.indexOf('=');
    if (separator === -1) continue;

    const key = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    const rawValue = line.slice(separator + 1).trim();
    // Drop an unquoted inline comment such as `KEY=value # note`.
    const value = rawValue.startsWith('"') || rawValue.startsWith("'")
      ? rawValue
      : rawValue.replace(/\s+#.*$/, '').trim();

    parsed[key] = stripWrappingQuotes(value);
  }
  return parsed;
}

function applyParsed(parsed, { override }) {
  let applied = 0;
  for (const [key, value] of Object.entries(parsed)) {
    if (!override && process.env[key] !== undefined) continue;
    process.env[key] = value;
    applied += 1;
  }
  return applied;
}

/**
 * Load `.env.local` (then `.env`) into `process.env` at startup.
 * Real environment variables always win unless `override` is enabled.
 * @param {{ baseDir?: string, override?: boolean }} [options]
 * @returns {{ loaded: boolean, parsed: number, applied: number, path: string | null, source: 'dotenv' | 'fallback' | null }}
 */
function loadEnvironment(options) {
  const { baseDir = __dirname, override = false } = options || {};

  let filePath = null;
  for (const candidate of candidateEnvPaths(baseDir)) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) { filePath = candidate; break; }
    } catch { /* Unreadable candidate paths are skipped. */ }
  }
  if (!filePath) {
    return { loaded: false, parsed: 0, applied: 0, path: null, source: null };
  }

  try {
    const dotenv = require('dotenv');
    const before = new Map(Object.keys(process.env).map((key) => [key, process.env[key]]));
    dotenv.config({ path: filePath, override });
    const parsedCount = Object.keys(dotenv.parse(fs.readFileSync(filePath)) || {}).length;
    const changed = Object.keys(process.env).filter((key) => process.env[key] !== before.get(key)).length;
    return { loaded: true, parsed: parsedCount, applied: changed, path: filePath, source: 'dotenv' };
  } catch { /* Fall through to the zero-dependency parser. */ }

  const parsed = parseEnvSource(fs.readFileSync(filePath, 'utf8'));
  const applied = applyParsed(parsed, { override });
  return { loaded: true, parsed: Object.keys(parsed).length, applied, path: filePath, source: 'fallback' };
}

module.exports = { loadEnvironment, parseEnvSource };
module.exports.default = loadEnvironment;