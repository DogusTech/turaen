const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Channels whose payloads may carry multimodal content. `ask-cloud-ai` forwards
// OpenAI-compatible `{ type: 'text' | 'image_url' }` parts straight to Azure AI
// Foundry; `ask-local-ai` maps base64 image parts into Ollama's `images` array.
const invokeChannels = new Set([
  'workspace-settings:get', 'workspace-settings:set', 'updates:check',
  'local-workspace:step',
  'read-file', 'read-file-in-workspace', 'ask-local-ai', 'abort-local-ai', 'ask-cloud-ai', 'abort-cloud-ai', 'write-file', 'list-dir',
  'inspect-workspace', 'write-file-in-workspace', 'edit-file-in-workspace', 'delete-file-in-workspace', 'run-command-in-workspace', 'run-command',
  'select-directory', 'terminal.start', 'terminal.close', 'workspace.get-git-branch', 'workspace:startup',
  'models:get-machine', 'models:get-runtime-status', 'ollama:list', 'ollama:pull', 'ollama:load', 'ollama:delete',
  'ollama:ensure-ready', 'ollama:get-binary', 'ollama:browse-binary', 'ollama:install',
  'github:get-auth', 'github:set-token', 'git_status', 'git_diff', 'git_create_branch', 'git_commit', 'git_push', 'github_create_pr',
  'nightshift:sync', 'nightshift:start', 'nightshift:status', 'nightshift:logs', 'nightshift:stop', 'nightshift:schedule', 'nightshift:test',
  'subscription:get', 'subscription:set',
  // Autonomous & Privacy channels
  'privacy:toggle-strict-mode', 'privacy:get-status', 'privacy:clear-audit',
  'git-sandbox:prepare', 'git-sandbox:diff', 'git-sandbox:restore',
  'overnight:start', 'overnight:get-checkpoint', 'overnight:abort', 'overnight:pause', 'overnight:list-active',
  // Hardware Profiler & Model Hub channels
  'hardware:get-profile', 'models:get-hub-catalog', 'models:hub-pull', 'models:hub-cancel-pull', 'models:hub-delete',
  // External browser hand-off (auth / checkout in the user's preferred browser)
  'shell:open-external-browser',
]);
const invokeChannelsExtended = ['window:minimize', 'window:toggle-maximize', 'window:close', 'theme:set'];
for (const channel of invokeChannelsExtended) invokeChannels.add(channel);
const sendChannels = new Set(['terminal.write', 'terminal.activate', 'terminal.resize']);
const eventChannels = new Set(['terminal.incomingData', 'ollama:pull-progress', 'ollama:install-progress', 'models:pull-progress', 'ollama:token', 'nightshift:log', 'auth:deep-link', 'app:focus']);

eventChannels.add('workspace:command-output');
// did-finish-load can precede React hydration on a cold protocol launch.
let queuedAuthLink = null;
let authListener = null;
ipcRenderer.on('auth:deep-link', (_event, url) => {
  if (authListener) authListener(url);
  else queuedAuthLink = url;
});
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  invoke(channel, ...args) {
    if (channel === 'workspace-settings:zoom' && [100,110,120,130].includes(args[0])) {
      webFrame.setZoomFactor(args[0] / 100);
      return Promise.resolve();
    }
    if (!invokeChannels.has(channel)) return Promise.reject(new Error(`IPC channel is not allowed: ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  send(channel, payload) {
    if (!sendChannels.has(channel)) throw new Error(`IPC channel is not allowed: ${channel}`);
    ipcRenderer.send(channel, payload);
  },
  on(channel, callback) {
    if (!eventChannels.has(channel)) throw new Error(`IPC event is not allowed: ${channel}`);
    if (channel === 'auth:deep-link') {
      authListener = callback;
      if (queuedAuthLink) {
        const url = queuedAuthLink;
        queuedAuthLink = null;
        callback(url);
      }
      return () => { if (authListener === callback) authListener = null; };
    }
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
