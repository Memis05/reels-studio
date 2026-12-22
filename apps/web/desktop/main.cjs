const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  screen,
  shell,
  session,
} = require('electron')
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { once } = require('node:events')
const { createInterface } = require('node:readline')
const fs = require('node:fs/promises')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const source = require('./release.json')
const { validate, download } = require('./updates.cjs')

const win32 = process.platform === 'win32'
const icon = path.join(__dirname, 'icons', win32 ? 'icon.ico' : 'icon.png')
// Keep preview and UI in the same colour space as the reference web build.
app.commandLine.appendSwitch('force-color-profile','srgb')
const root = app.isPackaged
  ? path.join(process.resourcesPath, 'runtime')
  : path.resolve(__dirname, '../../..')
const profile = app.getPath('userData')
const config = path.join(profile, 'window.json')
const recovery = path.join(profile,'recovery-v1.json')
let pendingDraft=Promise.resolve()
const secret = randomBytes(32).toString('hex')
const headers = { 'X-Reels-Local': secret }
let win,
  child,
  origin,
  dirty = false,
  closing = false,
  checking = false,
  controller,
  prefs = {},
  writing = Promise.resolve(),
  downloading = 0
function save() {
  const body = JSON.stringify(prefs)
  writing = writing
    .then(async () => {
      await fs.writeFile(config + '.tmp', body)
      await fs.rename(config + '.tmp', config)
    })
    .catch(() => error('Nije moguće sačuvati postavke prozora.'))
  return writing
}
function error(message) {
  dialog.showErrorBox('Reels Studio AI', message)
}
function send(command) {
  if (win && !win.isDestroyed()) win.webContents.send('command', command)
}
function trusted(e) {
  return (
    e.sender === win.webContents &&
    e.senderFrame === win.webContents.mainFrame &&
    new URL(e.senderFrame.url).origin === origin
  )
}
function bind(name, handler) {
  ipcMain.handle(name, async (e, ...args) => {
    if (!trusted(e)) throw Error('Neovlašten poziv')
    return handler(...args)
  })
}
async function backend() {
  const python = path.join(
    root,
    app.isPackaged ? 'python' : '.venv',
    win32 ? (app.isPackaged ? '' : 'Scripts') : 'bin',
    win32 ? 'python.exe' : 'python3',
  )
  const env = {
    ...process.env,
    PYTHONPATH: path.join(root, 'apps', 'api'),
    PYTHONNOUSERSITE: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUTF8: '1',
  }
  if (app.isPackaged) {
    env.PATH = path.join(root, 'bin') + path.delimiter + process.env.PATH
    delete env.PYTHONHOME
    for (const key of Object.keys(env))
      if (key.startsWith('REELS_PYTHON_') && !path.isAbsolute(env[key]))
        delete env[key]
    for (const binary of ['ffmpeg', 'ffprobe'])
      await fs.access(path.join(root, 'bin', binary + (win32 ? '.exe' : '')), 1)
  }
  child = spawn(python, ['-m', 'studio.desktop', String(prefs.port || 0)], {
    env,
    cwd: root,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stderr.on('data', (data) =>
    console.warn(
      'Studio:',
      String(data)
        .replaceAll(root, '[app]')
        .replaceAll(app.getPath('home'), '[home]'),
    ),
  )
  child.on('exit', () => {
    if (!closing && win) {
      error('Lokalni servis je zaustavljen. Ponovo pokrenite aplikaciju.')
      app.exit(1)
    }
  })
  const ready = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', () =>
      reject(
        Error(
          'Servis se nije pokrenuo. Provjerite biblioteku i zatvorite drugu instancu.',
        ),
      ),
    )
    createInterface({ input: child.stdout }).once('line', (line) =>
      resolve(Number(line)),
    )
  })
  child.stdin.on('error', () => {})
  child.stdin.write(secret + '\n')
  const port = await Promise.race([ready, delay(30000).then(() => 0)])
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('Neispravan port servisa')
  origin = 'http://127.0.0.1:' + port
  prefs.port = port
  await save()
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw Error('Lokalni servis nije dostupan.')
    const r = await fetch(origin + '/api/health', {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    }).catch(() => null)
    if (r?.ok && (await r.json()).application === 'reels-studio-ai') return
    await delay(100)
  }
  throw Error('Lokalni servis nije odgovorio.')
}
async function safe() {
  if (downloading || controller) {
    error('Sačekajte završetak ili prekinite preuzimanje.')
    return false
  }
  let active = true
  try {
    active =
      (
        await (
          await fetch(origin + '/api/desktop/busy', {
            headers,
            signal: AbortSignal.timeout(2500),
          })
        ).json()
      ).busy !== false
  } catch {}
  if (!dirty && !active) return true
  return (
    (
      await dialog.showMessageBox(win, {
        message: 'Nesačuvane izmjene ili aktivni poslovi mogu biti prekinuti.',
        buttons: ['Ostani', 'Izađi'],
        cancelId: 0,
        defaultId: 0,
      })
    ).response === 1
  )
}
async function close(installer) {
  if (checking || closing) return
  checking = true
  try {
    if (!(await safe())) return
    if (installer) {
      const problem = await shell.openPath(installer)
      if (problem) throw Error(problem)
    }
    closing = true
    prefs.bounds = win.getNormalBounds()
    prefs.maximized = win.isMaximized()
    await save()
    await pendingDraft
    win.destroy()
    child.stdin.end()
    await Promise.race([once(child, 'exit'), delay(8000)])
    if (child.exitCode === null) child.kill()
    app.quit()
  } finally {
    checking = false
  }
}
async function update(action) {
  const configured = Boolean(
    source.manifest.startsWith('https://') && source.publicKey,
  )
  const info = () => ({
    configured,
    auto: !!prefs.auto,
    manual: source.manual.startsWith('https://'),
    version: app.getVersion(),
  })
  if (action === 'status') return info()
  if (action === 'manual' && info().manual) {
    await shell.openExternal(source.manual)
    return info()
  }
  if (!configured) throw Error('Izvor nije podešen.')
  if (action === 'toggle') {
    prefs.auto = !prefs.auto
    await save()
    return info()
  }
  if (action === 'cancel') {
    controller?.abort()
    return info()
  }
  if (!['check', 'background'].includes(action) || controller)
    throw Error('Provjera je već u toku.')
  controller = new AbortController()
  let file
  try {
    const r = await fetch(
      source.manifest
        .replace('{platform}', process.platform)
        .replace('{arch}', process.arch),
      {
        redirect: 'error',
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(15000),
        ]),
      },
    )
    if (!r.ok) throw Error('Server nije dostupan.')
    const m = await r.json()
    if (!validate(m, source.publicKey, app.getVersion())) {
      if (action === 'check')
        await dialog.showMessageBox(win, {
          message: 'Koristite najnoviju verziju.',
        })
    } else if (
      (
        await dialog.showMessageBox(win, {
          message: 'Preuzeti verziju ' + m.version + '?',
          buttons: ['Odustani', 'Preuzmi'],
        })
      ).response === 1
    ) {
      file = await download(m, app.getPath('temp'), AbortSignal.any([
        controller.signal, AbortSignal.timeout(60 * 60 * 1000),
      ]), (p) => {
        win.setProgressBar(p / 100)
        send('progress:' + p)
      })
    }
  } catch (e) {
    if (controller.signal.aborted && e.name === 'AbortError') return info()
    throw e
  } finally {
    controller = null
    win.setProgressBar(-1)
    send('progress:')
  }
  if (file) {
    try {
      const choice = await dialog.showMessageBox(win, {
        message: 'Zatvoriti studio i otvoriti provjereni instalacijski paket?',
        buttons: ['Kasnije', 'Instaliraj'],
      })
      if (choice.response === 1) await close(file)
    } finally {
      if (!closing) {
        await fs.rm(file, { force: true })
        await fs.rmdir(path.dirname(file))
      }
    }
  }
  return info()
}
function fit(bounds) {
  const area = (
    bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay()
  ).workArea
  const width = Math.min(area.width, bounds?.width || 1440),
    height = Math.min(area.height, bounds?.height || 900)
  return {
    width,
    height,
    x: Math.max(
      area.x,
      Math.min(bounds?.x ?? area.x, area.x + area.width - width),
    ),
    y: Math.max(
      area.y,
      Math.min(bounds?.y ?? area.y, area.y + area.height - height),
    ),
  }
}
async function start() {
  try {
    prefs = JSON.parse(await fs.readFile(config, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') error('Postavke prozora nisu čitljive.')
  }
  await backend()
  const ses = session.defaultSession
  // The editor requests HTML fullscreen on its local preview. All other
  // permissions stay denied, including requests from embedded documents.
  const localPreview = (contents, permission, url) =>
    permission === 'fullscreen' &&
    win && !win.isDestroyed() &&
    contents === win.webContents &&
    contents.getURL().startsWith(origin + '/') &&
    (url === origin || url?.startsWith(origin + '/'))
  ses.setPermissionRequestHandler((contents, permission, reply, details) =>
    reply(Boolean(details.isMainFrame && localPreview(contents, permission, details.requestingUrl))),
  )
  ses.setPermissionCheckHandler((contents, permission, requestingOrigin, details) =>
    Boolean(details.isMainFrame !== false && localPreview(contents, permission, requestingOrigin)),
  )
  ses.webRequest.onBeforeRequest((d, cb) =>
    cb({
      cancel:
        !d.url.startsWith(origin + '/') &&
        !d.url.startsWith('blob:' + origin + '/') &&
        !d.url.startsWith('data:'),
    }),
  )
  ses.webRequest.onBeforeSendHeaders((d, cb) =>
    cb({
      requestHeaders: d.url.startsWith(origin + '/')
        ? { ...d.requestHeaders, ...headers }
        : d.requestHeaders,
    }),
  )
  ses.webRequest.onHeadersReceived((d, cb) =>
    cb({
      responseHeaders: {
        ...d.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        ],
      },
    }),
  )
  win = new BrowserWindow({
    ...fit(prefs.bounds),
    backgroundColor: '#101116',
    icon,
    show: false,
    // The renderer draws its own title bar and window controls.
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })
  const wc = win.webContents
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.setWindowOpenHandler(({ url }) => {
    const u = new URL(url)
    if (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      [
        'auth.openai.com',
        'business.facebook.com',
        'www.tiktok.com',
        'www.youtube.com',
      ].includes(u.hostname)
    )
      shell.openExternal(url).catch(() => error('Nije moguće otvoriti link.'))
    return { action: 'deny' }
  })
  wc.on('preload-error', () => error('Desktop funkcije nisu dostupne.'))
  wc.on('render-process-gone', () => {
    if (!closing) {
      error('Interfejs je prekinut. Otvaram studio.')
      win.loadURL(origin + '/')
    }
  })
  wc.on('unresponsive', () => error('Interfejs trenutno ne odgovara.'))
  ses.on('will-download', (event, item, contents) => {
    if (contents !== wc || !item.getURL().startsWith(origin + '/api/')) {
      event.preventDefault()
      return
    }
    downloading++
    item.setSaveDialogOptions({
      defaultPath: path.join(
        prefs.folder || app.getPath('downloads'),
        path.basename(item.getFilename()),
      ),
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    })
    item.once('done', (_, state) => {
      downloading--
      if (state === 'interrupted') error('Preuzimanje nije završeno.')
    })
  })
  bind('folder', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
    })
    if (
      !r.canceled &&
      r.filePaths.length === 1 &&
      path.isAbsolute(r.filePaths[0])
    ) {
      prefs.folder = r.filePaths[0]
      await save()
    }
    return prefs.folder || app.getPath('downloads')
  })
  const framed = () => ({
    maximized: win.isMaximized(),
    fullscreen: win.isFullScreen(),
  })
  bind('window', (action) => {
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize')
      win.isMaximized() ? win.unmaximize() : win.maximize()
    else if (action === 'close') win.close()
    return framed()
  })
  const framing = () => {
    if (!win.isDestroyed()) wc.send('window-state', framed())
  }
  for (const event of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'])
    win.on(event, framing)
  bind('updates', update)
  bind('graphics', () => {
    const status = app.getGPUFeatureStatus()
    return {
      compositing: status.gpu_compositing || 'unknown',
      decoding: status.video_decode || 'unknown',
      canvas: status['2d_canvas'] || status.canvas || 'unknown',
    }
  })
  bind('recover',async()=>{
    await pendingDraft
    try{
      const data=await fs.readFile(recovery,'utf8')
      if(data.length>8*1024*1024)throw Error('Kopija je prevelika.')
      return data
    }catch(e){if(e.code==='ENOENT')return null;throw Error('Kopija oporavka nije čitljiva.')}
  })
  bind('snapshot',async body=>{
    if(body!==null){
      if(typeof body!=='string'||body.length>8*1024*1024)throw Error('Prevelika kopija.')
      const draft=JSON.parse(body)
      if(!/^[a-f0-9-]{36}$/.test(draft?.pid)||!Array.isArray(draft.rows)||!draft.clip)throw Error('Neispravna kopija.')
    }
    const op=pendingDraft.then(async()=>{
      if(body===null)return fs.rm(recovery,{force:true})
      await fs.writeFile(recovery+'.tmp',body,{mode:0o600})
      await fs.rename(recovery+'.tmp',recovery)
    })
    pendingDraft=op.catch(()=>{})
    await op
  })
  ipcMain.on('dirty', (e, b) => {
    if (trusted(e) && typeof b === 'boolean') dirty = b
  })
  const command = (label, accelerator, id) => ({
    label,
    accelerator,
    click: () => send(id),
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      {
        label: 'Projekat',
        submenu: [
          command('Otvori snimak', 'CmdOrCtrl+O', 'open'),
          command('Sačuvaj', 'CmdOrCtrl+S', 'save'),
          command('Sačuvaj kao kopiju', 'CmdOrCtrl+Shift+S', 'copy'),
          command('Postavke', 'CmdOrCtrl+,', 'settings'),
          { role: 'close' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'Prikaz',
        submenu: [{ role: 'togglefullscreen' }, { role: 'minimize' }],
      },
    ]),
  )
  win.on('close', (e) => {
    if (!closing) {
      e.preventDefault()
      close().catch((e) => error(e.message))
    }
  })
  app.on('before-quit', (e) => {
    if (!closing) {
      e.preventDefault()
      close().catch((e) => error(e.message))
    }
  })
  screen.on('display-removed', () => {
    if (!win.isDestroyed()) win.setBounds(fit(win.getBounds()))
  })
  for (let attempt = 0; ; attempt++) {
    try {
      await win.loadURL(origin + '/')
      break
    } catch (failure) {
      if (attempt >= 2 || !String(failure).includes('ERR_NO_BUFFER_SPACE')) throw failure
      console.warn('Privremena greška lokalne veze. Ponavljam učitavanje.')
      await delay(750 * (attempt + 1))
    }
  }
  if (prefs.maximized) win.maximize()
  win.show()
  if (prefs.auto && source.manifest)
    update('background').catch(() =>
      error('Provjera nadogradnji nije uspjela.'),
    )
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win) {
      win.restore()
      win.focus()
    }
  })
  app
    .whenReady()
    .then(() => {
      // Packaged macOS builds take the .icns; this covers runs from source.
      if (!app.isPackaged) app.dock?.setIcon(path.join(__dirname, 'icons', 'icon.png'))
      return start()
    })
    .catch((e) => {
      closing = true
      child?.stdin.end()
      error('Pokretanje nije uspjelo. ' + e.message)
      app.exit(1)
    })
}
