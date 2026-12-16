// Load `.env.local` into process.env before anything reads configuration.
// Uses `dotenv` when available and falls back to a dependency-free parser.
// Only counts are logged, never secret values.
const { app, BrowserWindow, ipcMain, nativeTheme, safeStorage, dialog, shell } = require('electron');
if (!app.isPackaged) try {
  const envResult = require('./load-env').loadEnvironment({ baseDir: __dirname });
  if (envResult.loaded) {
    const envFileName = require('path').basename(envResult.path);
    console.info(`[env] Loaded ${envResult.applied}/${envResult.parsed} variable(s) from ${envFileName} via ${envResult.source}.`);
  } else {
    console.info('[env] No .env.local file found; relying on the ambient environment.');
  }
} catch (error) {
  console.warn(`[env] Environment loading skipped: ${error && error.message ? error.message : error}`);
}

// Speech credentials belong only to the Next.js server, never a terminal child.
delete process.env.ELEVENLABS_API_KEY;
const path = require('path');
const fs = require('fs').promises;
const os = require('os');
const { exec, execFile, spawn } = require('child_process');
const https = require('https');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
// NOTE: `wait-on` is a development-only helper (it waits for the local Next dev
// server on http://localhost:3000). It lives in devDependencies and is pruned
// from the packaged app, so it must NEVER be required at module top level -
// doing so crashed every packaged (MSIX/nsis) build with
// "Error: Cannot find module 'wait-on'" before the window could open.
// It is required lazily from the `!app.isPackaged` branch in createWindow().
let waitOn = null;
function loadWaitOn() {
  if (waitOn) return waitOn;
  // Defensive: only ever resolve this in development. Packaged builds skip it.
  if (app.isPackaged) return null;
  try {
    waitOn = require('wait-on');
  } catch (error) {
    console.warn('[electron] wait-on is unavailable (dev server readiness check disabled):', error && error.message ? error.message : error);
    waitOn = null;
  }
  return waitOn;
}
// Disable Chromium disk cache to avoid permission issues
app.commandLine.appendSwitch('disable-http-cache');
app.commandLine.appendSwitch('disable-application-cache');

// Use a writable user data directory to prevent cache/quota permission errors
const fsSync = require('fs');
let workspaceSettings = null;
const settingsPath = () => path.join(app.getPath('userData'), 'workspace-settings.json');
ipcMain.handle('workspace-settings:get', event => {
  if (!isTrustedModelRenderer(event)) throw new Error('Untrusted renderer.');
  return workspaceSettings;
});
ipcMain.handle('workspace-settings:set', async (event, next) => {
  if (!isTrustedModelRenderer(event) || !next || typeof next.localOnly !== 'boolean' ||
      !['manual','local-only'].includes(next.handoff) || ![100,110,120,130].includes(next.zoom)) throw new Error('Invalid workspace settings.');
  const value = JSON.stringify(next);
  if (value.length > 8192) throw new Error('Workspace settings too large.');
  const modes = ['Manual Review','Smart Guard','Full Autonomy'];
  if (!modes.includes(next.autonomy)) throw new Error('Invalid autonomy mode.');
  if (modes.indexOf(next.autonomy) > modes.indexOf(workspaceSettings?.autonomy || modes[0])) {
    const answer = await dialog.showMessageBox(mainWindow, { type: 'question', buttons: ['Cancel','Allow'], defaultId: 0, cancelId: 0,
      message: `Allow ${next.autonomy} for workspace actions?` });
    if (answer.response !== 1) throw new Error('Permission change declined.');
  }
  fsSync.writeFileSync(settingsPath() + '.tmp', value, {mode: 0o600});
  fsSync.renameSync(settingsPath() + '.tmp', settingsPath());
  workspaceSettings = next;
  if (next.localOnly) {
    for (const controller of activeCloudControllers.values()) controller.abort();
    activeCloudControllers.clear();
  }
  privacyGuardInstance?.setStrictMode(next.localOnly);
});
ipcMain.handle('updates:check', async event => {
  if (!isTrustedModelRenderer(event) || workspaceSettings?.localOnly) throw new Error('Updates are unavailable in local-only mode.');
  await shell.openExternal('ms-windows-store://downloadsandupdates');
});
const appIconPath = path.join(__dirname, 'public', 'icon.png');
const appIconFallbackPath = path.join(__dirname, 'build', 'icon.ico');
const resolvedAppIconPath = app.isPackaged && process.platform === 'win32' && fsSync.existsSync(appIconFallbackPath)
  ? appIconFallbackPath
  : appIconPath;
app.setAppUserModelId('com.aeternexus.turaen');

// ---------------------------------------------------------------------------
// Turaen custom protocol + single-instance handling.
//
// The desktop app signs users in through the web (in their preferred external
// browser). When the web session is established the browser returns to the app
// through `turaen://auth-callback`. Registering the scheme lets the OS route
// that deep link back here, where we forward it to the renderer.
// ---------------------------------------------------------------------------
const TURAEN_PROTOCOL = 'turaen';
if (process.defaultApp && process.argv.length >= 2) {
  // Dev: register with the entry script so `electron main.js` handles the link.
  app.setAsDefaultProtocolClient(TURAEN_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(TURAEN_PROTOCOL);
}

// Single-instance lock so a `turaen://` click focuses the running window instead
// of spawning a second copy. On Windows/Linux the deep link arrives via the
// `second-instance` event's argv.
const gotSingleInstanceLock = app.requestSingleInstanceLock();

// A queued `turaen://` deep link awaiting the renderer (declared at module scope
// so both the deep-link dispatcher and createWindow's load handler can read it).
let pendingProtocolUrl = null;
/** Finds the first `turaen://` argument in an argv array (Windows/Linux). */
function findProtocolUrl(argv) {
  return Array.isArray(argv) ? argv.find((arg) => typeof arg === 'string' && arg.startsWith(`${TURAEN_PROTOCOL}://`)) || null : null;
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  pendingProtocolUrl = findProtocolUrl(process.argv);

  app.on('second-instance', (_event, argv) => {
    const url = findProtocolUrl(argv);
    if (url) dispatchProtocolUrl(url);
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // macOS delivers deep links through `open-url` (may fire before `whenReady`).
  app.on('open-url', (event, url) => {
    event.preventDefault();
    if (app.isReady()) dispatchProtocolUrl(url);
    else pendingProtocolUrl = url;
  });
}

/**
 * Forwards an incoming `turaen://` deep link to the renderer. If the window is
 * not ready yet, the URL is queued and flushed on `did-finish-load`.
 */
function dispatchProtocolUrl(url) {
  if (!url) return;
  try {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
      mainWindow.webContents.send('auth:deep-link', url);
    } else {
      pendingProtocolUrl = url;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.once('did-finish-load', () => {
          if (pendingProtocolUrl && mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('auth:deep-link', pendingProtocolUrl);
            pendingProtocolUrl = null;
          }
        });
      }
    }
  } catch (error) {
    console.warn('[protocol] Could not forward deep link:', error && error.message ? error.message : error);
  }
}

// Resolves a user-selected external browser to a Windows executable name.
// Microsoft Edge is the default for first-time users.
const EXTERNAL_BROWSER_COMMANDS = {
  edge: 'msedge',
  chrome: 'chrome',
  brave: 'brave',
  firefox: 'firefox',
};

/**
 * Launches `url` in the user's preferred external browser. On Windows it tries
 * the named browser first and falls back to the OS default (`shell.openExternal`)
 * whenever the command is unavailable; other platforms always use the default.
 */
async function openPreferredExternalBrowser(url, preferredBrowser) {
  if (workspaceSettings?.localOnly) return { success:false, error:'External browsing is disabled in local-only mode.' };
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return { success: false, error: 'Only http(s) URLs can be opened externally.' };
  // OAuth URLs contain query separators; dispatch through the OS URL handler, not cmd.exe.
  if (new URL(url).searchParams.get('desktop_auth') === '1') {
    await shell.openExternal(url);
    return { success: true, browser: 'system' };
  }
  const preference = typeof preferredBrowser === 'string' ? preferredBrowser : 'edge';
  if (preference !== 'system' && process.platform === 'win32') {
    const command = EXTERNAL_BROWSER_COMMANDS[preference];
    if (command) {
      try {
        const child = spawn('cmd.exe', ['/c', 'start', '', command, url], { windowsHide: true, detached: true, stdio: 'ignore' });
        child.unref();
        return { success: true, browser: preference };
      } catch (error) {
        console.warn(`[shell] Could not launch ${preference}, falling back to system default:`, error && error.message ? error.message : error);
      }
    }
  }
  try {
    await shell.openExternal(url);
    return { success: true, browser: 'system' };
  } catch (error) {
    return { success: false, error: error && error.message ? error.message : 'Could not open the external browser.' };
  }
}


const demoWorkspace = !app.isPackaged && process.env.TURAEN_DEMO_WORKSPACE;
const profileOverride = app.commandLine.getSwitchValue('user-data-dir');
const userDataPath = profileOverride && path.isAbsolute(profileOverride) ? profileOverride :
  demoWorkspace ? `${demoWorkspace}-profile` : path.join(app.getPath('home'), '.togetlinkk-data');
if (!fsSync.existsSync(userDataPath)) {
  fsSync.mkdirSync(userDataPath, { recursive: true });
}
app.setPath('userData', userDataPath);
const githubConfigPath = path.join(userDataPath, 'github-auth.json');
const nightshiftRemoteConfigPath = path.join(userDataPath, 'nightshift-remote.json');
const nightshiftStatePath = path.join(userDataPath, 'nightshift-state.json');
const subscriptionPath = path.join(userDataPath, 'subscription.json');
const ollamaConfigPath = path.join(userDataPath, 'ollama-config.json');
const nightshiftDaemonPath = path.join(__dirname, 'nightshift-daemon.js');
let nightshiftLogPump = null;
let nightshiftDaemonPid = null;

async function readGithubConfig() {
  try { return JSON.parse(await fs.readFile(githubConfigPath, 'utf8')); } catch { return {}; }
}

async function getGithubToken() {
  const config = await readGithubConfig();
  if (!config.encryptedToken || !safeStorage.isEncryptionAvailable()) return '';
  try { return safeStorage.decryptString(Buffer.from(config.encryptedToken, 'base64')); } catch { return ''; }
}

async function saveGithubToken(token) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('OS encrypted storage is unavailable on this device.');
  const encryptedToken = safeStorage.encryptString(token).toString('base64');
  await fs.writeFile(githubConfigPath, JSON.stringify({ encryptedToken, updatedAt: new Date().toISOString() }), { encoding: 'utf8', mode: 0o600 });
}

async function getNightshiftRemoteToken(endpoint) {
  try {
    const config = JSON.parse(await fs.readFile(nightshiftRemoteConfigPath, 'utf8'));
    return endpoint && config.endpoint === endpoint && config.encryptedToken && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(config.encryptedToken, 'base64')) : '';
  } catch { return ''; }
}

async function saveNightshiftRemoteToken(token, endpoint) {
  if (!token) { await fs.rm(nightshiftRemoteConfigPath, { force: true }); return; }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('OS encrypted storage is unavailable for the remote worker token.');
  if (new URL(endpoint).protocol !== 'https:') throw new Error('A worker bearer token requires HTTPS.');
  await fs.writeFile(nightshiftRemoteConfigPath, JSON.stringify({ endpoint, encryptedToken: safeStorage.encryptString(token).toString('base64') }), { encoding: 'utf8', mode: 0o600 });
}

async function readSubscription() {
  try {
    const state = JSON.parse(await fs.readFile(subscriptionPath, 'utf8'));
    return { tier: state.tier === 'pro' ? 'pro' : 'free', devPreview: Boolean(state.devPreview), updatedAt: state.updatedAt };
  } catch { return { tier: 'free', devPreview: false }; }
}

async function writeSubscription(state) {
  const next = { tier: state?.tier === 'pro' ? 'pro' : 'free', devPreview: Boolean(state?.devPreview), updatedAt: new Date().toISOString() };
  await fs.writeFile(subscriptionPath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  return next;
}

async function readNightshiftState() {
  try { return JSON.parse(await fs.readFile(nightshiftStatePath, 'utf8')); } catch { return { version: 1, queue: [], schedule: { enabled: false, time: '09:00', frequency: 'Every day', wake: true }, logs: [], audit: [], runs: {}, remoteWorker: { enabled: false, endpoint: '', token: '' } }; }
}

async function writeNightshiftState(state) {
  await fs.mkdir(path.dirname(nightshiftStatePath), { recursive: true });
  const temporary = `${nightshiftStatePath}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(temporary, nightshiftStatePath);
}

function nightshiftNodeCommand() { return process.env.NIGHTSHIFT_NODE || (process.platform === 'win32' ? 'node.exe' : 'node'); }

function sendNightshiftEvent(payload) {
  try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nightshift:log', payload); } catch {}
}

function startNightshiftLogPump() {
  if (nightshiftLogPump) return;
  let seen = 0;
  nightshiftLogPump = setInterval(async () => {
    const state = await readNightshiftState();
    const logs = state.logs || [];
    logs.slice(seen).forEach((log) => sendNightshiftEvent(log));
    seen = logs.length;
  }, 750);
}

function spawnNightshiftDaemon(extraArgs = []) {
  const child = spawn(nightshiftNodeCommand(), [nightshiftDaemonPath, '--state', nightshiftStatePath, ...extraArgs], { detached: true, windowsHide: true, stdio: 'ignore' });
  nightshiftDaemonPid = child.pid || null;
  child.unref();
  startNightshiftLogPump();
  return { success: true, pid: nightshiftDaemonPid };
}

async function registerNightshiftSchedule(schedule) {
  const [hour, minute] = String(schedule.time || '09:00').split(':').map((value) => Math.max(0, Math.min(59, Number(value) || 0)));
  const nodeCommand = nightshiftNodeCommand();
  if (process.platform === 'win32') {
    const xmlPath = path.join(userDataPath, 'nightshift-task.xml');
    const start = new Date(); start.setHours(hour, minute, 0, 0); if (start <= new Date()) start.setDate(start.getDate() + 1);
    const iso = start.toISOString().replace(/\.\d{3}Z$/, '');
    const command = `${nodeCommand} "${nightshiftDaemonPath}" --scheduled --state "${nightshiftStatePath}"`;
    const xml = `<?xml version="1.0" encoding="UTF-16"?>\n<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><Triggers><CalendarTrigger><StartBoundary>${iso}</StartBoundary><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay><Repetition><Interval>PT24H</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition></CalendarTrigger></Triggers><Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><WakeToRun>true</WakeToRun><ExecutionTimeLimit>PT12H</ExecutionTimeLimit></Settings><Actions Context="Author"><Exec><Command>${command.replace(/&/g, '&amp;')}</Command></Exec></Actions></Task>`;
    await fs.writeFile(xmlPath, xml, 'utf16le');
    await execFileAsync('schtasks.exe', ['/Create', '/TN', 'Turaen Night Shift', '/XML', xmlPath, '/F'], { windowsHide: true, timeout: 15_000 });
    return { success: true, platform: 'windows', taskName: 'Turaen Night Shift' };
  }
  if (process.platform === 'darwin') {
    const plistPath = path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.turaen.nightshift.plist');
    await fs.mkdir(path.dirname(plistPath), { recursive: true });
    const plist = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>com.turaen.nightshift</string><key>ProgramArguments</key><array><string>${nodeCommand}</string><string>${nightshiftDaemonPath}</string><string>--scheduled</string><string>--state</string><string>${nightshiftStatePath}</string></array><key>StartCalendarInterval</key><dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict><key>RunAtLoad</key><false/><key>StandardOutPath</key><string>${path.join(userDataPath, 'nightshift-launchd.log')}</string><key>StandardErrorPath</key><string>${path.join(userDataPath, 'nightshift-launchd.error.log')}</string></dict></plist>`;
    await fs.writeFile(plistPath, plist, 'utf8');
    await execFileAsync('launchctl', ['load', '-w', plistPath], { timeout: 15_000 }).catch(() => undefined);
    return { success: true, platform: 'macos', taskName: plistPath };
  }
  const systemdDir = path.join(os.homedir(), '.config', 'systemd', 'user');
  await fs.mkdir(systemdDir, { recursive: true });
  await fs.writeFile(path.join(systemdDir, 'turaen-nightshift.service'), `[Unit]\nDescription=Turaen Night Shift daemon\n[Service]\nType=oneshot\nExecStart=${nodeCommand} ${nightshiftDaemonPath} --scheduled --state ${nightshiftStatePath}\n`, 'utf8');
  await fs.writeFile(path.join(systemdDir, 'turaen-nightshift.timer'), `[Unit]\nDescription=Turaen Night Shift timer\n[Timer]\nOnCalendar=*-*-* ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00\nPersistent=true\nWakeSystem=true\n[Install]\nWantedBy=timers.target\n`, 'utf8');
  await execFileAsync('systemctl', ['--user', 'daemon-reload'], { timeout: 15_000 }).catch(() => undefined);
  await execFileAsync('systemctl', ['--user', 'enable', '--now', 'turaen-nightshift.timer'], { timeout: 15_000 }).catch(() => undefined);
  return { success: true, platform: 'linux', taskName: 'turaen-nightshift.timer' };
}

