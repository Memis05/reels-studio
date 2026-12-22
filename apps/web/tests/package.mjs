import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../../../', import.meta.url))
const run = (exe, args) => execFileSync(exe, args, { stdio: 'inherit' })
const win = process.platform === 'win32'
if (
  process.env.CI ||
  !['win32', 'darwin'].includes(process.platform) ||
  (win && process.arch !== 'x64')
)
  throw Error('Local native build required')
run(join(root, '.venv', win ? 'Scripts/python.exe' : 'bin/python3'), [
  join(root, 'scripts/stage-desktop.py'),
])
// Compile into the fresh runtime, never copy a potentially stale web dist tree.
const renderer = join(root, 'output/desktop/runtime/apps/web/dist')
if (existsSync(renderer)) throw Error('Expected an empty renderer staging path')
const { build: buildRenderer } = await import('vite')
await buildRenderer({ build: { outDir: renderer, emptyOutDir: false } })
if (!existsSync(join(renderer, 'index.html'))) throw Error('Renderer missing')
const { build, Platform } = await import('electron-builder')
const target = win ? Platform.WINDOWS : Platform.MAC
const config = {
  extends: null,
  electronVersion: JSON.parse(
    (await import('node:fs')).readFileSync(
      'node_modules/electron/package.json',
    ),
  ).version,
  electronDist: join(root, 'apps/web/node_modules/electron/dist'),
}
process.chdir('desktop')
const { load } = await import('js-yaml')
Object.assign(
  config,
  load((await import('node:fs')).readFileSync('builder.yml', 'utf8')),
)
if (!win && process.env.APPLE_ID) config.mac.notarize = true
await build({
  targets: target.createTarget(
    process.argv.includes('--dir') ? 'dir' : win ? 'nsis' : 'dmg',
  ),
  config,
  publish: 'never',
})
const dir = join(root, 'output/distribution')
for (const name of readdirSync(dir).filter((n) =>
  n.endsWith(win ? '.exe' : '.dmg'),
)) {
  const digest = createHash('sha256')
  for await (const block of createReadStream(join(dir, name)))
    digest.update(block)
  writeFileSync(
    join(dir, name + '.sha256'),
    digest.digest('hex') + '  ' + name + '\n',
  )
}
