const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { randomUUID } = require('node:crypto')

const root = path.resolve(__dirname, '../..')
const workspace = process.env.TURAEN_DEMO_WORKSPACE
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const fps = 60
const shots = {}
const shot = async (name, window, limit = 90) => {
  const image = await window.webContents.capturePage()
  if (image.isEmpty()) throw new Error(`Empty native capture: ${name}`)
  const frames = shots[name] ||= []
  frames.push(image.toJPEG(94).toString('base64'))
  if (frames.length > limit) frames.shift()
}
function encoder() {
  for (const candidate of [process.env.FFMPEG_PATH, 'ffmpeg',
    spawnSync('python', ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' }).stdout?.trim()]) {
    if (candidate && spawnSync(candidate, ['-version'], { stdio: 'ignore' }).status === 0) return candidate
  }
  throw new Error('Install FFmpeg (libx264), set FFMPEG_PATH, or run python -m pip install imageio-ffmpeg.')
}
const ffmpeg = encoder()
require(path.join(root, 'main.js'))

// This function is serialized into the real renderer. It observes DOM evidence
// and scrolls existing elements; it never constructs a chat message or badge.
function inspect(focus) {
  const spans = [...document.querySelectorAll('span')]
  const exact = text => spans.find(el => el.textContent.trim() === text)
  const dialog = document.querySelector('[aria-labelledby="approval-title"]')
  const brief = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Send Anyway')
  if (brief) brief.click()
  const read = exact('Read retry.cjs')
  const failed = exact('Failed'), passed = exact('Passed')
  const diff = document.querySelector('.ideaai-message-content ~ div ins')
  const done = [...document.querySelectorAll('aside li')].filter(el => /\bcompleted\b/i.test(el.innerText)).length
  const target = { read, failed, diff, passed, plan: passed }[focus]
  if (target) target.scrollIntoView({ block: 'center', behavior: 'instant' })
  return {
    welcome: document.body.innerText.includes('Welcome to Turaen.') && !!exact('GPT-6.2 Astra') && document.body.innerText.includes('Retry handler'),
    approval: dialog ? dialog.querySelector('pre')?.textContent : null,
    read: !!read, failed: !!failed, diff: diff?.textContent || '', passed: !!passed, done,
    error: document.body.innerText.match(/Execution Error:\s*([^\n]{1,240})/)?.[1],
  }
}

async function capture() {
  await app.whenReady()
  let w
  for (let i = 0; i < 240; i++) {
    w = BrowserWindow.getAllWindows().find(win => win.webContents.getURL() === process.env.TURAEN_ELECTRON_URL)
    if (w && !w.webContents.isLoading() && await w.webContents.executeJavaScript(`(${inspect})().welcome`)) break
    w = null
    await wait(500)
  }
  if (!w) throw new Error('The Retry handler welcome screen with GPT-6.2 Astra did not become ready.')
  w.unmaximize()
  w.setContentSize(1500, 870)
  w.webContents.setZoomFactor(1)
  w.webContents.setBackgroundThrottling(false)
  await w.webContents.executeJavaScript('document.fonts.ready.then(()=>true)')
  await wait(550)
  await shot('welcome', w)
  await w.webContents.executeJavaScript("document.querySelector('textarea').focus()")
  const prompt = 'Fix the retry delay in retry.cjs. Run node --test retry.spec.cjs before and after the patch.'
  for (const word of prompt.match(/.{1,2}/g)) {
    await w.webContents.insertText(word)
    await wait(/[ .,]/.test(word) ? 64 : 32)
    await shot('typing', w)
  }
  w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
  w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
  const state = focus => w.webContents.executeJavaScript(`(${inspect})(${JSON.stringify(focus || '')})`)
  const source = fs.readFileSync(path.join(workspace, 'retry.cjs'), 'utf8')
  let complete = false
  for (let i = 0; i < 1200; i++) {
    const s = await state()
    if (s.error) throw new Error(`Astra stopped: ${s.error}`)
    if (s.approval != null) {
      const edit = s.approval.match(/^retry\.cjs\n- ([\s\S]+?)\n\+ ([\s\S]+)$/)
      const approvedPatch = edit && source.includes(edit[1]) && source.replace(edit[1], () => edit[2]) === source.replace('seconds * 1)', 'seconds * 1000)')
      if (s.approval !== 'node --test retry.spec.cjs' && !approvedPatch) throw new Error('Astra requested an action outside the recording fixture contract.')
      await w.webContents.executeJavaScript("[...document.querySelectorAll('[aria-labelledby=\"approval-title\"] button')].find(b=>b.innerText.trim()==='Approve').click()")
    } else {
      const name = s.passed ? 'passed' : s.diff ? 'diff' : s.failed ? 'failed' : s.read ? 'read' : null
      if (name) {
        await state(name)
        await shot(name, w, 35)
      }
      if (s.passed && s.done === 3) { complete = true; break }
    }
    await wait(70)
  }
  const fixed = fs.readFileSync(path.join(workspace, 'retry.cjs'), 'utf8')
  if (!complete || fixed !== source.replace('seconds * 1)', 'seconds * 1000)')) throw new Error('Missing verified on-disk repair or completed plan.')
  const proof = spawnSync(process.env.TURAEN_NODE_BINARY, ['--test', '--test-reporter=tap', 'retry.spec.cjs'], { cwd: workspace, encoding: 'utf8' })
  if (proof.status !== 0 || !/^# pass 2\r?$/m.test(proof.stdout)) throw new Error('Independent two-test verification failed.')
  // Keep a clean, legible hold from the same thread at each beat, even when
  // Azure responded between two samples. These are actual retained tool cards.
  for (const name of ['read', 'failed', 'diff', 'passed', 'plan']) {
    const s = await state(name)
    if (!s.read || !s.failed || !s.diff.includes('1000') || !s.passed || s.done !== 3) throw new Error('Missing conversation evidence.')
    await wait(230)
    await shot(name, w)
  }
  await shot('wide', w)
  console.log('Captured real read, failure, exact patch, two passing tests and three completed steps.')
  w.hide()
}

async function render() {
  const stage = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
  await stage.loadFile(path.join(__dirname, 'stage.html'))
  const js = code => stage.webContents.executeJavaScript(code)
  const font = fs.readFileSync(path.join(root, 'public/fonts/Turaen-Sans/TuraenSansRegular/Web-TT/TuraenSans.woff2')).toString('base64')
  await js(`prepare(${JSON.stringify(font)})`)
  const destination = path.join(root, 'trailer-turaen.mp4')
  const partial = path.join(root, `.trailer-${randomUUID()}.mp4`)
  const child = spawn(ffmpeg, ['-hide_banner','-loglevel','error','-nostdin','-y','-f','image2pipe','-framerate',String(fps),'-c:v','mjpeg','-i','pipe:0','-an','-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',partial], { stdio: ['pipe','ignore','inherit'] })
  const exited = once(child, 'close')
  child.stdin.on('error', () => {}) // Exit status and write callbacks report encoder failures.
  const timeline = [['welcome',1.5],['typing',3.1],['read',2.4],['failed',2.4],['diff',3.5],['passed',2.5],['plan',2.6],['wide',1.5],['outro',2]]
  try {
    let frame = 0
    for (const [name,duration] of timeline) {
      const frames = shots[name === 'outro' ? 'wide' : name]
      let last = -1
      for (let i = 0, n = Math.round(duration * fps); i < n; i++, frame++) {
        const p = i / (n - 1)
        const index = Math.min(frames.length - 1, Math.floor(p * frames.length * 1.32))
        const data = await js(`paint('${name}',${p},${frame},${index === last ? 'null' : JSON.stringify(frames[index])})`)
        last = index
        await new Promise((resolve,reject) => child.stdin.write(Buffer.from(data,'base64'), err => err ? reject(err) : resolve()))
      }
      console.log(`Rendered ${name}`)
    }
    child.stdin.end()
    if ((await exited)[0] !== 0) throw new Error('FFmpeg did not finish encoding.')
    const check = spawnSync(ffmpeg, ['-hide_banner','-i',partial,'-map','0:v:0','-f','null','-'], { encoding:'utf8' })
    if (check.status !== 0 || !/1920x1080/.test(check.stderr) || !/60 fps/.test(check.stderr) || !new RegExp(`frame=\\s*${frame}\\b`).test(check.stderr)) throw new Error('Export failed decode, frame count, size or cadence verification.')
    fs.renameSync(partial,destination)
    console.log(`Exported ${destination} (${frame} frames at ${fps} fps)`)
  } finally {
    if (child.exitCode === null) child.kill()
    fs.rmSync(partial,{force:true})
    stage.destroy()
  }
}
capture().then(render).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})