const isDev = !app.isPackaged;

let systemInformation;
try {
  systemInformation = require('systeminformation');
} catch {
  systemInformation = null;
}
let nodePty;
try { nodePty = require('node-pty'); } catch { nodePty = null; }

let mainWindow;
const terminalSessions = new Map();
const activeTerminalIds = new Map();
const activeShells = new Map();
const pendingTerminalCommands = new Map();
let terminalCommandSequence = 0;
let activeOllamaModel = process.env.OLLAMA_MODEL || 'ui-llama';
const activeModelPulls = new Set();
const RECOMMENDED_OLLAMA_MODELS = new Set([
  'qwen2.5-coder:1.5b',
  'qwen2.5-coder:3b',
  'qwen2.5-coder:7b',
  'qwen2.5-coder:14b',
  'deepseek-coder-v2:16b',
  'llama3.2:3b',
  'codegemma:7b',
]);

function isTrustedModelRenderer(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents ||
      !event.senderFrame || event.senderFrame !== event.sender.mainFrame) return false;
  try {
    const expected = isDev ? process.env.TURAEN_ELECTRON_URL || 'http://localhost:3000/mac-test' : 'https://turaen.com/mac-test';
    return new URL(event.senderFrame.url).origin === new URL(expected).origin;
  } catch { return false; }
}

ipcMain.handle('window:minimize', (event) => {
  if (!isTrustedModelRenderer(event)) return false;
  mainWindow.minimize();
  return true;
});

ipcMain.handle('window:toggle-maximize', (event) => {
  if (!isTrustedModelRenderer(event)) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});

ipcMain.handle('window:close', (event) => {
  if (!isTrustedModelRenderer(event)) return false;
  mainWindow.close();
  return true;
});


ipcMain.handle('theme:set', (event, themeMode) => {
  if (!isTrustedModelRenderer(event)) return false;
  try {
    if (themeMode === 'dark') nativeTheme.themeSource = 'dark';
    else if (themeMode === 'light') nativeTheme.themeSource = 'light';
    else nativeTheme.themeSource = 'system';
    return true;
  } catch (err) {
    return false;
  }
});

// Opens a URL in the user's preferred external browser. Delegates to the shared
// helper so the popup handler and this channel behave identically.
ipcMain.handle('shell:open-external-browser', async (event, url, preferredBrowser) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  return openPreferredExternalBrowser(url, preferredBrowser);
});

function parseModelSize(value) {
  const match = String(value || '').match(/([\d.]+)\s*(B|KB|MB|GB|TB)/i);
  if (!match) return 0;
  const unit = match[2].toUpperCase();
  const power = { B: 0, KB: 1, MB: 2, GB: 3, TB: 4 }[unit] || 0;
  return Number(match[1]) * (1024 ** power);
}

function parseOllamaList(output) {
  return String(output || '').split(/\r?\n/).slice(1).flatMap((line) => {
    const match = line.trim().match(/^(\S+)\s+(\S+)\s+([\d.]+\s+[KMGT]?B)\s*(.*)$/i);
    if (!match) return [];
    return [{ name: match[1], id: match[2], sizeBytes: parseModelSize(match[3]), modifiedAt: match[4].trim() }];
  });
}

function getOllamaModelsDirectory() {
  return process.env.OLLAMA_MODELS || path.join(os.homedir(), '.ollama', 'models');
}

async function getDiskCapacity(directory) {
  let existingPath = path.resolve(directory);
  while (existingPath !== path.dirname(existingPath)) {
    try {
      const stat = await fs.stat(existingPath);
      if (stat.isDirectory()) break;
      existingPath = path.dirname(existingPath);
    } catch {
      existingPath = path.dirname(existingPath);
    }
  }
  if (typeof fs.statfs === 'function') {
    try {
      const stat = await fs.statfs(existingPath);
      const blockSize = Number(stat.bsize || stat.frsize || 0);
      const freeBlocks = Number(stat.bavail ?? stat.bfree ?? 0);
      return { totalBytes: Number(stat.blocks) * blockSize, freeBytes: freeBlocks * blockSize };
    } catch { /* Try the optional systeminformation adapter. */ }
  }
  if (systemInformation?.fsSize) {
    try {
      const target = path.resolve(directory).toLowerCase();
      const disks = await systemInformation.fsSize();
      const disk = disks
        .filter((item) => typeof item.mount === 'string' && target.startsWith(path.resolve(item.mount).toLowerCase()))
        .sort((a, b) => b.mount.length - a.mount.length)[0];
      if (disk) return { totalBytes: Number(disk.size || 0), freeBytes: Number(disk.available || 0) };
    } catch { /* Disk usage is optional on unsupported filesystems. */ }
  }
  return null;
}

async function detectGpuName() {
  if (systemInformation?.graphics) {
    try {
      const graphics = await systemInformation.graphics();
      const controllers = (graphics.controllers || []).map((controller) => controller.model || controller.name).filter(Boolean);
      if (controllers.length) return [...new Set(controllers)].join(' · ');
    } catch { /* Use OS-specific fallback below. */ }
  }

  const fallbackCommands = process.platform === 'win32'
    ? [
        ['nvidia-smi', ['--query-gpu=name', '--format=csv,noheader']],
        ['powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name) -join "; "']],
      ]
    : process.platform === 'darwin'
      ? [['system_profiler', ['SPDisplaysDataType']]]
      : [['nvidia-smi', ['--query-gpu=name', '--format=csv,noheader']], ['lspci', ['-mm']]];

  for (const [command, args] of fallbackCommands) {
    try {
      const result = await execFileAsync(command, args, { timeout: 8_000, windowsHide: true, maxBuffer: 1024 * 1024 });
      const lines = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const gpuLines = process.platform === 'linux' && command === 'lspci'
        ? lines.filter((line) => /VGA compatible controller|3D controller|Display controller/i.test(line))
        : lines;
      if (gpuLines.length) return gpuLines.slice(0, 3).join(' · ');
    } catch { /* GPU utilities are optional on many machines. */ }
  }
  return 'Not detected';
}

async function detectWindowsGpu() {
  if (process.platform !== 'win32') return null;
  try {
    const script = 'Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM | ConvertTo-Json -Compress';
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      timeout: 8_000, windowsHide: true, maxBuffer: 1024 * 1024,
    });
    const parsed = JSON.parse(String(stdout || 'null'));
    const controllers = Array.isArray(parsed) ? parsed : [parsed];
    const controller = controllers.find((item) => item && item.Name);
    if (!controller) return null;
    return { name: String(controller.Name), vramBytes: Number(controller.AdapterRAM) || 0 };
  } catch (error) {
    console.warn('[hardware] PowerShell GPU detection failed:', error.message);
    return null;
  }
}

async function getMachineSnapshot() {
  let totalRamBytes = os.totalmem();
  let freeRamBytes = os.freemem();
  if (systemInformation?.mem) {
    try {
      const memory = await systemInformation.mem();
      totalRamBytes = Number(memory.total || totalRamBytes);
      freeRamBytes = Number(memory.available || memory.free || freeRamBytes);
    } catch { /* Keep the Node.js os values. */ }
  }
  const windowsGpu = await detectWindowsGpu();
  const gpuName = windowsGpu?.name || await detectGpuName();
  let gpuVramBytes = windowsGpu?.vramBytes || 0;
  if (!gpuVramBytes && systemInformation?.graphics) {
    try {
      const graphics = await systemInformation.graphics();
      const controller = (graphics.controllers || []).find((item) => Number(item.vram || 0) > 0);
      if (controller) gpuVramBytes = Number(controller.vram) * 1024 * 1024;
    } catch { /* VRAM reporting varies by operating system and driver. */ }
  }
  const cpuCores = Math.max(1, os.cpus()?.length || 1);
  const integratedGpu = /integrated|uhd|iris|radeon graphics|vega graphics|microsoft basic/i.test(gpuName) || gpuVramBytes < 1024 ** 3;
  const totalRamGb = totalRamBytes / (1024 ** 3);
  const tier = totalRamGb <= 8 || integratedGpu ? 'low' : totalRamGb >= 32 ? 'high' : 'medium';
  return {
    totalRamBytes,
    freeRamBytes,
    gpuName,
    gpuVramBytes,
    cpuCores,
    tier,
    tierLabel: tier === 'low' ? 'Low' : tier === 'high' ? 'High' : 'Medium',
    recommendedNumCtx: tier === 'high' ? LOCAL_OLLAMA_LARGE_NUM_CTX : LOCAL_OLLAMA_MIN_NUM_CTX,
    platform: `${os.type()} ${os.release()}`,
    modelDirectory: getOllamaModelsDirectory(),
  };
}

const LOCAL_OLLAMA_MIN_NUM_CTX = 8192;
const LOCAL_OLLAMA_LARGE_NUM_CTX = 16384;
const LOCAL_OLLAMA_OUTPUT_RESERVE_TOKENS = 1280;
const LOCAL_CONTEXT_TRUNCATION_MARKER = '… [earlier conversation truncated to fit the local model context window]';

// Conservative estimate: Turkish/code text can sit near 2-3 chars per token.
function estimateOllamaTokens(value) {
  const text = String(value || '');
  return text ? Math.ceil(text.length / 2.5) : 0;
}

function truncateOllamaText(value, maxTokens, marker = '\n… [context truncated to fit the local model]') {
  const text = String(value || '');
  if (maxTokens <= 0) return '';
  if (estimateOllamaTokens(text) <= maxTokens) return text;
  const maxChars = Math.max(0, Math.floor(maxTokens * 2.5) - marker.length - 1);
  return `${text.slice(0, maxChars)}${marker}`;
}

function packOllamaMessages(messages, contextWindow, reserveTokens = LOCAL_OLLAMA_OUTPUT_RESERVE_TOKENS) {
  const windowSize = Math.floor(Number(contextWindow) || LOCAL_OLLAMA_MIN_NUM_CTX);
  const contentBudget = Math.max(1, windowSize - Math.min(windowSize >> 1, reserveTokens) - estimateOllamaTokens(LOCAL_CONTEXT_TRUNCATION_MARKER) - 64);
  const normalized = (Array.isArray(messages) ? messages : [])
    .filter((message) => message && typeof message.content === 'string')
    .map((message) => {
      // Preserve per-message extras (e.g. the vision `images` array) so packing
      // never silently strips attached images from a retained turn.
      const entry = { ...message, role: String(message.role || 'user'), content: message.content };
      return entry;
    });
  if (!normalized.length) return [];

  const systemContent = truncateOllamaText(
    normalized.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n'),
    Math.floor(contentBudget * 0.6)
  );
  const conversational = normalized.filter((message) => message.role !== 'system');
  let remaining = contentBudget - estimateOllamaTokens(systemContent);
  const selected = [];
  for (const message of [...conversational].reverse()) {
    if (selected.length >= 23 || remaining <= 24) break;
    const tokens = estimateOllamaTokens(message.content);
    if (tokens <= remaining) {
      selected.push(message);
      remaining -= tokens;
      continue;
    }
    const truncated = truncateOllamaText(message.content, remaining - 8);
    if (truncated) selected.push({ ...message, content: truncated });
    break;
  }
  selected.reverse();
  const droppedHistory = selected.length < conversational.length;
  const packed = [];
  if (systemContent) packed.push({ role: 'system', content: droppedHistory ? `${systemContent}\n\n${LOCAL_CONTEXT_TRUNCATION_MARKER}` : systemContent });
  else if (droppedHistory) packed.push({ role: 'system', content: LOCAL_CONTEXT_TRUNCATION_MARKER });
  return [...packed, ...selected];
}

function getOllamaRuntimeOptions(machine, fastPath = false) {
  const tier = machine?.tier || 'medium';
  const cpuCores = Math.max(1, Number(machine?.cpuCores || os.cpus()?.length || 1));
  const gpuVramGb = Number(machine?.gpuVramBytes || 0) / (1024 ** 3);
  const integratedGpu = /integrated|uhd|iris|radeon graphics|vega graphics|microsoft basic/i.test(machine?.gpuName || '') || gpuVramGb < 1;
  return {
    // Never come back with a 2k/4k window: the agent prompt alone is larger.
    num_ctx: !fastPath && tier === 'high' ? LOCAL_OLLAMA_LARGE_NUM_CTX : LOCAL_OLLAMA_MIN_NUM_CTX,
    num_gpu: integratedGpu ? 0 : tier === 'high' ? 999 : Math.max(8, Math.floor(gpuVramGb * 8)),
    num_thread: tier === 'low' ? Math.max(2, cpuCores - 1) : Math.max(2, Math.min(cpuCores, tier === 'high' ? 12 : 8)),
    keep_alive: '15m',
    temperature: 0.1,
    top_p: 0.9,
    repeat_penalty: 1.05,
  };
}

async function readOllamaConfig() {
  try { return JSON.parse(await fs.readFile(ollamaConfigPath, 'utf8')); } catch { return {}; }
}

async function saveOllamaBinary(binaryPath) {
  const normalized = path.resolve(String(binaryPath || ''));
  await fs.writeFile(ollamaConfigPath, JSON.stringify({ binaryPath: normalized, updatedAt: new Date().toISOString() }, null, 2), { encoding: 'utf8', mode: 0o600 });
  return normalized;
}

