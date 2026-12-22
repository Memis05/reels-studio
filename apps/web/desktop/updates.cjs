const { createHash, verify } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { createWriteStream } = require('node:fs')
const fs = require('node:fs/promises')
const path = require('node:path')

function newer(v, current) {
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw Error('Neispravna verzija')
  const parts = current.split('.')
  return (
    (v
      .split('.')
      .map((p, i) => Number(p) - Number(parts[i]))
      .find((n) => n !== 0) || 0) > 0
  )
}
function validate(m, key, current) {
  if (
    !m ||
    m.platform !== process.platform ||
    m.arch !== process.arch ||
    !/^[a-f0-9]{64}$/.test(m.sha256) ||
    !Number.isSafeInteger(m.size) ||
    m.size < 1 ||
    m.size > 2 ** 32 ||
    !/^https:\/\//.test(m.url)
  )
    throw Error('Neispravan manifest')
  const payload = JSON.stringify([
    m.version,
    m.platform,
    m.arch,
    m.url,
    m.size,
    m.sha256,
  ])
  if (
    !verify(null, Buffer.from(payload), key, Buffer.from(m.signature, 'base64'))
  )
    throw Error('Neispravan potpis')
  return newer(m.version, current)
}
async function download(m, dir, signal, progress) {
  const r = await fetch(m.url, { signal, redirect: 'error' })
  if (!r.ok) throw Error('HTTP ' + r.status)
  const hash = createHash('sha256')
  const file = path.join(
    await fs.mkdtemp(path.join(dir, 'reels-update-')),
    'Reels' + (process.platform === 'win32' ? '.exe' : '.dmg'),
  )
  let bytes = 0
  try {
    await pipeline(
      r.body,
      async function* (source) {
        for await (const chunk of source) {
          bytes += chunk.length
          if (bytes > m.size) throw Error('Paket je prevelik')
          hash.update(chunk)
          progress(Math.floor((100 * bytes) / m.size))
          yield chunk
        }
      },
      createWriteStream(file, { flags: 'wx' }),
      { signal },
    )
    if (bytes !== m.size || hash.digest('hex') !== m.sha256)
      throw Error('Neispravan sadržaj paketa')
    return file
  } catch (e) {
    await fs.rm(file, { force: true })
    await fs.rmdir(path.dirname(file))
    throw e
  }
}
module.exports = { validate, download, newer }
