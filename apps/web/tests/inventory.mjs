import ts from 'typescript'
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { checks, native } from './qa-cases.mjs'
import { existsSync } from 'node:fs'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const dir = '../../output/qa'
mkdirSync(dir, { recursive: true })
const header =
  'id,screen,control,action,state,preconditions,steps,expected,platform,arch,build,viewport,method,test_id,actual,status,errors,evidence,issue,retest'
const entries = [header],
  ids = new Map()
const reviewed = new Map(),
  missing = []
const controls = new Set()
const version = JSON.parse(readFileSync('desktop/package.json', 'utf8')).version
const tag = version.replaceAll('.', '')
if (process.argv.includes('--review')) {
  for (const [test, marker, outcome, cases] of checks) {
    const suite =
      {
        'gallery-retest': 'windows-smoke',
        'library-more': 'library-smoke',
        extra: 'style',
        keyboard: 'style',
        drag: 'style',
        assets: 'windows-smoke',
        exit: 'lifecycle',
      }[test] || test
    const proof = 'output/' + tag + '-' + suite + '.log'
    if (
      [
        'model',
        'model-loopback',
        'amf-sync',
        'provider-controls',
        'update-controls',
      ].includes(test) &&
      !existsSync('../../' + proof)
    )
      continue
    if (!existsSync('../../' + proof)) throw Error('Missing proof ' + proof)
    const log = readFileSync('../../' + proof, 'utf8')
    let diagnostics = log
    if (test === 'update-controls') {
      for (const message of [
        'QA offline',
        'Neispravan potpis',
        'Neispravan sadržaj paketa',
      ]) {
        const line =
          "stderr Error occurred in handler for 'updates': Error: " + message
        if (diagnostics.split(/\r?\n/).filter((s) => s === line).length !== 1)
          throw Error('Expected one updater diagnostic for ' + message)
        diagnostics = diagnostics.replace(line, '')
      }
    }
    if (!log.trimEnd().endsWith('QA exit 0 version ' + version))
      throw Error('Incomplete or failed suite ' + proof)
    if (
      /FAIL|Traceback|AssertionError|TimeoutError|Error:|ERROR:/.test(
        diagnostics,
      )
    )
      throw Error('Unexpected diagnostic in ' + proof)
    if (!log.includes(marker)) continue
    for (const id of cases.split(' '))
      reviewed.set(id, { proof, outcome, test })
  }
}
function record(screen, control, action, state, expected, ref) {
  controls.add(screen === 'native' ? control : ref)
  const hash = createHash('sha256')
    .update(JSON.stringify([screen, control, action]))
    .digest('hex')
    .slice(0, 10)
  const count = (ids.get(hash) || 0) + 1
  ids.set(hash, count)
  const id = screen === 'native' ? control : screen + '-' + hash + '-' + count
  for (const [os, cpu] of [
    ['Windows', 'x64'],
    ['macOS', 'arm64'],
    ['macOS', 'x64'],
  ]) {
    const pass = os === 'Windows' ? reviewed.get(id) : null
    let blocker = ''
    if (os !== 'Windows') blocker = 'Local Mac of this architecture required'
    else if (id === 'Monitor') blocker = 'Additional physical display required'
    else if (id === 'Models.Corrupt')
      blocker = 'No controlled test mirror for installed model transfer'
    else if (
      /^Updates\.(?!Off)|^settings-(8b1ff1abb4|36d121eddf|0379e81a2b|4f911f1973)/.test(
        id,
      )
    )
      blocker = 'Missing configured release service and trusted signing key'
    else if (/^settings-(dc775504b2|7f54a44001)/.test(id))
      blocker =
        'Isolated download authorized only for previous test, existing library read-only'
    else if (/^settings-(20b75e11b5|8e0053e193|b974c69954)/.test(id))
      blocker =
        'Requires isolated test provider account, no modification of user credentials'
    else if (/^steps-(c593c71780|7d2f0078ef|796d79b45d)/.test(id))
      blocker =
        'No consent for additional provider calls or synthetic project text'
    const blocked = Boolean(blocker) && !pass
    if (!pass && os === 'Windows') missing.push(id)
    const row = [
      id,
      screen,
      control,
      action,
      state,
      'Disposable project',
      pass
        ? 'apps/web/tests/' +
          ({
            retained: 'upgrade',
            publish: 'windows-smoke',
            keyboard: 'studio-smoke',
            drag: 'studio-smoke',
            assets: 'windows-smoke',
            style: 'studio-smoke',
            extra: 'studio-smoke',
            studio: 'studio-smoke',
            exit: 'lifecycle',
            model: 'model-download',
            'library-more': 'library-smoke',
            'gallery-retest': 'windows-smoke',
          }[pass.test] || pass.test) +
          '.mjs'
        : action,
      expected,
      os,
      cpu,
      version + (os === 'Windows' ? ' installed' : ' target'),
      pass
        ? ['windows-smoke', 'gallery-retest', 'assets', 'publish'].includes(
            pass.test,
          )
          ? '1366x768 / 1920x1080'
          : pass.test.startsWith('library-')
            ? '1366x768'
            : ['style', 'extra', 'studio', 'keyboard', 'drag'].includes(
                  pass.test,
                )
              ? '1600x1000'
              : 'native'
        : 'unverified',
      pass
        ? 'Playwright Electron' +
          ({
            'model-loopback': ', simulated loopback mirror',
            'provider-controls': ', mocked account and intercepted API',
            'update-controls': ', test key and simulated release source',
          }[pass.test] || '')
        : 'source',
      id,
      pass?.outcome || '',
      pass ? 'PASS' : blocked ? 'BLOCKED' : 'NOT RUN',
      blocked
        ? blocker
        : id === 'Updates.Invalid' && pass
          ? 'Expected offline, invalid signature and invalid content errors'
          : pass?.test === 'relink'
            ? 'Expected HTTP 400 for mismatched bytes'
            : '',
      pass?.proof || ref,
      id === 'settings-8e0053e193-1'
        ? '0.1.10 stale login state after quick sign-in'
        : id === 'gallery-d99da08f0c-1'
          ? '0.1.2 rapid seek rolled back'
          : id === 'studio-1f16584a2c-1'
            ? '0.1.4 passive wheel handler'
            : '',
      id === 'settings-8e0053e193-1' && pass
        ? '0.1.11 final refresh and mocked account transition'
        : id === 'gallery-d99da08f0c-1' && pass
          ? '0.1.3 and later range input and four arrow presses'
          : id === 'studio-1f16584a2c-1' && pass
            ? '0.1.5 wheel zoom, unchanged pixel ratio, no console error'
            : '',
    ]
    entries.push(row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(','))
  }
}
for (const file of readdirSync('src').filter((f) => f.endsWith('.tsx'))) {
  const s = ts.createSourceFile(
    file,
    readFileSync('src/' + file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
  const str = (n) => n.getText(s).replace(/\s+/g, ' ').slice(0, 120)
  function visit(n) {
    const ref =
      'apps/web/src/' +
      file +
      ':' +
      (s.getLineAndCharacterOfPosition(n.getStart(s)).line + 1)
    const screen = file.split('.')[0]
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = str(n.tagName)
      const a = Object.fromEntries(
        n.attributes.properties
          .filter((p) => p.name)
          .map((p) => [
            str(p.name),
            p.initializer ? str(p.initializer) : 'true',
          ]),
      )
      const label =
        a['aria-label'] ||
        a.title ||
        a.placeholder ||
        a.name ||
        a.label ||
        n.parent.children?.map(str).join(' ').slice(0, 70) ||
        a.className ||
        ''
      const acts = Object.keys(a).filter((k) => /^on[A-Z]/.test(k))
      // Timeline wheel handler is native so it can cancel browser zoom.
      if (
        a.ref === '{scroller}' &&
        s.text.includes("addEventListener('wheel', zoomTimeline")
      ) {
        acts.push('onWheel')
        a.onWheel = 'Ctrl+wheel changes timeline zoom only'
      }
      if (
        !acts.length &&
        /^(a|input|button|textarea|select|option|video|canvas|summary|Button)$/.test(
          tag,
        )
      )
        acts.push('activate')
      for (const k of acts)
        record(
          screen,
          tag + ' ' + (a.type || '') + ' ' + label,
          k,
          a.disabled || a['aria-pressed'] || 'visible',
          a[k] || a.href || a.value || tag,
          ref,
        )
    } else if (ts.isIfStatement(n) && /\.key\b/.test(str(n.expression)))
      record(
        screen,
        str(n.expression),
        'keyboard',
        'focused',
        str(n.thenStatement),
        ref,
      )
    ts.forEachChild(n, visit)
  }
  visit(s)
}
for (const [name, action, expected] of native)
  record(
    'native',
    name,
    action,
    'desktop',
    expected,
    'apps/web/desktop/main.cjs',
  )
const total = (entries.length - 1) / 3
if (process.argv.includes('--validate')) {
  const ids = new Set(entries.slice(1).map((row) => row.split('"')[1]))
  const mapped = new Set(checks.flatMap(([, , , cases]) => cases.split(' ')))
  const stale = [...mapped].filter((id) => !ids.has(id))
  console.log({ controls: controls.size, total, mapped: mapped.size, stale })
  process.exit(stale.length || ids.size !== total ? 1 : 0)
}
if (process.argv.includes('--review')) {
  const all = entries
    .slice(1)
    .filter((_, i) => i % 3 === 0)
    .map((r) => r.split('"')[1])
  for (const id of reviewed.keys())
    if (!all.includes(id)) throw Error('Unmatched case ' + id)
  writeFileSync(
    dir + '/MISSING_IDS.md',
    '# Nepotvrđene radnje\n\n' +
      controls.size +
      ' mjesta kontrola po izvornom retku ili nativnom imenu.\n\nWindows x64 · ' +
      missing.length +
      ' / ' +
      total +
      '\n\n' +
      missing.join(', ') +
      '\n\nmacOS arm64 i x64 · svi ID-jevi matrice po arhitekturi\n\n' +
      all.join(', ') +
      '\n',
  )
  console.log('PASS Windows', total - missing.length, 'of', total)
}
writeFileSync(
  dir +
    (process.argv.includes('--review')
      ? '/UI_CONTROLS.csv'
      : '/UI_CONTROLS.source.csv'),
  entries.join('\n') + '\n',
)
console.log((entries.length - 1) / 3, 'source actions')