async function discoverOllamaBinary() {
  const config = await readOllamaConfig();
  const candidates = [];
  if (config.binaryPath) candidates.push(config.binaryPath);
  try {
    const result = await execFileAsync(process.platform === 'win32' ? 'where.exe' : 'which', ['ollama'], { timeout: 4_000, windowsHide: true, maxBuffer: 64 * 1024 });
    candidates.push(...String(result.stdout || '').split(/\r?\n/).map((value) => value.trim()).filter(Boolean));
  } catch {}
  if (process.platform === 'win32') {
    candidates.push(path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'));
    candidates.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Ollama', 'ollama.exe'));
  } else {
    candidates.push('/usr/local/bin/ollama', '/opt/homebrew/bin/ollama');
  }
  for (const candidate of candidates) {
    try {
      if (candidate && fsSync.existsSync(candidate) && fsSync.statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return null;
}

async function runOllama(args, timeout = 30_000) {
  const binary = await discoverOllamaBinary();
  if (!binary) return { success: false, stdout: '', stderr: '', error: 'Ollama executable not found. Browse for Ollama or install it, then try again.' };
  return new Promise((resolve) => {
    execFile(binary, args, { timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ success: !error, stdout: String(stdout || ''), stderr: String(stderr || ''), error: error ? error.message : '' });
    });
  });
}

function ollamaBaseUrl() {
  if (workspaceSettings?.localOnly) return 'http://127.0.0.1:11434';
  return (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
}

let ollamaWakePromise = null;
async function ensureOllamaReady({ startIfMissing = true } = {}) {
  const binary = await discoverOllamaBinary();
  const probe = async () => {
    const response = await fetch(`${ollamaBaseUrl()}/api/tags`, { signal: AbortSignal.timeout(900) });
    return response.ok;
  };
  try { if (await probe()) return { success: true, running: true, started: false }; } catch {}
  if (!startIfMissing) return { success: false, running: false, started: false, binaryPath: binary, error: 'Could not connect to Ollama at 127.0.0.1:11434.' };
  if (!binary) return { success: false, running: false, started: false, error: 'Ollama executable not found. Browse for Ollama or install it, then try again.', code: 'OLLAMA_NOT_FOUND', action: 'install' };
  if (!ollamaWakePromise) {
    ollamaWakePromise = (async () => {
      try {
        const child = spawn(binary, ['serve'], { detached: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, OLLAMA_KV_CACHE_TYPE: 'f16', OLLAMA_NO_CLOUD: '1' } });
        child.unref();
      } catch {
        return { success: false, running: false, started: false, error: 'Could not start Ollama. Browse for the executable or install Ollama, then try again.', code: 'OLLAMA_NOT_FOUND', action: 'install' };
      }
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        try { if (await probe()) return { success: true, running: true, started: true, binaryPath: binary }; } catch {}
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      return { success: false, running: false, started: true, binaryPath: binary, error: 'Ollama did not become ready within 8 seconds. Start Ollama and try again.', code: 'OLLAMA_UNREACHABLE', action: 'start' };
    })().finally(() => { ollamaWakePromise = null; });
  }
  return ollamaWakePromise;
}

ipcMain.handle('ollama:get-binary', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const config = await readOllamaConfig();
  return { success: true, path: await discoverOllamaBinary(), customPath: config.binaryPath || '' };
});

ipcMain.handle('ollama:browse-binary', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Ollama executable',
    properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'Ollama executable', extensions: ['exe'] }] : [{ name: 'Executable', extensions: ['*'] }],
  });
  if (result.canceled || !result.filePaths[0]) return { success: false, canceled: true };
  try {
    const selected = result.filePaths[0];
    if (!(await fs.stat(selected)).isFile()) throw new Error('Selected Ollama path is not a file.');
    return { success: true, path: await saveOllamaBinary(selected) };
  } catch (error) { return { success: false, error: error.message || 'Could not save the Ollama path.' }; }
});

function downloadFile(url, targetPath, onProgress) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) return downloadFile(response.headers.location, targetPath, onProgress).then(resolve, reject);
      if (response.statusCode !== 200) return reject(new Error(`Ollama download failed with HTTP ${response.statusCode}.`));
      const total = Number(response.headers['content-length'] || 0); let received = 0;
      const output = fsSync.createWriteStream(targetPath);
      response.on('data', (chunk) => { received += chunk.length; onProgress(total ? Math.round(received / total * 100) : 0); });
      response.pipe(output); output.on('finish', () => output.close(() => resolve(targetPath))); output.on('error', reject);
    });
    request.on('error', reject);
  });
}

ipcMain.handle('ollama:install', async (event) => {
  if (workspaceSettings?.localOnly) return {success:false,error:'Downloads are disabled in local-only mode.'};
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const sendProgress = (payload) => { try { if (!event.sender.isDestroyed()) event.sender.send('ollama:install-progress', payload); } catch {} };
  try {
    const tempRoot = await fs.mkdtemp(path.join(app.getPath('temp'), 'turaen-ollama-'));
    const filename = process.platform === 'win32' ? 'OllamaSetup.exe' : process.platform === 'darwin' ? 'Ollama-darwin.zip' : 'ollama-install.sh';
    const target = path.join(tempRoot, filename);
    const url = process.platform === 'win32' ? 'https://ollama.com/download/OllamaSetup.exe' : process.platform === 'darwin' ? 'https://ollama.com/download/Ollama-darwin.zip' : 'https://ollama.com/install.sh';
    sendProgress({ status: 'downloading', percent: 0, message: 'Downloading Ollama…' });
    await downloadFile(url, target, (percent) => sendProgress({ status: 'downloading', percent, message: `Downloading Ollama… ${percent}%` }));
    if (process.platform === 'win32') spawn(target, [], { detached: true, windowsHide: false, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
    else spawn('sh', [target], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
    sendProgress({ status: 'launched', percent: 100, message: 'Installer launched. Waiting for Ollama…' });
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) { const ready = await ensureOllamaReady(); if (ready.success) return { success: true, path: ready.binaryPath }; await new Promise((resolve) => setTimeout(resolve, 1000)); }
    return { success: false, error: 'Ollama installer launched, but the runtime is not ready yet.' };
  } catch (error) { sendProgress({ status: 'error', percent: 0, message: error.message }); return { success: false, error: error.message || 'Could not install Ollama.' }; }
});

async function listOllamaModelsHttp() {
  const response = await fetch(`${ollamaBaseUrl()}/api/tags`, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`Ollama API returned ${response.status}.`);
  const payload = await response.json();
  return (payload.models || []).map((model) => ({
    name: String(model.name || model.model || ''),
    id: String(model.digest || ''),
    sizeBytes: Number(model.size || 0),
    modifiedAt: String(model.modified_at || ''),
  })).filter((model) => model.name);
}

async function listOllamaModels() {
  const ready = await ensureOllamaReady();
  if (!ready.success) return { success: false, models: [], error: ready.error };
  try { return { success: true, models: await listOllamaModelsHttp(), source: 'http' }; }
  catch (httpError) {
    const result = await runOllama(['list'], 20_000);
    if (result.success) return { success: true, models: parseOllamaList(result.stdout), source: 'cli' };
    return { success: false, models: [], error: result.stderr || result.error || httpError.message || 'Ollama is unavailable.' };
  }
}

ipcMain.handle('models:get-machine', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    return { success: true, machine: await getMachineSnapshot() };
  } catch (error) {
    return { success: false, error: error.message || 'Could not read hardware details.' };
  }
});
ipcMain.handle('ollama:ensure-ready', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  return ensureOllamaReady();
});
ipcMain.handle('models:get-runtime-status', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, ollama: false, lmStudio: false };
  const ollamaResult = await listOllamaModels();
  let lmStudio = false;
  try {
    const response = await fetch('http://127.0.0.1:1234/v1/models', { signal: AbortSignal.timeout(1500) });
    lmStudio = response.ok;
  } catch { lmStudio = false; }
  return { success: true, ollama: ollamaResult.success, lmStudio };
});

ipcMain.removeHandler('hardware:get-profile');
ipcMain.handle('hardware:get-profile', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    const machine = await getMachineSnapshot();
    return { success: true, profile: { ...machine, tierDescription: `${machine.tierLabel} hardware profile · ${machine.recommendedNumCtx} token context` } };
  } catch (error) {
    return { success: false, error: error.message || 'Could not profile this machine.' };
  }
});

ipcMain.handle('subscription:get', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  return { success: true, state: await readSubscription() };
});

ipcMain.handle('subscription:set', async (event, state = {}) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try { return { success: true, state: await writeSubscription(state) }; }
  catch (error) { return { success: false, error: error.message || 'Could not save subscription state.' }; }
});

ipcMain.removeHandler('models:get-hub-catalog');
ipcMain.handle('models:get-hub-catalog', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const machine = await getMachineSnapshot();
  const listing = await listOllamaModels();
  const installed = new Set(listing.success ? listing.models.map((model) => model.name) : []);
  const catalog = [
    ['Qwen 2.5 Coder · 1.5B', 'qwen2.5-coder:1.5b', 'Qwen', 'low', '1.0 GB', '1.5B', 2048, 'Ultra-lightweight coding model', true],
    ['Qwen 2.5 Coder · 3B', 'qwen2.5-coder:3b', 'Qwen', 'low', '2.0 GB', '3B', 4096, 'Fast coding model for low-memory devices', true],
    ['Llama 3.2 · 3B', 'llama3.2:3b', 'Meta', 'low', '2.0 GB', '3B', 4096, 'Lightweight general assistant', true],
    ['Qwen 2.5 Coder · 7B', 'qwen2.5-coder:7b', 'Qwen', 'medium', '4.7 GB', '7B', 8192, 'Balanced repository coding model', true],
    ['Qwen 2.5 Coder · 14B', 'qwen2.5-coder:14b', 'Qwen', 'high', '9.0 GB', '14B', 8192, 'Larger model for involved refactors', false],
    ['DeepSeek Coder V2 · 16B', 'deepseek-coder-v2:16b', 'DeepSeek', 'high', '8.9 GB', '16B', 8192, 'Mixture-of-experts coding model', false],
    ['CodeGemma · 7B', 'codegemma:7b', 'Google', 'medium', '5.0 GB', '7B', 8192, 'Compact code generation model', false],
  ].map(([name, modelTag, family, tier, downloadSizeApprox, parameters, contextWindow, description, recommended], index) => ({
    id: `catalog-${index + 1}`,
    name, modelTag, family, tier, downloadSizeApprox, parameters, contextWindow, description, recommended,
    installed: installed.has(modelTag),
  }));
  return { success: true, catalog, machine };
});

ipcMain.handle('ollama:list', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const result = await listOllamaModels();
  if (!result.success) return { success: false, error: result.error || 'Ollama is unavailable.' };
  const models = result.models;
  const modelBytes = models.reduce((total, model) => total + model.sizeBytes, 0);
  const disk = await getDiskCapacity(getOllamaModelsDirectory());
  const totalBytes = disk?.totalBytes || 0;
  const freeBytes = disk?.freeBytes || 0;
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  return {
    success: true,
    models,
    storage: {
      totalBytes,
      freeBytes,
      modelBytes,
      otherBytes: Math.max(0, usedBytes - modelBytes),
      path: getOllamaModelsDirectory(),
    },
  };
});

