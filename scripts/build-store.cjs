'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { build, Platform, Arch } = require('electron-builder');
const config = require('../package.json');
const root = path.resolve(__dirname, '..');

async function run() {
  if (process.platform !== 'win32') throw new Error('Build the Store package on Windows.');
  const stage = await fs.mkdtemp(path.join(os.tmpdir(), 'turaen-store-'));
  async function copy(source, dest = source, filter) {
    const target = path.join(stage, dest);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.cp(path.resolve(root, source), target, { recursive: true, filter });
  }
  try {
    const { name, version, description, author, main } = config;
    await fs.writeFile(path.join(stage, 'package.json'), JSON.stringify({ name, version, description, author, main }));
    for (const file of ['main.js', 'preload.js', 'nightshift-daemon.js', 'public/icon.png', 'build/icon.ico', 'dist/local-context.js']) await copy(file);
    await copy('dist/autonomous', 'dist/autonomous', p => !path.extname(p) || p.endsWith('.js'));
    for (const pkg of ['systeminformation', 'node-pty']) {
      for (const entry of ['package.json', 'lib', 'LICENSE']) await copy(`node_modules/${pkg}/${entry}`, `vendor/${pkg}/${entry}`);
    }
    await copy('node_modules/node-pty/prebuilds/win32-x64', 'vendor/node-pty/prebuilds/win32-x64', p => !p.endsWith('.pdb'));
    for (const file of ['parser.js', 'bundle.js', 'LICENSE']) {
      const suffix = `next/dist/compiled/babel/${file}`;
      await copy(`node_modules/${suffix}`, `vendor/${suffix}`);
    }
    await build({
      projectDir: stage, targets: Platform.WINDOWS.createTarget(['appx'], Arch.x64),
      config: {
        ...config.build, electronVersion: require('electron/package.json').version,
        electronDist: path.dirname(require('electron')),
        directories: { output: path.join(root, 'release'), buildResources: path.join(root, 'build') },
        win: { ...config.build.win, icon: path.join(root, 'build/icon.ico') },
        files: [...config.build.files, { from: 'vendor', to: 'node_modules', filter: ['**/*'] }],
        asarUnpack: ['**/node-pty/prebuilds/**/*'],
        afterPack: ({ appOutDir }) => fs.rm(path.join(appOutDir, 'resources', 'default_app.asar'), { force: true }),
      },
    });
  } finally { await fs.rm(stage, { recursive: true, force: true }); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