ipcMain.handle('ollama:pull', async (event, modelName) => {
  if (workspaceSettings?.localOnly) return {success:false,error:'Model downloads are disabled in local-only mode.'};
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  if (!RECOMMENDED_OLLAMA_MODELS.has(modelName)) return { success: false, error: 'This model is not in the approved catalog.' };
  if (activeModelPulls.has(modelName)) return { success: false, error: 'This model is already downloading.' };
  activeModelPulls.add(modelName);
  const sendProgress = (payload) => {
    try { if (!event.sender.isDestroyed()) event.sender.send('ollama:pull-progress', { modelName, ...payload }); } catch {}
  };
  try {
    sendProgress({ percent: 0, status: 'starting', message: 'Connecting to Ollama…' });
    try {
      const response = await fetch(`${ollamaBaseUrl()}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelName, stream: true }),
      });
      if (!response.ok || !response.body) throw new Error(`Ollama pull API returned ${response.status}.`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let pullComplete = false;
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const item = JSON.parse(line);
          if (item.error) throw new Error(item.error);
          if (item.status === 'success') pullComplete = true;
          const total = Number(item.total || 0);
          const completed = Number(item.completed || 0);
          const percent = total > 0 ? Math.min(99, Math.round(completed / total * 100)) : 0;
          sendProgress({ percent, status: item.status === 'success' ? 'complete' : 'pulling', message: String(item.status || 'Downloading model layers…') });
        }
        if (done) break;
      }
      if (buffer.trim()) {
        const item = JSON.parse(buffer);
        if (item.error) throw new Error(item.error);
        if (item.status === 'success') pullComplete = true;
      }
      if (!pullComplete) throw new Error('Ollama closed the pull stream before reporting completion.');
      sendProgress({ percent: 100, status: 'complete', message: 'Download complete' });
      return { success: true };
    } catch (httpError) {
      sendProgress({ percent: 0, status: 'pulling', message: 'HTTP pull unavailable; trying Ollama CLI…' });
      const result = await new Promise((resolve) => {
        let outputBuffer = '';
        let lastMessage = '';
        let child;
        try { child = spawn('ollama', ['pull', modelName], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
        catch (error) { resolve({ success: false, error: error.message }); return; }
        const consume = (chunk) => {
          outputBuffer += String(chunk);
          const lines = outputBuffer.split(/\r\n|\n|\r/);
          outputBuffer = lines.pop() || '';
          for (const line of lines) {
            const cleaned = line.trim();
            if (!cleaned) continue;
            lastMessage = cleaned;
            const matches = [...cleaned.matchAll(/(\d+(?:\.\d+)?)%/g)];
            sendProgress({ percent: matches.length ? Math.min(100, Number(matches.at(-1)[1])) : 0, status: 'pulling', message: cleaned.slice(0, 160) });
          }
        };
        child.stdout.setEncoding('utf8').on('data', consume);
        child.stderr.setEncoding('utf8').on('data', consume);
        child.once('error', (error) => resolve({ success: false, error: error.message }));
        child.once('close', (code) => {
          if (code === 0) resolve({ success: true });
          else resolve({ success: false, error: lastMessage || `ollama pull exited with code ${code}; API error: ${httpError.message}` });
        });
      });
      if (result.success) sendProgress({ percent: 100, status: 'complete', message: 'Download complete' });
      else sendProgress({ percent: 0, status: 'error', message: result.error });
      return result;
    }
  } finally {
    activeModelPulls.delete(modelName);
  }
});

ipcMain.handle('ollama:load', async (event, modelName) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  if (typeof modelName !== 'string' || !/^[a-zA-Z0-9._:/-]{1,120}$/.test(modelName)) return { success: false, error: 'Invalid model name.' };
  const listing = await listOllamaModels();
  if (!listing.success || !listing.models.some((model) => model.name === modelName)) {
    return { success: false, error: 'Download this model before loading it.' };
  }
  try {
    const { loopbackOrigin, inspectLocalModel } = require('./dist/autonomous/local-ollama-runtime');
    const origin = loopbackOrigin(ollamaBaseUrl());
    const signal = AbortSignal.timeout(300_000);
    const num_ctx = Math.min(LOCAL_OLLAMA_MIN_NUM_CTX, await inspectLocalModel(origin, modelName, signal));
    const response = await fetch(`${origin}/api/generate`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelName, prompt: '', stream: false, keep_alive: '10m', options: { num_ctx } }),
      signal,
    });
    if (!response.ok) throw new Error(`Ollama returned ${response.status}.`);
    activeOllamaModel = modelName;
    return { success: true, modelName };
  } catch (error) {
    return { success: false, error: error.message || 'Could not load the model from Ollama.' };
  }
});

ipcMain.handle('ollama:delete', async (event, modelName) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  if (typeof modelName !== 'string' || !/^[a-zA-Z0-9._:/-]{1,120}$/.test(modelName)) return { success: false, error: 'Invalid model name.' };
  const listing = await listOllamaModels();
  if (!listing.success || !listing.models.some((model) => model.name === modelName)) {
    return { success: false, error: 'That model is not installed.' };
  }
  let deleteResult = { success: false };
  try {
    const response = await fetch(`${ollamaBaseUrl()}/api/delete`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: modelName }), signal: AbortSignal.timeout(60_000) });
    deleteResult = { success: response.ok, error: response.ok ? '' : `Ollama returned ${response.status}.` };
  } catch (error) { deleteResult.error = error.message; }
  if (!deleteResult.success) {
    const result = await runOllama(['rm', modelName], 60_000);
    deleteResult = { success: result.success, error: result.stderr || result.error || deleteResult.error };
  }
  if (!deleteResult.success) return { success: false, error: deleteResult.error || `Could not remove ${modelName}.` };
  if (activeOllamaModel === modelName) {
    const remaining = listing.models.filter((model) => model.name !== modelName);
    activeOllamaModel = remaining[0]?.name || process.env.OLLAMA_MODEL || 'ui-llama';
  }
  return { success: true };
});

function resolveInsideWorkspace(rootPath, requestedPath) {
  const root = path.resolve(rootPath);
  const candidate = path.resolve(root, requestedPath);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    throw new Error('Path is outside the selected workspace');
  }

  return candidate;
}

const grantsPath = path.join(userDataPath, 'workspace-grants.json');
const grantedRoots = new Set();
if (fsSync.existsSync(grantsPath)) {
  try {
    const roots = JSON.parse(fsSync.readFileSync(grantsPath, 'utf8'));
    if (!Array.isArray(roots) || !roots.every(root => typeof root === 'string' && path.isAbsolute(root))) throw new Error('Invalid grants');
    for (const root of roots) grantedRoots.add(root);
  } catch {
    console.warn('[workspace] Could not restore folder permissions. Re-select folders to grant access.');
  }
}
if (demoWorkspace) grantedRoots.add(fsSync.realpathSync(demoWorkspace));
async function requireWorkspace(event, raw) {
  if (!isTrustedModelRenderer(event) || typeof raw !== 'string' || !path.isAbsolute(raw)) throw new Error('Select a workspace folder first.');
  const root = await fs.realpath(raw);
  if (!grantedRoots.has(root)) throw new Error('Re-select this folder in the native workspace picker to allow access.');
  return root;
}
async function selectedTarget(event, root, file, writing = false) {
  return require('./dist/autonomous/workspace-authority').workspaceTarget(await requireWorkspace(event, root), file, writing);
}

function getTerminalSession(event, id = 'default') {
  if (!isTrustedModelRenderer(event)) throw new Error('Untrusted terminal renderer');
  return terminalSessions.get(`${event.sender.id}:${id}`);
}

async function startTerminalSession(event, { id = 'default', cwd, workspaceRoot, shell: requestedShell } = {}) {
  if (!isTrustedModelRenderer(event)) throw new Error('Untrusted terminal renderer');
  const key = `${event.sender.id}:${id}`;
  activeTerminalIds.set(event.sender.id, id);
  const root = workspaceRoot || cwd ? await requireWorkspace(event, workspaceRoot || cwd) : os.homedir();
  const workingDirectory = workspaceRoot ? await selectedTarget(event, root, cwd || '.') : root;
  const existing = terminalSessions.get(key);
  if (existing && existing.cwd === workingDirectory && existing.shellName === (requestedShell || 'PowerShell') && !existing.exited) return { success: true, id, initialOutput: existing.buffer.slice(-50000), cwd: existing.cwd };
  if (existing) { try { existing.kill(); } catch {} terminalSessions.delete(key); }
  const isWindows = process.platform === 'win32';
  let shell = isWindows ? 'powershell.exe' : (process.env.SHELL || '/bin/bash');
  let shellArgs = isWindows ? ['-NoLogo', '-NoProfile'] : ['-i'];
  if (isWindows && requestedShell === 'CMD') { shell = process.env.COMSPEC || 'cmd.exe'; shellArgs = []; }
  if (isWindows && requestedShell === 'WSL') { shell = 'wsl.exe'; shellArgs = []; }
  if (isWindows && requestedShell === 'Git Bash') {
    const candidates = [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe'), path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe')];
    shell = candidates.find((candidate) => require('fs').existsSync(candidate)) || 'bash.exe';
    shellArgs = ['--login', '-i'];
  }
  activeShells.set(event.sender.id, requestedShell || 'PowerShell');
  let child = null;
  let pty = false;
  if (nodePty) {
    try {
      child = nodePty.spawn(shell, shellArgs, {
        cwd: workingDirectory, cols: 100, rows: 24, name: 'xterm-256color',
        env: { ...require('./dist/autonomous/workspace-authority').workspaceEnvironment(process.env), TERM: 'xterm-256color' },
      });
      pty = true;
    } catch (error) {
      console.warn('[terminal] node-pty unavailable, using piped shell fallback:', error.message);
    }
  }
  if (!child) child = spawn(shell, isWindows ? [...shellArgs, ...(requestedShell === 'CMD' || requestedShell === 'WSL' || requestedShell === 'Git Bash' ? [] : ['-Command', '-'])] : ['--noprofile', '--norc', '-i'],
    { cwd: workingDirectory, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...require('./dist/autonomous/workspace-authority').workspaceEnvironment(process.env), TERM: 'xterm-256color' } });
  const session = {
    child, pty, key, id, cwd: workingDirectory, workspaceRoot: root, shell, shellName: requestedShell || (isWindows && /cmd\.exe$/i.test(shell) ? 'CMD' : 'PowerShell'), buffer: '', exited: false,
    write: (data) => pty ? child.write(String(data)) : child.stdin.write(String(data)),
    resize: (cols, rows) => { if (pty) child.resize(Math.max(2, cols | 0), Math.max(1, rows | 0)); },
    kill: () => { session.exited = true; try { child.kill(); } catch {} },
  };
  terminalSessions.set(key, session);
  const forward = (chunk) => {
    const text = String(chunk);
    session.buffer = (session.buffer + text).slice(-250000);
    event.sender.send('terminal.incomingData', { id, data: text });
    for (const [commandId, pending] of pendingTerminalCommands) {
      if (pending.key !== key) continue;
      pending.output += text;
      const marker = `__IDEAAI_COMMAND_DONE:${commandId}:`;
      const index = pending.output.indexOf(marker);
      if (index >= 0) {
        const tail = pending.output.slice(index + marker.length);
        const match = tail.match(/(-?\d+)/);
        const fullOutput = pending.output.slice(0, index);
        pendingTerminalCommands.delete(commandId);
        clearTimeout(pending.timer);
        pending.resolve({ success: Boolean(match && Number(match[1]) === 0), stdout: fullOutput, stderr: '', error: match && Number(match[1]) !== 0 ? `Command exited with code ${match[1]}` : null });
      }
    }
  };
  if (pty) child.onData(forward);
  else { child.stdout.on('data', forward); child.stderr.on('data', forward); }
  const onExit = () => {
    session.exited = true;
    if (terminalSessions.get(key) === session) terminalSessions.delete(key);
    if (!event.sender.isDestroyed()) event.sender.send('terminal.incomingData', { id, data: '\r\n[Shell exited]\r\n' });
  };
  if (pty) child.onExit(onExit);
  else { child.on('error', (error) => event.sender.send('terminal.incomingData', { id, data: `\r\nTerminal error: ${error.message}\r\n` })); child.on('exit', onExit); }
  return { success: true, id, cwd: workingDirectory, initialOutput: '' };
}

ipcMain.handle('terminal.start', async (event, options) => {
  try { return await startTerminalSession(event, options || {}); }
  catch (error) { return { success: false, error: error.message }; }
});
ipcMain.handle('workspace:startup', (event) => {
  if (!isTrustedModelRenderer(event)) throw new Error('Untrusted workspace renderer');
  return {
    workspace: demoWorkspace || null,
    preferAstra: !app.isPackaged && Boolean(process.env.AZURE_OPENAI_RESPONSES_ENDPOINT?.trim() && process.env.AZURE_FOUNDRY_API_KEY?.trim()),
  };
});
ipcMain.handle('workspace.get-git-branch', async (event, rootPath) => {
  if (!isTrustedModelRenderer(event)) return { success: false, branch: 'main' };
  try {
    const root = await requireWorkspace(event, rootPath);
    const { stdout } = await runGit(root, ['branch', '--show-current'], 5000);
    return { success: true, branch: stdout.trim() || 'detached' };
  } catch { return { success: false, branch: 'main' }; }
});

function runGit(rootPath, args, timeout = 15_000) {
  return execFileAsync('git', args, { cwd: path.resolve(rootPath), env: require('./dist/autonomous/workspace-authority').workspaceEnvironment(process.env), windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 });
}

function parseGitRemote(remote) {
  const value = String(remote || '').trim().replace(/\.git$/, '');
  const match = value.match(/github\.com[/:]([^/]+)\/([^/]+)$/i);
  return match ? { owner: match[1], name: match[2], fullName: `${match[1]}/${match[2]}` } : null;
}

async function getGitHubCliStatus() {
  try {
    const result = await execFileAsync('gh', ['auth', 'status', '--hostname', 'github.com'], { windowsHide: true, timeout: 8_000, maxBuffer: 512 * 1024 });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    const account = output.match(/Logged in to github\.com account ([^\s(]+)/i)?.[1] || '';
    return { authenticated: true, account, source: 'gh' };
  } catch { return { authenticated: false, account: '', source: 'none' }; }
}

async function getGitStatus(rootPath) {
  const root = path.resolve(rootPath);
  const [branchResult, remoteResult, statusResult, identityResult] = await Promise.all([
    runGit(root, ['branch', '--show-current']),
    runGit(root, ['remote', 'get-url', 'origin']).catch(() => ({ stdout: '' })),
    runGit(root, ['status', '--porcelain=v1', '--branch']),
    runGit(root, ['config', '--get-regexp', '^user\\.(name|email)$']).catch(() => ({ stdout: '' })),
  ]);
  const branch = String(branchResult.stdout || '').trim() || 'detached';
  const remote = String(remoteResult.stdout || '').trim();
  let ahead = 0;
  let behind = 0;
  try {
    const counts = await runGit(root, ['rev-list', '--left-right', '--count', '@{upstream}...HEAD']);
    [behind, ahead] = String(counts.stdout || '0 0').trim().split(/\s+/).map((value) => Number(value) || 0);
  } catch {}
  const cli = await getGitHubCliStatus();
  const token = await getGithubToken();
  return {
    success: true,
    branch,
    repository: parseGitRemote(remote),
    remote: remote.replace(/^(https?:\/\/)[^/]*@/i, '$1'),
    ahead,
    behind,
    dirty: String(statusResult.stdout || '').split(/\r?\n/).some((line) => /^[ MARC?][MARCDU?]/.test(line)),
    identity: String(identityResult.stdout || '').trim(),
    github: { ...cli, authenticated: cli.authenticated || Boolean(token), source: cli.authenticated ? cli.source : token ? 'pat' : 'none' },
  };
}

ipcMain.handle('github:get-auth', async (event) => {
  if (workspaceSettings?.localOnly) return {success:false,error:'GitHub is disabled in local-only mode.'};
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const token = await getGithubToken();
  const cli = await getGitHubCliStatus();
  return { success: true, configured: Boolean(token), authenticated: cli.authenticated || Boolean(token), account: cli.account || '', source: cli.authenticated ? cli.source : token ? 'pat' : 'none' };
});

ipcMain.handle('github:set-token', async (event, token) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    const value = String(token || '').trim();
    if (!value) {
      await fs.rm(githubConfigPath, { force: true });
      return { success: true, configured: false };
    }
    if (!/^(gh[pousr]_|github_pat_)[A-Za-z0-9_]+$/.test(value)) return { success: false, error: 'Enter a valid GitHub token.' };
    await saveGithubToken(value);
    return { success: true, configured: true };
  } catch (error) { return { success: false, error: error.message || 'Could not save GitHub token.' }; }
});

ipcMain.handle('git_status', async (event, rootPath) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try { return await getGitStatus(await requireWorkspace(event, rootPath)); } catch (error) { return { success: false, error: error.message || 'Could not read Git status.' }; }
});

ipcMain.handle('git_diff', async (event, rootPath) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try { const result = await runGit(await requireWorkspace(event, rootPath), ['diff', 'HEAD'], 30_000); return { success: true, diff: result.stdout || '' }; }
  catch (error) { return { success: false, error: error.message || 'Could not read Git diff.' }; }
});

ipcMain.handle('git_create_branch', async (event, rootPath, branchName) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    const branch = String(branchName || '').trim().replace(/[^a-zA-Z0-9._/-]+/g, '-').replace(/^[-/]+|[-/]+$/g, '').slice(0, 80);
    if (!branch) return { success: false, error: 'A valid branch name is required.' };
    const result = await runGit(await requireWorkspace(event, rootPath), ['switch', '-c', branch]);
    return { success: true, branch, output: result.stdout || result.stderr || '' };
  } catch (error) { return { success: false, error: error.message || 'Could not create Git branch.' }; }
});

ipcMain.handle('git_commit', async (event, rootPath, message) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    const commitMessage = String(message || '').trim();
    if (!/^(feat|fix|refactor):\s+\S+/i.test(commitMessage)) return { success: false, error: 'Commit message must use feat:, fix:, or refactor:.' };
    rootPath = await requireWorkspace(event, rootPath);
    await runGit(rootPath, ['add', '-A']);
    const result = await runGit(rootPath, ['commit', '-m', commitMessage], 30_000);
    const hash = (await runGit(rootPath, ['rev-parse', '--short', 'HEAD'])).stdout.trim();
    return { success: true, message: commitMessage, hash, output: result.stdout || result.stderr || '' };
  } catch (error) { return { success: false, error: error.message || 'Could not create Git commit.' }; }
});

ipcMain.handle('git_push', async (event, rootPath, branchName) => {
  if (workspaceSettings?.localOnly) return {success:false,error:'Git push is disabled in local-only mode.'};
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    rootPath = await requireWorkspace(event, rootPath);
    const branch = String(branchName || '').trim() || (await runGit(rootPath, ['branch', '--show-current'])).stdout.trim();
    const result = await runGit(rootPath, ['push', '-u', '--', 'origin', branch], 60_000);
    return { success: true, branch, output: result.stdout || result.stderr || '' };
  } catch (error) { return { success: false, error: error.message || 'Could not push the Git branch.' }; }
});

ipcMain.handle('github_create_pr', async (event, rootPath, details = {}) => {
  if (workspaceSettings?.localOnly) return {success:false,error:'GitHub is disabled in local-only mode.'};
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    rootPath = await requireWorkspace(event, rootPath);
    const remote = String((await runGit(rootPath, ['remote', 'get-url', 'origin'])).stdout || '').trim();
    const repository = parseGitRemote(remote);
    if (!repository) throw new Error('The workspace origin is not a GitHub repository.');
    const token = await getGithubToken();
    const cliToken = token || (await execFileAsync('gh', ['auth', 'token'], { windowsHide: true, timeout: 8_000 })).stdout.trim();
    if (!cliToken) throw new Error('Authenticate GitHub in Settings or with gh auth login first.');
    const head = String(details.head || (await runGit(rootPath, ['branch', '--show-current'])).stdout.trim());
    const base = String(details.base || 'main');
    const response = await fetch(`https://api.github.com/repos/${repository.owner}/${repository.name}/pulls`, {
      method: 'POST',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cliToken}`, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: String(details.title || 'Turaen changes'), head, base, body: String(details.body || '') }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || `GitHub returned ${response.status}.`);
    return { success: true, url: payload.html_url, number: payload.number, title: payload.title, repository: repository.fullName };
  } catch (error) { return { success: false, error: error.message || 'Could not open GitHub Pull Request.' }; }
});

ipcMain.handle('nightshift:sync', async (event, payload = {}) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const state = await readNightshiftState();
  const endpoint = payload.remoteWorker?.endpoint ?? state.remoteWorker?.endpoint;
  const remoteToken = String(payload.remoteWorker?.token ?? await getNightshiftRemoteToken(endpoint));
  if (Array.isArray(payload.tasks)) state.queue = await Promise.all(payload.tasks.map(async task => ({ ...task, workspaceRoot: await requireWorkspace(event, task.workspaceRoot || payload.workspaceRoot), status: task.status || 'queued' })));
  if (payload.schedule) state.schedule = { ...state.schedule, ...payload.schedule };
  if (payload.remoteWorker) {
    state.remoteWorker = { ...state.remoteWorker, ...payload.remoteWorker, token: '' };
    if (payload.remoteWorker.token !== undefined) await saveNightshiftRemoteToken(String(payload.remoteWorker.token || ''), endpoint);
  }
  await writeNightshiftState(state);
  if (!workspaceSettings?.localOnly && workspaceSettings?.handoff !== 'local-only' && state.remoteWorker?.enabled && state.remoteWorker.endpoint) {
    try {
      const response = await fetch(`${String(state.remoteWorker.endpoint).replace(/\/$/, '')}/nightshift/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(remoteToken ? { Authorization: `Bearer ${remoteToken}` } : {}) }, body: JSON.stringify({ tasks: state.queue, schedule: state.schedule }) });
      if (!response.ok) throw new Error(`Remote worker returned ${response.status}.`);
      state.remoteSync = { status: 'synced', at: new Date().toISOString() };
      await writeNightshiftState(state);
    } catch (error) { state.remoteSync = { status: 'error', error: error.message, at: new Date().toISOString() }; await writeNightshiftState(state); }
  }
  return { success: true, state: { ...state, remoteWorker: { ...state.remoteWorker, token: state.remoteWorker?.token ? '••••••' : '' } } };
});

ipcMain.handle('nightshift:start', async (event, payload = {}) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const state = await readNightshiftState();
  if (Array.isArray(payload.tasks)) state.queue = payload.tasks.map((task) => ({ ...task, workspaceRoot: task.workspaceRoot || payload.workspaceRoot, ollamaModel: task.ollamaModel || payload.ollamaModel, status: 'queued' }));
  else if (payload.taskPrompt) state.queue = [{ id: `task-${Date.now()}`, title: payload.taskPrompt, verificationCommand: payload.defaultVerificationCommand || 'npm test', workspaceRoot: payload.workspaceRoot, ollamaModel: payload.ollamaModel, status: 'queued' }];
  for (const task of state.queue) task.workspaceRoot = await requireWorkspace(event, task.workspaceRoot);
  await writeNightshiftState(state);
  return spawnNightshiftDaemon(['--once']);
});

ipcMain.handle('nightshift:status', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const state = await readNightshiftState();
  const remoteToken = await getNightshiftRemoteToken(state.remoteWorker?.endpoint);
  if (!workspaceSettings?.localOnly && workspaceSettings?.handoff !== 'local-only' && state.remoteWorker?.enabled && state.remoteWorker.endpoint && remoteToken) {
    try {
      const response = await fetch(`${String(state.remoteWorker.endpoint).replace(/\/$/, '')}/nightshift/results`, { headers: { Authorization: `Bearer ${remoteToken}` } });
      if (response.ok) { state.remoteResults = await response.json(); await writeNightshiftState(state); }
    } catch {}
  }
  const runs = Object.values(state.runs || {});
  return { success: true, state, active: runs.find((run) => run.status === 'running') || null, daemonPid: nightshiftDaemonPid };
});

ipcMain.handle('nightshift:logs', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const state = await readNightshiftState();
  return { success: true, logs: state.logs || [], audit: state.audit || [] };
});

ipcMain.handle('nightshift:stop', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  if (nightshiftDaemonPid) { try { process.kill(nightshiftDaemonPid); } catch {} nightshiftDaemonPid = null; }
  const state = await readNightshiftState();
  for (const run of Object.values(state.runs || {})) if (run.status === 'running') run.status = 'aborted';
  await writeNightshiftState(state);
  return { success: true };
});

ipcMain.handle('nightshift:schedule', async (event, schedule = {}) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const state = await readNightshiftState();
  state.schedule = { ...state.schedule, ...schedule, enabled: schedule.enabled !== false };
  await writeNightshiftState(state);
  try { return await registerNightshiftSchedule(state.schedule); }
  catch (error) { return { success: false, error: error.message || 'Could not register the OS wake schedule.' }; }
});

ipcMain.handle('nightshift:test', async (event, options = {}) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const state = await readNightshiftState();
  await writeNightshiftState(state);
  const root = await requireWorkspace(event, options.workspaceRoot);
  const child = spawn(nightshiftNodeCommand(), [nightshiftDaemonPath, '--test', '--state', nightshiftStatePath, '--workspace', root, '--model', String(options.ollamaModel || 'qwen2.5-coder:3b')], { detached: true, windowsHide: true, stdio: 'ignore' });
  nightshiftDaemonPid = child.pid || null; child.unref(); startNightshiftLogPump();
  return { success: true, runId: `health-check-${Date.now()}` };
});
ipcMain.on('terminal.write', (event, { id = 'default', data } = {}) => {
  try { getTerminalSession(event, id)?.write(String(data || '')); }
  catch (error) { event.sender.send('terminal.incomingData', { id, data: `\r\n${error.message}\r\n` }); }
});
ipcMain.on('terminal.resize', (event, { id = 'default', cols, rows } = {}) => {
  try { getTerminalSession(event, id)?.resize(cols, rows); } catch {}
});
ipcMain.handle('terminal.close', (event, id = 'default') => {
  try {
    const session = getTerminalSession(event, id);
    if (session) { session.kill(); terminalSessions.delete(session.key); }
    if (activeTerminalIds.get(event.sender.id) === id) activeTerminalIds.set(event.sender.id, 'default');
    return { success: true };
  } catch (error) { return { success: false, error: error.message }; }
});
ipcMain.on('terminal.activate', (event, id = 'default') => {
  if (isTrustedModelRenderer(event)) activeTerminalIds.set(event.sender.id, String(id));
});

// Cap on stdout/stderr returned across IPC. A runaway command (a dev server
// logging for minutes, or a recursive listing of a huge tree) can produce
// multi-megabyte output; forwarding it whole freezes the renderer and blows the
// context window. We keep the tail (where errors usually appear) and a head
// slice, with an explicit truncation marker.
const COMMAND_OUTPUT_LIMIT = 60_000;
function truncateCommandOutput(value) {
  const text = String(value || '');
  if (text.length <= COMMAND_OUTPUT_LIMIT) return text;
  const head = text.slice(0, Math.floor(COMMAND_OUTPUT_LIMIT * 0.25));
  const tail = text.slice(-Math.floor(COMMAND_OUTPUT_LIMIT * 0.7));
  return `${head}\n… [output truncated: ${text.length - COMMAND_OUTPUT_LIMIT} characters omitted] …\n${tail}`;
}

function runCommandInTerminal(event, command, cwd, workspaceRoot, streamId) {
  return new Promise((resolve) => {
    const workingDirectory = workspaceRoot
      ? resolveInsideWorkspace(path.resolve(workspaceRoot), cwd || '.')
      : path.resolve(cwd || os.homedir());
    // `spawn` is imported at the top of this module.
    // Run through a real shell so pipes/quoting work, but with stdio detached:
    // stdin is `ignore`, so any command that tries to prompt for input (git
    // commit opening an editor, npm init, apt-get) receives EOF immediately and
    // fails fast instead of hanging until the timeout.
    let child;
    try {
      child = spawn(String(command || ''), {
        cwd: workingDirectory,
        shell: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...require('./dist/autonomous/workspace-authority').workspaceEnvironment(process.env), GIT_EDITOR: 'true', GIT_PAGER: 'cat', PAGER: 'cat', CI: '1', NO_COLOR: '1', TERM: 'dumb' },
      });
    } catch (error) {
      resolve({ success: false, stdout: '', stderr: '', error: String(error.message || '') });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    // Hard timeout shorter than the old 5-minute wait so a hung/watching process
    // cannot lock the agent turn; the wall-clock guard in the renderer is 180s.
    const timeoutMs = 120_000;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finish({
        success: false,
        stdout: truncateCommandOutput(stdout),
        stderr: truncateCommandOutput(stderr),
        error: `Command exceeded ${timeoutMs / 1000}s and was terminated.`,
      });
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      if (streamId && !event.sender.isDestroyed()) event.sender.send('workspace:command-output', { id: streamId, data: String(chunk) });
      // Keep a bounded buffer while streaming so memory stays flat on huge output.
      stdout = (stdout + String(chunk)).slice(-COMMAND_OUTPUT_LIMIT * 2);
    });
    child.stderr.on('data', (chunk) => {
      if (streamId && !event.sender.isDestroyed()) event.sender.send('workspace:command-output', { id: streamId, data: String(chunk) });
      stderr = (stderr + String(chunk)).slice(-COMMAND_OUTPUT_LIMIT * 2);
    });
    child.once('error', (error) => finish({ success: false, stdout: truncateCommandOutput(stdout), stderr: truncateCommandOutput(stderr), error: String(error.message || '') }));
    child.once('close', (code, signal) => {
      const exitCode = typeof code === 'number' ? code : undefined;
      finish({
        success: exitCode === 0,
        exitCode,
        stdout: truncateCommandOutput(stdout),
        stderr: truncateCommandOutput(stderr),
        error: exitCode === 0 ? undefined : (signal ? `Command terminated by ${signal}.` : `Command exited with code ${exitCode ?? 'unknown'}.`),
      });
    });
  });
}

const IGNORED_WORKSPACE_ENTRIES = new Set([
  '.git', 'node_modules', '.next', 'dist', 'build', 'release', 'coverage'
]);

async function collectWorkspaceEntries(rootPath, currentPath, entries, depth) {
  if (depth > 8 || entries.length >= 1000) return;
  const children = await fs.readdir(currentPath, { withFileTypes: true });
  for (const child of children) {
    if (child.isSymbolicLink() || IGNORED_WORKSPACE_ENTRIES.has(child.name)) continue;
    const absolutePath = path.join(currentPath, child.name);
    const relativePath = path.relative(rootPath, absolutePath) || child.name;
    if (child.isDirectory()) {
      entries.push({ path: relativePath, isDirectory: true });
      await collectWorkspaceEntries(rootPath, absolutePath, entries, depth + 1);
    } else {
      const stat = await fs.stat(absolutePath);
      entries.push({ path: relativePath, isDirectory: false, size: stat.size });
    }
    if (entries.length >= 1000) return;
  }
}

ipcMain.handle('inspect-workspace', async (event, rootPath) => {
  try {
    const resolvedRoot = await requireWorkspace(event, rootPath);
    const entries = [];
    await collectWorkspaceEntries(resolvedRoot, resolvedRoot, entries, 0);
    return { success: true, content: entries };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('read-file-in-workspace', async (event, rootPath, filePath, options) => {
  try {
    const resolvedPath = await selectedTarget(event, rootPath, filePath);
    if (options?.preview) {
      if (!isTrustedModelRenderer(event)) throw new Error('Untrusted preview.');
      const real = await fs.realpath(resolvedPath);
      resolveInsideWorkspace(await fs.realpath(rootPath), real);
      const stat = await fs.stat(real);
      if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('Not a bounded text file.');
      const text = await fs.readFile(real, 'utf8');
      if (/[\0\ufffd]/.test(text)) throw new Error('Not a UTF-8 file.');
      return { success: true, content: text.length > 32000 ? `${text.slice(0,32000)}\n… (preview truncated)` : text };
    }
    const stat = await fs.stat(resolvedPath);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error('Workspace reads require a text file of 8 MiB or less.');
    const content = await fs.readFile(resolvedPath, 'utf-8');
    if (options?.snapshot) return { success: true, content };
    const lines = content.split(/\r?\n/);
    const startLine = options && Number.isFinite(options.startLine) ? Math.max(1, Math.floor(options.startLine)) : undefined;
    const endLine = options && Number.isFinite(options.endLine) ? Math.floor(options.endLine) : undefined;

    // Explicit window request: return just the requested slice so a bounded read
    // of a huge file stays cheap.
    if (startLine !== undefined || endLine !== undefined) {
      const s = startLine ?? 1;
      const e = Math.min(lines.length, endLine !== undefined ? endLine : lines.length);
      return { success: true, content: lines.slice(s - 1, e).join('\n'), windowed: true, totalLines: lines.length };
    }

    // Unbounded read of a large file: cap to the first window plus a paging
    // footer so it can never overflow the model's context window (which causes
    // amnesia/looping). Small files are returned in full.
    if (lines.length > 400) {
      const windowed = lines.slice(0, 350).join('\n');
      return {
        success: true,
        content: `${windowed}\n[Showing lines 1-350 of ${lines.length} total lines. Pass start_line and end_line to read specific sections.]`,
        truncated: true,
        totalLines: lines.length,
      };
    }
    return { success: true, content, totalLines: lines.length };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('write-file-in-workspace', async (event, rootPath, filePath, content) => {
  try {
    const resolvedPath = await selectedTarget(event, rootPath, filePath, true);
    await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
    await fs.writeFile(resolvedPath, content, 'utf-8');
    return { success: true, content: path.relative(path.resolve(rootPath), resolvedPath) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

/**
 * Locates `needle` inside `haystack` tolerating CRLF/LF differences.
 *
 * Models routinely emit `\n` line endings while Windows files on disk use
 * `\r\n` (or vice-versa). A byte-exact `indexOf` then fails and the edit is
 * rejected even though the text is correct. Both sides are normalized to `\n`
 * for matching and the returned `{start,end}` are mapped back to the original
 * string so the replacement preserves the file's own line endings.
 *
 * Returns `null` when there is no match.
 */
function findAcrossLineEndings(haystack, needle) {
  const direct = haystack.indexOf(needle);
  if (direct >= 0) return { start: direct, end: direct + needle.length };
  const normalizedHaystack = haystack.replace(/\r\n/g, '\n');
  const normalizedNeedle = needle.replace(/\r\n/g, '\n');
  const normalizedIndex = normalizedHaystack.indexOf(normalizedNeedle);
  if (normalizedIndex < 0) return null;
  // Map the normalized match offset back to the original (CRLF) string.
  let originalStart = 0;
  let normalizedOffset = 0;
  while (normalizedOffset < normalizedIndex && originalStart < haystack.length) {
    if (haystack[originalStart] === '\r' && haystack[originalStart + 1] === '\n') {
      originalStart += 2;
      normalizedOffset += 1;
    } else {
      originalStart += 1;
      normalizedOffset += 1;
    }
  }
  let end = originalStart;
  for (let i = 0; i < normalizedNeedle.length; i++) {
    end += haystack.startsWith('\r\n', end) ? 2 : 1;
  }
  return { start: originalStart, end };
}

// Atomic search/replace edit used by the cloud agent's native `edit_file` tool.
ipcMain.handle('edit-file-in-workspace', async (event, rootPath, filePath, search, replace) => {
  try {
    const resolvedPath = await selectedTarget(event, rootPath, filePath, true);
    const before = await fs.readFile(resolvedPath, 'utf-8');
    const needle = String(search ?? '');
    if (!needle) return { success: false, error: 'edit_file requires a non-empty search string.' };
    const match = findAcrossLineEndings(before, needle);
    if (!match) {
      return { success: false, error: `edit_file could not find the exact search text in ${filePath}. Read the file and retry with exact text.` };
    }
    const after = before.slice(0, match.start) + String(replace ?? '') + before.slice(match.end);
    const counts = require('./dist/autonomous/line-counts').lineCounts(before, after);
    await fs.writeFile(resolvedPath, after, 'utf-8');
    return {
      success: true,
      content: path.relative(path.resolve(rootPath), resolvedPath),
      replacements: 1,
      ...counts,
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('delete-file-in-workspace', async (event, rootPath, filePath) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  try {
    const target = await selectedTarget(event, rootPath, filePath, true);
    const stat = await fs.lstat(target);
    if (!stat.isFile()) return { success: false, error: 'Only files can be reverted from this panel.' };
    await fs.unlink(target);
    return { success: true };
  } catch (error) { return { success: false, error: error.message || 'Could not remove file.' }; }
});

ipcMain.handle('run-command-in-workspace', async (event, rootPath, command, streamId) => {
  try { const root = await requireWorkspace(event, rootPath); return await runCommandInTerminal(event, command, root, root, streamId); }
  catch (error) { return { success: false, stdout: '', stderr: '', error: error.message }; }
});

// --- AI Agent IPC Handlers ---
ipcMain.handle('list-dir', async (event, rootPath, relativePath = '.') => {
  try {
    const dirPath = await selectedTarget(event, rootPath, relativePath);
    const files = await fs.readdir(dirPath, { withFileTypes: true });
    const result = files.map(f => ({ name: f.name, isDirectory: f.isDirectory() }));
    return { success: true, files: result };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('select-directory', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (result.canceled) return { success: false };
  const root = await fs.realpath(result.filePaths[0]);
  grantedRoots.add(root);
  fsSync.writeFileSync(grantsPath + '.tmp', JSON.stringify([...grantedRoots]), { mode: 0o600 });
  fsSync.renameSync(grantsPath + '.tmp', grantsPath);
  return { success: true, path: root };
});

// --- LOCAL AI ENGINE (OLLAMA) ROUTER ---
const LOCAL_AGENT_STEP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['thought', 'brand_context', 'plan_steps', 'action', 'message'],
  properties: {
    thought: { type: 'string' },
    brand_context: { type: 'string' },
    plan_steps: { type: 'array', items: { type: 'string' } },
    action: { type: 'string', enum: ['read_file', 'write_file', 'patch_file', 'run_terminal', 'verify', 'final_answer'] },
    target_path: { type: 'string' },
    file_content: { type: 'string' },
    command: { type: 'string' },
    message: { type: 'string' },
  },
};

const activeOllamaControllers = new Map();

const minimalWorkspaces = new WeakMap();
ipcMain.handle('local-workspace:step', async (event, run, root, action) => {
  try {
    if (!isTrustedModelRenderer(event) || !run || !path.isAbsolute(root)) throw new Error('Untrusted workspace request.');
    let entry = minimalWorkspaces.get(event.sender);
    if (action.tool === 'explore') {
      const { LocalWorkspace } = require('./dist/autonomous/local-workspace');
      const workspace = new LocalWorkspace(await requireWorkspace(event, root));
      entry?.controller.abort();
      entry = { run, root, readOnly: action.readOnly !== false, controller: new AbortController(), workspace };
      minimalWorkspaces.set(event.sender, entry);
      return await entry.workspace.explore(String(action.query || '').slice(0, 4000));
    }
    if (!entry || run !== entry.run || root !== entry.root) throw new Error('Workspace run expired.');
    if (action.tool === 'close') { entry.controller.abort(); minimalWorkspaces.delete(event.sender); return { success: true }; }
    entry.controller.signal.throwIfAborted();
    if (entry.readOnly && !['search_code','read_file'].includes(action.tool)) throw new Error('This workspace run is read-only.');
    if (['edit_block','write_file','run_command','run_tests'].includes(action.tool)) {
      const mode = workspaceSettings?.autonomy || 'Manual Review';
      if (mode === 'Manual Review' || (mode === 'Smart Guard' && action.tool === 'run_tests')) {
        const answer = await dialog.showMessageBox(mainWindow, {type:'question', signal:entry.controller.signal, buttons:['Cancel','Allow'], defaultId:0, cancelId:0,
          message: `Allow ${action.tool} in ${entry.root}?`, detail: String(action.command || action.path || '')});
        if (answer.response !== 1) return {success:false, denied:true, error:'Approval declined; stopped.'};
        if (entry.controller.signal.aborted || minimalWorkspaces.get(event.sender) !== entry) throw new Error('Workspace run expired.');
      }
    }
    if (['run_command', 'run_tests'].includes(action.tool)) {
      if (workspaceSettings?.localOnly) throw new Error('Subprocesses are not network-isolated in local-only mode; command not run.');
      const { allowsLocalCommand } = require('./dist/autonomous/local-workspace');
      if (!allowsLocalCommand(action.tool, action.command)) throw new Error('Unsupported local command.');
      await entry.workspace.checkTestPath(action.command);
      entry.workspace.invalidateReads();
      const r = await runCommandInTerminal(event, action.command, root, root);
      const output = `${r.stdout || ''}\n${r.stderr || ''}`.trim().slice(-1800);
      return { success: r.success, exitCode: r.exitCode, content: output, error: r.success ? undefined : (Number.isInteger(r.exitCode) ? `exit ${r.exitCode}: ${output || r.error}` : r.error) };
    }
    if (!['search_code','read_file','edit_block','write_file'].includes(action.tool)) throw new Error('Unknown local tool.');
    return await entry.workspace.execute(action);
  } catch (error) { return { success: false, error: error.message }; }
});

ipcMain.handle('abort-local-ai', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  minimalWorkspaces.get(event.sender)?.controller.abort();
  const senderId = event?.sender?.id;
  if (senderId === undefined) return { success: true };
  const existing = activeOllamaControllers.get(senderId);
  if (existing) {
    activeOllamaControllers.delete(senderId);
    try { existing.abort(); } catch {}
  }
  return { success: true };
});

ipcMain.handle('ask-local-ai', async (event, messages, options = {}) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const senderId = event?.sender?.id;
  if (senderId !== undefined) {
    const prev = activeOllamaControllers.get(senderId);
    if (prev) {
      activeOllamaControllers.delete(senderId);
      try { prev.abort(); } catch {}
    }
  }
  const controller = new AbortController();
  const onDestroy = () => controller.abort();
  if (senderId !== undefined) {
    activeOllamaControllers.set(senderId, controller);
    event.sender.once('destroyed', onDestroy);
  }
  try {
    const { loopbackOrigin, localModelProfile, localNativeTools, localGenerationBudget } = require('./dist/autonomous/local-ollama-runtime');
    const origin = loopbackOrigin(ollamaBaseUrl());
    const ready = await ensureOllamaReady();
    if (!ready.success) return { success: false, error: ready.error };
    const fastPath = Boolean(options?.fastPath);
    // Fast conversational replies must not wait on hardware probing or workspace work.
    const machine = fastPath || options?.minimal ? null : await getMachineSnapshot();
    const model = options?.model || activeOllamaModel;
    const incomingMessages = Array.isArray(messages) ? messages : [];
    const hasImages = conversationHasImages(incomingMessages);
    if (hasImages && !isVisionCapableModel(model)) {
      return {
        success: false,
        code: 'LOCAL_MODEL_NOT_VISION',
        action: 'select_model',
        error: `'${model}' cannot read images. Attached screenshots/photos require a vision-capable local model (for example llava:7b, llama3.2-vision:11b, qwen2.5-vl:7b). Pick a vision model in the model dropdown, or remove the attached images to continue with text only.`,
      };
    }
    const promptMessages = [{ role: 'system', content: 'Always respond in clear, concise American English unless the user explicitly requests another language.' }, ...incomingMessages];
    const runtimeOptions = options?.minimal
      ? { temperature: 0.1, keep_alive: '15m' }
      : getOllamaRuntimeOptions(machine, fastPath);
    const profile = await localModelProfile(origin, model, controller.signal);
    runtimeOptions.num_ctx = Math.min(profile.context, runtimeOptions.num_ctx || LOCAL_OLLAMA_MIN_NUM_CTX);
    const contextWindow = Number(runtimeOptions.num_ctx) || LOCAL_OLLAMA_MIN_NUM_CTX;
    // Images are budgeted as text for packing, then re-attached as base64 so the
    // `images` array survives context trimming instead of being silently dropped.
    const packableMessages = promptMessages.map((message) => ({
      role: message.role,
      content: messageContentToText(message.content),
      images: extractImageSources(message.content),
    }));
    const pack = (size, reserve) => packOllamaMessages(packableMessages, size, reserve).map((message) => {
      const images = Array.isArray(message.images) ? message.images.map(dataUrlToBase64).filter(Boolean) : [];
      const result = { role: message.role, content: message.content };
      if (images.length) result.images = images;
      return result;
    });
    const reserve = localGenerationBudget(contextWindow);
    const packedMessages = pack(contextWindow, reserve);
    const { keep_alive, ...generation } = runtimeOptions;
    if (options?.minimal) generation.num_predict = reserve;
    const basePayload = { model, messages: packedMessages, stream: true, keep_alive, options: generation };
    const structured = Boolean(options?.structured) && !fastPath;
    const supportsThinking = /(^|[-:])(deepseek-r1|qwen3|qwq)(?=[:\-]|$)/i.test(model);
    const requestPayload = {
      ...basePayload,
      ...(options?.minimal && !fastPath ? { format: 'json' } : structured ? { format: LOCAL_AGENT_STEP_SCHEMA } : {}),
      ...(supportsThinking ? { think: false } : {}),
    };
    console.info('[askLocalAI] Ollama request:', {
      model,
      structured,
      think: supportsThinking ? false : undefined,
      num_ctx: contextWindow,
      messageCount: packedMessages.length,
    });
    const requestChat = (payload) => fetch(`${origin}/api/chat`, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal });
    let response = await requestChat(requestPayload);
    let retryMessages = packedMessages;
    if (response.status === 400) {
      let body = {};
      try { body = await response.json(); } catch {}
      const firstError = String(body.error || 'Ollama rejected the chat request.');
      // Some Ollama builds reject an over-long prompt before honoring num_ctx.
      if (/context|token|length|too long|prompt/i.test(firstError)) {
        retryMessages = pack(Math.floor(contextWindow * 0.5), 512);
        response = await requestChat({ ...requestPayload, messages: retryMessages });
      } else if (options?.minimal && /think|format|json|structured/i.test(firstError)) {
        response = await requestChat({ ...basePayload, ...(profile.tools && !fastPath ? { tools: localNativeTools } : {}) });
      }
      if (!response.ok && structured) response = await requestChat({ ...requestPayload, messages: retryMessages, format: 'json' });
      if (!response.ok && !options?.minimal) response = await requestChat({ ...basePayload, messages: retryMessages });
      if (!response.ok) {
        let retryBody = {};
        try { retryBody = await response.json(); } catch {}
        throw new Error(String(retryBody.error || firstError));
      }
    }

    if (!response.ok) {
      let body = {};
      try { body = await response.json(); } catch {}
      throw new Error(String(body.error || `Ollama API error: ${response.status} ${response.statusText}`));
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('Ollama did not return a stream.');
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    const calls = [];
    const emit = (payload) => {
      try { if (!event.sender.isDestroyed()) event.sender.send('ollama:token', payload); } catch {}
    };
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      if (done && buffer.trim()) { lines.push(buffer); buffer = ''; }
      for (const line of lines) {
        if (!line.trim()) continue;
        const item = JSON.parse(line);
        if (item.error) throw new Error(item.error);
        if (Array.isArray(item.message?.tool_calls)) calls.push(...item.message.tool_calls);
        const token = String(item.message?.content || '');
        if (token) {
          text += token;
          emit({ token: options?.minimal && !fastPath ? '' : token, done: false });
        }
      }
      if (done) break;
    }
    emit({ token: '', done: true });
    return { success: true, text: options?.minimal && !fastPath && calls.length ? JSON.stringify({ tool_calls: calls }) : text };
    
  } catch (error) {
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      return { success: false, aborted: true, error: 'Local AI request aborted.' };
    }
    console.error("Local AI error:", error);
    const message = error?.message || 'Could not connect to Ollama at 127.0.0.1:11434.';
    const unreachable = /ECONNREFUSED|ETIMEDOUT|timed out|fetch failed|could not connect|did not become ready/i.test(message);
    const contextOverflow = /context|token|length|too long|prompt/i.test(message);
    return {
      success: false,
      error: contextOverflow
        ? 'The local model context window was still too small after trimming history. Remove some attached files or start a new session.'
        : message,
      code: unreachable ? 'OLLAMA_UNREACHABLE' : contextOverflow ? 'OLLAMA_CONTEXT_OVERFLOW' : 'OLLAMA_API_ERROR',
      action: contextOverflow ? 'reduce_context' : unreachable ? 'start' : /not found|pull/i.test(message) ? 'pull' : 'retry',
    };
  } finally {
    event.sender.removeListener('destroyed', onDestroy);
    if (activeOllamaControllers.get(senderId) === controller) activeOllamaControllers.delete(senderId);
  }
});
// -----------------------------
// -----------------------------

const ACTIVE_CLOUD_MODEL = 'DeepSeek-V4.1-Flash';
const DEFAULT_FOUNDRY_ENDPOINT = 'https://turaen-eu.services.ai.azure.com/openai/v1/chat/completions';
const FOUNDRY_MAX_OUTPUT_TOKENS = 128000;
const FOUNDRY_REQUEST_TIMEOUT_MS = 300000;
// Native workspace tool schemas exposed to the cloud model. Paths are relative
// to the active workspace root; the model must call these instead of printing
// XML tags. Kept in sync with lib/agent-tools.ts.
const WORKSPACE_CHAT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: "Read a file from the active workspace. Returns the file's real contents. Always read before editing an existing file.",
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', description: 'File path relative to the workspace root.' },
          startLine: { type: 'integer', description: 'Optional 1-based first line to return.' },
          endLine: { type: 'integer', description: 'Optional 1-based last line to return.' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create a new file or fully overwrite an existing file with the provided contents. Writes to the real disk immediately.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', description: 'File path relative to the workspace root.' },
          content: { type: 'string', description: 'The complete file contents to write.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Apply a targeted edit to an existing file by replacing an exact `search` string with `replace`. The search text must match the file byte-for-byte.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', description: 'File path relative to the workspace root.' },
          search: { type: 'string', description: 'Exact existing text to locate (including indentation).' },
          replace: { type: 'string', description: 'Replacement text. Use an empty string to delete the matched text.' },
        },
        required: ['path', 'search', 'replace'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and directories in the workspace. Pass an optional subdirectory path; omit to list the workspace root.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: { path: { type: 'string', description: 'Optional directory path relative to the workspace root.' } },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run a shell command in the workspace root and return its real stdout, stderr and exit code. Use for builds, tests and verification such as `npx tsc --noEmit`.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          command: { type: 'string', description: 'The command to execute in the workspace root.' },
          timeoutMs: { type: 'integer', description: 'Optional timeout in milliseconds (default 30000).' },
        },
        required: ['command'],
      },
    },
  },
];

const FOUNDRY_SYSTEM_PROMPT = [
  "You are Turaen's autonomous cloud coding agent. You operate directly on the user's real workspace on disk through native tools.",
  '',
  'HARD RULES:',
  '1. ACTION OVER CHAT — When the user asks to create, edit, refactor, or fix files, always modify the real files using the file tools. Never paste file contents, code blocks, or fake [MODIFY]/[NEW] summaries into chat.',
  '2. ZERO FAKE OUTPUT — Never simulate or guess command output, file contents, or tool results. Call the tool and wait for its real result.',
  '3. GROUND BEFORE EDIT — Read a file with read_file before changing it. Use edit_file for targeted changes; use write_file only for new files or complete rewrites.',
  '4. VERIFY — After code changes run the project verification command (for example run_command with `npx tsc --noEmit`) and report the real exit code.',
  "5. MINIMALIST COMMUNICATION — Reply in the user's language. Before tools, at most 1-2 short sentences. After tools, a brief factual summary naming only the files actually changed. Never repeat yourself and never narrate an internal monologue.",
  '6. NEVER EMIT XML — Do not print <run_command>, <write_file>, <read_file>, <patch_file> or any XML tag. Use the provided tool calls only.',
  '',
  'If a required integration or deployment is unavailable, say so plainly and stop at a concrete, verifiable plan.',
].join('\n');

const activeCloudControllers = new Map();

function foundryEndpoint() {
  const { azureProviderUrl } = require('./dist/autonomous/azure-provider-wire');
  const url = azureProviderUrl(process.env.AZURE_FOUNDRY_ENDPOINT?.trim() || DEFAULT_FOUNDRY_ENDPOINT);
  if (!url) throw new Error('Configure a supported HTTPS Azure inference endpoint.');
  return url.href;
}

function foundryApiKey() {
  return String(process.env.AZURE_FOUNDRY_API_KEY || '').trim();
}

// ---------------------------------------------------------------------------
// Azure AI Foundry outbound resilience
//
// undici hides DNS/TLS/socket reasons behind a bare `TypeError: fetch failed`;
// the real code lives on `error.cause`. These helpers expose that reason and
// add bounded backoff for transient connection-stage faults only, so a dropped
// TLS handshake or DNS blip no longer surfaces as "fetch failed".
// ---------------------------------------------------------------------------
const FOUNDRY_FETCH_RETRIES = 2;
const FOUNDRY_FETCH_BASE_DELAY_MS = 400;
const TRANSIENT_NETWORK_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND',
  'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT', 'UND_ERR_CONNECT_ERROR', 'ERR_SOCKET_CONNECTION_TIMEOUT',
  'ERR_SSL_WANT_READ', 'ERR_SSL_WANT_WRITE', 'ERR_SSL_TLSV1_ALERT',
]);
// Permanent trust failures (self-signed/expired/mismatched cert, EPROTO) are NOT
// listed above: retrying them only wastes latency, so they fail fast.
const TRANSIENT_NETWORK_PATTERN =
  /fetch failed|socket hang up|other side closed|connection (?:reset|refused|closed|error)|terminated|premature close|econnreset|econnrefused|etimedout|eai_again|enotfound|network|tls|ssl|handshake|und_err|timeout/i;

/** Reads `code`/`errno` from an error or any error in its `cause` chain. */
function readNetworkErrorCode(error) {
  let current = error;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (typeof current === 'object') {
      if (typeof current.code === 'string' && current.code) return current.code;
      if (typeof current.errno === 'string' && current.errno) return current.errno;
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return '';
}

/** Unwraps the `cause` chain to the deepest underlying Error. */
function deepestNetworkCause(error) {
  let current = error;
  let deepest;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (!(current instanceof Error)) break;
    deepest = current;
    current = current.cause;
  }
  return deepest;
}

/** True for abort errors from an AbortController/AbortSignal.timeout. */
function isNetworkAbortError(error) {
  if (error?.name === 'AbortError') return true;
  return error?.cause instanceof Error && error.cause.name === 'AbortError';
}

/** Bounded exponential backoff for transient connection-stage failures. */
async function fetchWithBoundedRetry(url, init = {}) {
  const { retries = FOUNDRY_FETCH_RETRIES, baseDelayMs = FOUNDRY_FETCH_BASE_DELAY_MS, onRetry, ...requestInit } = init;
  const signal = requestInit.signal;
  for (let attempt = 0; ; attempt += 1) {
    if (signal?.aborted) {
      const abortError = new Error('Request aborted before dispatch');
      abortError.name = 'AbortError';
      throw abortError;
    }
    try {
      return await fetch(url, requestInit);
    } catch (error) {
      // Caller cancellation must short-circuit: rethrow as AbortError rather
      // than the raw transport TypeError so the abort is never retried/masked.
      if (signal?.aborted || isNetworkAbortError(error)) {
        const abortError = new Error('Request aborted');
        abortError.name = 'AbortError';
        abortError.cause = error;
        throw abortError;
      }
      const code = readNetworkErrorCode(error);
      const reason = deepestNetworkCause(error)?.message || error?.message || 'unknown error';
      const transient = TRANSIENT_NETWORK_CODES.has(code) || TRANSIENT_NETWORK_PATTERN.test(`${code} ${reason}`);
      // A reset after upload can mean inference already started. Only retry
      // failures known to occur before a connection was established.
      if (!transient || !['ECONNREFUSED', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(code) || attempt >= retries) throw error;
      const delayMs = Math.min(4000, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 120);
      onRetry?.({ attempt: attempt + 1, delayMs, code, reason });
      await require('node:timers/promises').setTimeout(delayMs, undefined, { signal });
    }
  }
}

/** Actionable `cause.code`/`cause.message` detail instead of bare "fetch failed". */
function describeNetworkError(error, status) {
  const parts = [];
  if (typeof status === 'number' && status > 0) parts.push(`HTTP ${status}`);
  const code = readNetworkErrorCode(error);
  const cause = deepestNetworkCause(error);
  const causeMessage = cause?.message && cause.message !== 'fetch failed' ? cause.message : '';
  if (code) parts.push(`code=${code}`);
  if (causeMessage) parts.push(`cause=${causeMessage}`);
  if (!code && !causeMessage) {
    if (status) parts.push('unreadable response body');
    else if (error?.message) parts.push(error.message);
  }
  return parts.join(', ') || 'unknown network failure';
}

function isApprovedCloudModel(model) {
  return String(model || '').trim().toLowerCase() === ACTIVE_CLOUD_MODEL.toLowerCase();
}

// ---------------------------------------------------------------------------
// Multimodal (vision) helpers — shared by the cloud and local Ollama paths.
//
// A message `content` may be a string (text-only) or an OpenAI-compatible array
// of `{ type: 'text', text }` / `{ type: 'image_url', image_url: { url } }`
// parts. Cloud requests pass those parts through untouched; Ollama needs bare
// base64 in an `images` array instead.
// ---------------------------------------------------------------------------
const DATA_URL_PATTERN = /^data:(image\/[a-zA-Z0-9.+-]+)?;base64,/;

/** Plain-text rendering of a message content value (for logs/prompts). */
function messageContentToText(content) {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (!part || typeof part !== 'object') return '';
      if (part.type === 'text') return String(part.text || '');
      if (part.type === 'image_url') return '[attached image]';
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

/** All image sources contained in a message content value. */
function extractImageSources(content) {
  if (!content || typeof content === 'string') return [];
  if (!Array.isArray(content)) return [];
  return content
    .filter((part) => part && typeof part === 'object' && part.type === 'image_url')
    .map((part) => String(part.image_url?.url || ''))
    .filter(Boolean);
}

/** Strips a `data:image/...;base64,` prefix and returns raw base64. */
function dataUrlToBase64(url) {
  const value = String(url || '');
  return DATA_URL_PATTERN.test(value) ? value.replace(DATA_URL_PATTERN, '') : '';
}

/** True when the conversation carries at least one attached image. */
function conversationHasImages(messages) {
  return (Array.isArray(messages) ? messages : []).some((message) => extractImageSources(message?.content).length > 0);
}

/** Converts a multimodal message into Ollama's `{ role, content, images }`. */
function toOllamaMessage(message) {
  const role = String(message?.role || 'user');
  const content = message?.content;
  if (typeof content === 'string') return { role, content };
  const base64Images = [];
  const remoteImages = [];
  const textParts = [];
  for (const part of Array.isArray(content) ? content : []) {
    if (!part || typeof part !== 'object') continue;
    if (part.type === 'text') { textParts.push(String(part.text || '')); continue; }
    if (part.type === 'image_url') {
      const url = String(part.image_url?.url || '');
      const base64 = dataUrlToBase64(url);
      if (base64) base64Images.push(base64);
      else if (url) remoteImages.push(url);
    }
  }
  const notes = remoteImages.map((url) => `[attached image URL: ${url}]`);
  const result = { role, content: [...textParts.filter(Boolean), ...notes].join('\n') };
  if (base64Images.length) result.images = base64Images;
  return result;
}

/** Vision-capable local families (must match lib/vision-models.ts). */
const VISION_MODEL_PATTERNS = [
  /llava/i, /bakllava/i, /moondream/i, /llama3\.2-vision/i, /\bllama-?3\.2\b.*vision/i,
  /qwen2\.5-?vl/i, /qwen2-?vl/i, /\bqwen3-?vl/i, /minicpm-?v/i, /\bgemma-?3/i,
  /gemma3/i, /granite3\.\d+-vision/i, /\bpixtral\b/i, /\bmllama\b/i, /\bvision\b/i,
];

/** True when the local model can read the `images` array. */
function isVisionCapableModel(model) {
  const value = String(model || '').trim();
  if (!value) return false;
  return VISION_MODEL_PATTERNS.some((pattern) => pattern.test(value));
}

function clampFoundryMaxTokens(requested) {
  const value = Math.floor(Number(requested) || 0);
  if (value <= 0) return 16384;
  return Math.min(value, FOUNDRY_MAX_OUTPUT_TOKENS);
}

/** Actionable, user-facing message for a non-200 Azure AI Foundry response. */
function foundryHttpError(status) {
  if (status === 401 || status === 403) {
    return `Azure AI Foundry rejected the credentials (HTTP ${status}). Verify the configured key belongs to this Azure resource.`;
  }
  if (status === 404) {
    return `Azure AI Foundry could not find the '${ACTIVE_CLOUD_MODEL}' deployment (HTTP 404). Confirm the deployment name and endpoint.`;
  }
  if (status === 429) {
    return 'Azure AI Foundry rate limit reached (HTTP 429). Wait before retrying or use a local model.';
  }
  return `Azure AI Foundry request failed (HTTP ${status}).`;
}

ipcMain.handle('abort-cloud-ai', async (event) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  const senderId = event?.sender?.id;
  if (senderId === undefined) return { success: true };
  const existing = activeCloudControllers.get(senderId);
  if (existing) {
    activeCloudControllers.delete(senderId);
    try { existing.abort(); } catch {}
  }
  return { success: true };
});

ipcMain.handle('ask-cloud-ai', async (event, messages, options = {}) => {
  if (!isTrustedModelRenderer(event)) return { success: false, error: 'Untrusted renderer.' };
  if (workspaceSettings?.localOnly) return {success: false, error: 'Cloud models are disabled in local-only mode.'};
  const senderId = event?.sender?.id;
  if (senderId !== undefined) {
    const prev = activeCloudControllers.get(senderId);
    if (prev) {
      activeCloudControllers.delete(senderId);
      try { prev.abort(); } catch {}
    }
  }
  const controller = new AbortController();
  const onDestroy = () => controller.abort();
  if (senderId !== undefined) {
    activeCloudControllers.set(senderId, controller);
    event.sender.once('destroyed', onDestroy);
  }

  const emit = (payload) => {
    try { if (!event.sender.isDestroyed()) event.sender.send('ollama:token', payload); } catch {}
  };

  const timeoutId = setTimeout(() => { try { controller.abort(); } catch {} }, FOUNDRY_REQUEST_TIMEOUT_MS);
  try {
    const requestedModel = String(options?.model || ACTIVE_CLOUD_MODEL).trim() || ACTIVE_CLOUD_MODEL;
    if (!isApprovedCloudModel(requestedModel)) {
      return {
        success: false,
        code: 'CLOUD_MODEL_NOT_ALLOWED',
        action: 'select_model',
        error: `'${requestedModel}' is not an approved cloud model. Only ${ACTIVE_CLOUD_MODEL} (Azure AI Foundry) may be used.`,
      };
    }

    if (app.isPackaged) {
      if (event.senderFrame?.url?.split('/').slice(0, 3).join('/') !== 'https://turaen.com') {
        return { success: false, error: 'Cloud chat requires the hosted Turaen workspace.' };
      }
      const response = await event.sender.session.fetch('https://turaen.com/api/chat', {
        method: 'POST', credentials: 'include', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Origin: 'https://turaen.com' },
        body: JSON.stringify({ model: ACTIVE_CLOUD_MODEL, messages, stream: false, max_tokens: clampFoundryMaxTokens(options?.maxTokens) }),
      });
      if (!response.ok) return { success: false, error: response.status === 401 ? 'Sign in to Turaen to use hosted chat.' : response.status === 429 ? 'Hosted usage limit reached. Check your plan or use a local model.' : `Hosted chat returned HTTP ${response.status}.` };
      const result = await response.json();
      return { success: true, text: result.response, content: result.response, toolCalls: result.toolCalls };
    }
    const apiKey = foundryApiKey();
    if (!apiKey) {
      return {
        success: false,
        code: 'FOUNDRY_MISSING_KEY',
        action: 'configure_key',
        error: 'AZURE_FOUNDRY_API_KEY is not set. Add it to the Electron environment (or .env.local for the web server) to use DeepSeek-V4.1-Flash.',
      };
    }

    const endpoint = foundryEndpoint();
    const payload = {
      model: ACTIVE_CLOUD_MODEL,
      // Multimodal content parts (`{ type: 'text' | 'image_url' }`) pass through
      // untouched: the Foundry v1 surface is OpenAI-compatible and accepts
      // string or array `content`, so vision works without a second code path.
      messages: [{ role: 'system', content: FOUNDRY_SYSTEM_PROMPT }, ...(Array.isArray(messages) ? messages : [])],
      stream: true,
      temperature: typeof options?.temperature === 'number' ? options.temperature : 0.2,
      top_p: typeof options?.topP === 'number' ? options.topP : 0.9,
      max_tokens: clampFoundryMaxTokens(options?.maxTokens),
      // Native function calling: expose the real workspace tools so the model
      // acts on disk instead of printing XML tags into the chat stream.
      tools: WORKSPACE_CHAT_TOOLS,
      tool_choice: 'auto',
    };

    const response = await fetchWithBoundedRetry(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'api-key': apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      onRetry: ({ attempt, delayMs, code }) => {
        console.warn(`[foundry] connection failed on attempt ${attempt} (${code}); retrying in ${delayMs}ms`);
      },
    });

    if (!response.ok) {
      await response.body?.cancel();
      return { success: false, code: 'FOUNDRY_HTTP_ERROR', action: response.status === 401 || response.status === 403 ? 'configure_key' : 'retry', error: foundryHttpError(response.status) };
    }

    if (!response.body) {
      return { success: false, code: 'FOUNDRY_STREAM_ERROR', action: 'retry', error: 'Azure AI Foundry did not return a readable stream.' };
    }
    const { providerEvents } = require('./dist/autonomous/azure-provider-wire');
    let complete = false;
    let text = '';
    // Native tool calls stream as indexed deltas; accumulate them per index.
    const toolCallAccumulator = new Map();
    const accumulateToolCalls = (raw) => {
      if (!Array.isArray(raw)) return;
      for (let i = 0; i < raw.length; i += 1) {
        const delta = raw[i];
        if (!delta) continue;
        const index = typeof delta.index === 'number' ? delta.index : i;
        const existing = toolCallAccumulator.get(index) || { id: '', function: { name: '', arguments: '' } };
        if (delta.id) existing.id = delta.id;
        if (delta.function?.name) existing.function.name = (existing.function.name || '') + delta.function.name;
        if (delta.function?.arguments) existing.function.arguments = (existing.function.arguments || '') + delta.function.arguments;
        toolCallAccumulator.set(index, existing);
      }
    };
    for await (const data of providerEvents(response)) {
      if (data.trim() === '[DONE]') { complete = true; break; }
      const chunk = JSON.parse(data);
      if (chunk.error) throw new Error('Azure reported an error in the response stream.');
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason === 'length' || choice?.finish_reason === 'content_filter') throw new Error('Incomplete Azure response.');
      if (choice?.finish_reason) complete = true;
      accumulateToolCalls(choice?.delta?.tool_calls ?? choice?.message?.tool_calls);
      const delta = choice?.delta?.content ?? choice?.message?.content ?? choice?.text ?? '';
      if (delta) {
        text += delta;
        emit({ token: delta, done: false });
      }
    }
    if (!complete) throw new Error('Azure stream ended before completion.');

    const toolCalls = Array.from(toolCallAccumulator.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, call], index) => {
        const name = String(call.function?.name || '');
        const args = JSON.parse(call.function?.arguments || 'null');
        const schema = WORKSPACE_CHAT_TOOLS.find(tool => tool.function.name === name)?.function.parameters;
        if (!schema || !args || typeof args !== 'object' || Array.isArray(args) ||
            schema.required.some(k => !Object.hasOwn(args, k)) ||
            Object.entries(args).some(([k,v]) => !Object.hasOwn(schema.properties, k) ||
              (schema.properties[k].type === 'integer' ? !Number.isSafeInteger(v) : typeof v !== schema.properties[k].type))) throw new Error('Invalid Azure tool call.');
        return { id: call.id || `call_${index}`, name, args };
      })
      .filter((call) => call.name);

    // A pure tool-call turn legitimately has no text content.
    if (!text && toolCalls.length === 0) {
      return { success: false, code: 'FOUNDRY_EMPTY_RESPONSE', action: 'retry', error: `Azure AI Foundry streamed no tokens for ${ACTIVE_CLOUD_MODEL}.` };
    }

    emit({ token: '', done: true });
    return { success: true, text, model: ACTIVE_CLOUD_MODEL, toolCalls };
  } catch (error) {
    if (isNetworkAbortError(error) || controller.signal.aborted) {
      return { success: false, aborted: true, error: 'Azure AI Foundry request aborted.' };
    }
    const detail = describeNetworkError(error);
    console.error('Azure Foundry request failed', { code: readNetworkErrorCode(error) || 'INVALID_RESPONSE' });
    const code = readNetworkErrorCode(error);
    const unreachable = Boolean(code) || TRANSIENT_NETWORK_PATTERN.test(detail);
    return {
      success: false,
      code: unreachable ? 'FOUNDRY_UNREACHABLE' : 'FOUNDRY_ERROR',
      action: 'retry',
      error: unreachable
        ? 'Azure AI Foundry is unreachable. Check the network and configured endpoint.'
        : 'Azure AI Foundry returned an invalid response or endpoint configuration.',
    };
  } finally {
    clearTimeout(timeoutId);
    event.sender.removeListener('destroyed', onDestroy);
    if (senderId !== undefined && activeCloudControllers.get(senderId) === controller) {
      activeCloudControllers.delete(senderId);
    }
  }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'Turaen',
    icon: resolvedAppIconPath,
    // Match the Turaen dark surface token (--turaen-canvas: #0b0d10) so the very
    // first painted frame is the product colour and there is zero white flash
    // while Chromium spins up and the remote document begins loading.
    backgroundColor: '#0b0d10',
    // Frameless desktop surface with a native taskbar icon: the renderer draws
    // its own top-right window controls (−/□/×) that drive the window:* IPC
    // channels, so the workspace can fill the frame edge-to-edge.
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    },
    show: false
  });
  mainWindow.setIcon(resolvedAppIconPath);

  // Local dev rebuilds can leave stale HTTP-cached chunks/stylesheets that no
  // longer exist after a Next.js recompile, which shows up as a 404 for the CSS
  // and a flash of unstyled (raw black) text. In dev, wipe the HTTP cache once
  // before the first document load so the freshest assets always win. Production
  // keeps the standard cache for fast subsequent launches.
  if (isDev) {
    try { void mainWindow.webContents.session.clearCache(); } catch { /* cache is best-effort */ }
    try { mainWindow.webContents.session.setCacheSize?.(0); } catch { /* not supported everywhere */ }
  }

  // Microsoft Store Google Auth Fix (Hide Electron from User-Agent)
  mainWindow.webContents.userAgent = mainWindow.webContents.userAgent.replace(/Electron\/\S+/, "");
  app.userAgentFallback = app.userAgentFallback ? app.userAgentFallback.replace(/Electron\/\S+/, "") : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  
  // Route external web links (auth, checkout, docs) to the user's preferred
  // external browser instead of trapping them inside the Electron frame.
  // Internal app URLs (same origin) are still allowed as child windows for
  // Firebase Auth popups that must complete in-frame.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const isHttp = /^https?:\/\//i.test(url);
    let sameOrigin = false;
    try { sameOrigin = isHttp && new URL(url).origin === new URL(mainWindow.webContents.getURL()).origin; } catch { sameOrigin = false; }
    if (isHttp && !sameOrigin) {
      void openPreferredExternalBrowser(url);
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        autoHideMenuBar: true,
        icon: resolvedAppIconPath,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true
        }
      }
    };
  });

  // If a deep link arrived before the window existed (or before it finished
  // loading), flush it to the renderer once the page is ready.
  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingProtocolUrl && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('auth:deep-link', pendingProtocolUrl);
      pendingProtocolUrl = null;
    }
  });

  // Desktop entitlement refresh: when the app regains focus (e.g. the user
  // returns from Stripe Checkout in their browser) prompt the renderer to
  // re-read its plan so Pro unlocks without a manual reload.
  mainWindow.on('focus', () => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:focus');
    } catch { /* window is tearing down */ }
  });


  // Wait for the Next dev server to be ready. This only applies to local
  // development (`pnpm dev:electron`): the packaged app loads the hosted web
  // surface directly, so `wait-on` is never touched in production.
  (async () => {
    if (isDev) {
      const waitOnDev = loadWaitOn();
      if (waitOnDev) {
        try {
          await waitOnDev({ resources: [process.env.TURAEN_ELECTRON_URL || 'http://localhost:3000'], timeout: 20000, interval: 500 });
        } catch (e) {
          console.warn('[electron] Next dev server not reachable after wait, proceeding anyway');
        }
      }
    }
    const startUrl = isDev
      ? (process.env.TURAEN_ELECTRON_URL || 'http://localhost:3000/mac-test')
      : 'https://turaen.com/mac-test';
    mainWindow.loadURL(startUrl);
  })();

  let windowShown = false;
  const showMainWindow = () => {
    if (windowShown || !mainWindow || mainWindow.isDestroyed()) return;
    windowShown = true;
    mainWindow.show();
  };

  const showFallbackTimer = setTimeout(() => {
    if (!windowShown) {
      console.warn('[electron] ready-to-show timed out, forcing mainWindow.show()');
      showMainWindow();
    }
  }, 8000);

  mainWindow.once('ready-to-show', () => {
    clearTimeout(showFallbackTimer);
    showMainWindow();
  });

  // -------------------------------------------------------------------------
  // Offline / outage resilience. A main-frame load failure (offline network,
  // DNS error, or a temporary server outage) must never leave the user staring
  // at a blank frame or a raw Chromium error page. We render a self-contained,
  // styled dark-mode fallback with a working Retry button. The page re-invokes
  // the original navigation target, so Retry boots straight back into Turaen
  // once connectivity returns.
  // -------------------------------------------------------------------------
  const PACKAGED_FALLBACK_URL = 'https://turaen.com/mac-test';
  const renderLoadFailureScreen = (failedUrl, errorCode, errorDescription) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const target = failedUrl && /^https?:\/\//i.test(failedUrl) ? failedUrl : PACKAGED_FALLBACK_URL;
    const safeTarget = JSON.stringify(target);
    const safeReason = JSON.stringify(String(errorDescription || 'Network unavailable'));
    const safeCode = JSON.stringify(String(errorCode ?? ''));
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Turaen - Connection lost</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    display: grid; place-items: center;
    background-color: #0b0d10; color: #f3f4f6;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Turaen Sans', system-ui, sans-serif;
    -webkit-font-smoothing: antialiased; user-select: none;
  }
  .card {
    width: min(420px, calc(100vw - 48px));
    padding: 40px 36px; text-align: center;
    background-color: #0f1115; border: 1px solid #262a31; border-radius: 18px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }
  .mark {
    width: 52px; height: 52px; margin: 0 auto 22px;
    display: grid; place-items: center; border-radius: 14px;
    background-color: #16181d; border: 1px solid #262a31;
  }
  .mark svg { width: 26px; height: 26px; stroke: #9ca3af; }
  h1 { margin: 0 0 10px; font-size: 19px; font-weight: 600; letter-spacing: -0.01em; color: #fafafa; }
  p { margin: 0 0 26px; font-size: 14px; line-height: 1.6; color: #9ca3af; }
  button {
    -webkit-app-region: no-drag;
    width: 100%; padding: 11px 18px; font-size: 14px; font-weight: 500;
    color: #0b0d10; background-color: #f3f4f6; border: 1px solid #f3f4f6;
    border-radius: 10px; cursor: pointer; font-family: inherit;
    transition: background-color 140ms ease, border-color 140ms ease;
  }
  button:hover { background-color: #ffffff; border-color: #ffffff; }
  button:focus-visible { outline: 2px solid #9ca3af; outline-offset: 2px; }
  .detail { margin: 18px 0 0; font-size: 11.5px; color: #6b7280; word-break: break-word; }
</style></head>
<body>
  <div class="card">
    <div class="mark">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3v9" /><path d="M12 17.5h.01" />
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      </svg>
    </div>
    <h1>Connection lost</h1>
    <p>Turaen could not reach its servers. Check your network connection, then try again.</p>
    <button id="retry" autofocus>Retry</button>
    <p class="detail" id="detail"></p>
  </div>
  <script>
    (function () {
      var target = ${safeTarget};
      var reason = ${safeReason};
      var code = ${safeCode};
      document.getElementById('detail').textContent = code ? ('Error ' + code + ' - ' + reason) : reason;
      function retry() { window.location.href = target; }
      document.getElementById('retry').addEventListener('click', retry);
      window.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); retry(); }
      });
    })();
  </script>
</body></html>`;
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    mainWindow.loadURL(dataUrl).catch(() => { /* window is tearing down */ });
  };

  // Navigation guard: keep internal Turaen/auth routes inside the app, hand
  // external links to the user's default browser, and let the Retry fallback
  // (a `data:` URL) reload freely. A `turaen://` deep link is dispatched to the
  // renderer instead of being loaded as a page.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('data:text/html')) return;
    if (url.startsWith(`${TURAEN_PROTOCOL}://`)) {
      event.preventDefault();
      dispatchProtocolUrl(url);
      return;
    }
    let host = '';
    try { host = new URL(url).host; } catch { host = ''; }
    if (host && !app.isPackaged && new URL(url).origin === new URL(process.env.TURAEN_ELECTRON_URL || 'http://localhost:3000/mac-test').origin) return;
    const allowedHosts = new Set(['turaen.com', 'www.turaen.com', 'pay.turaen.com', 'localhost', '127.0.0.1']);
    if (!allowedHosts.has(host)) {
      event.preventDefault();
      void openPreferredExternalBrowser(url);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    console.error(`[electron] did-fail-load (${errorCode}): ${errorDescription} for ${validatedURL}`);
    // Ignore benign sub-frame aborts (e.g. a cancelled navigation / -3 ERR_ABORTED).
    if (isMainFrame === false || errorCode === -3) return;

    // A dev server emitting a 404 for a stale chunk or stylesheet during a
    // rebuild is the classic "unstyled HTML" flash. Clear the HTTP cache and
    // reload the main document once, cache-bypassed, so the fresh assets win.
    const isLocalDevUrl = typeof validatedURL === 'string' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\b/.test(validatedURL);
    if (isDev && isLocalDevUrl && mainWindow && !mainWindow.isDestroyed() && !mainWindow.__devReloadAttempted) {
      mainWindow.__devReloadAttempted = true;
      (async () => {
        try { await mainWindow.webContents.session.clearCache(); } catch { /* cache may already be empty */ }
        try { mainWindow.webContents.reloadIgnoringCache(); } catch { /* window may be tearing down */ }
      })();
      return;
    }

    clearTimeout(showFallbackTimer);
    showMainWindow();

    // Packaged builds: replace the blank frame / raw Chromium error page with
    // the styled dark-mode Retry screen so an offline launch still looks like
    // Turaen. Dev keeps the reloading behaviour above for fast iteration.
    if (!isDev && mainWindow && !mainWindow.isDestroyed()) {
      // Never trap the user in a fallback loop if it is the fallback itself that
      // failed to render (data: URLs do not emit network failures - defensive).
      if (typeof validatedURL === 'string' && validatedURL.startsWith('data:text/html')) return;
      renderLoadFailureScreen(validatedURL, errorCode, errorDescription);
    }
  });

  mainWindow.on('closed', () => {
    clearTimeout(showFallbackTimer);
    mainWindow = null;
  });
}

// Autonomous & Privacy Guardrail Subsystem
let privacyGuardInstance = null;
try {
  const { PrivacyGuardService, registerAutonomousIpcHandlers } = require('./dist/autonomous');
  registerAutonomousIpcHandlers(isTrustedModelRenderer);
  privacyGuardInstance = PrivacyGuardService.getInstance();
} catch (err) {
  console.warn('[autonomous] Could not initialize compiled autonomous module:', err.message);
}

app.whenReady().then(() => {
  // A second launch of the app never opens its own window: it defers to the
  // running instance (which receives the deep link via `second-instance`).
  if (!gotSingleInstanceLock) return;
  if (fsSync.existsSync(settingsPath())) workspaceSettings = JSON.parse(fsSync.readFileSync(settingsPath(), 'utf8'));

  if (privacyGuardInstance) {
    try {
      privacyGuardInstance.initialize();
      privacyGuardInstance.setStrictMode(Boolean(workspaceSettings?.localOnly));
    } catch (err) {
      console.warn('[autonomous] Failed to initialize PrivacyGuardService on defaultSession:', err.message);
    }
  }

  if (!privacyGuardInstance) {
    require('electron').session.defaultSession.webRequest.onBeforeRequest({urls:['<all_urls>']}, (request,cb) => {
      if (!workspaceSettings?.localOnly) return cb({});
      const url = new URL(request.url);
      const local = ['127.0.0.1','localhost','[::1]'].includes(url.hostname);
      const shellAsset = url.origin === 'https://turaen.com' && request.method === 'GET' &&
        (url.pathname === '/mac-test' || url.pathname.startsWith('/_next/static/') || ['image','font','stylesheet'].includes(request.resourceType));
      cb({cancel: /^https?:|^wss?:/.test(url.protocol) && !shellAsset && (!local || url.pathname.startsWith('/api/'))});
    });
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// ---------------------------------------------------------------------------
// Process cleanup on quit. A single, idempotent teardown so no orphan child
// processes survive after Turaen closes: every PTY/piped terminal session, any
// in-flight run-command child, the pending-command resolvers, the Night Shift
// daemon (and its log pump), and the active Ollama model pulls are all released.
// ---------------------------------------------------------------------------
let teardownComplete = false;
function cleanupChildProcesses() {
  if (teardownComplete) return;
  teardownComplete = true;

  // Terminal sessions (node-pty or piped shell children).
  for (const session of terminalSessions.values()) {
    try { session.kill(); } catch { /* already gone */ }
  }
  terminalSessions.clear();
  activeTerminalIds.clear();
  activeShells.clear();

  // Resolve any command still waiting on its done-marker so its promise settles
  // instead of hanging the event loop.
  for (const pending of pendingTerminalCommands.values()) {
    clearTimeout(pending.timer);
    pending.resolve({ success: false, stdout: '', stderr: '', error: 'Application is closing.' });
  }
  pendingTerminalCommands.clear();

  // Night Shift daemon + log pump.
  if (nightshiftLogPump) {
    clearInterval(nightshiftLogPump);
    nightshiftLogPump = null;
  }
  if (nightshiftDaemonPid) {
    try { process.kill(nightshiftDaemonPid); } catch { /* already exited */ }
    nightshiftDaemonPid = null;
  }

  // Abort any in-flight Ollama pull/chat requests so their sockets release.
  for (const controller of activeOllamaControllers.values()) {
    try { controller.abort(); } catch { /* already aborted */ }
  }
  activeOllamaControllers.clear();
}

app.on('before-quit', cleanupChildProcesses);
app.on('will-quit', cleanupChildProcesses);

app.on('window-all-closed', () => {
  // On non-macOS every window closed means the app is done: clean up children
  // and quit. macOS keeps the process alive in the dock until Cmd+Q.
  if (process.platform !== 'darwin') {
    cleanupChildProcesses();
    app.quit();
  }
});
