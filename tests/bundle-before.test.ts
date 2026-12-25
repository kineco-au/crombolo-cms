/**
 * A signed bundle made before its files were hashed a piece at a time (story 819), which
 * still opens: its hash, its signature, and the words it is refused in once it is changed.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadBundle, openBundle } from '@crombolo/transfer'
import { packageDigest, verifyProvenance } from '../packages/server/src/provenance.ts'
import { extractTarball } from '../packages/server/src/tar.ts'

const MADE = join(import.meta.dir, 'fixtures/bundle-before/signed-site.tgz')
const INTEGRITY = 'sha256-87b57daebdc9a58f10da93f461aedd647c3c4163a3fccc672acc9e4e54e3dca7'
const DIGEST = 'sha256-6d1c9215777ee46df9482c78cbf4c799dace65191b3416cbccf8046084a7b973'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function opened(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-bundle-before-'))
  dirs.push(dir)
  await extractTarball(MADE, dir)
  return dir
}

const said = (dir: string) => loadBundle(dir).problems.map((p) => `${p.file}: ${p.message}`)

describe('a bundle made before', () => {
  test('opens, with the hash and the signature it was made with', async () => {
    const dir = await opened()
    const loaded = loadBundle(dir)
    expect(loaded.problems).toEqual([])
    expect(loaded.set?.manifest.integrity).toBe(INTEGRITY)
    expect(loaded.set?.nodes).toHaveLength(5)
    expect(loaded.blobs.size).toBe(4)
    expect(packageDigest(dir)).toBe(DIGEST)
    expect((await verifyProvenance(dir)).state).toBe('signed')
  })

  test('is refused in the same words with a media file changed, missing or added', async () => {
    const changed = await opened()
    const large = join(changed, 'media/a-1/large.bin')
    const bytes = readFileSync(large)
    const last = bytes.length - 1
    bytes[last] = (bytes[last] ?? 0) ^ 1
    writeFileSync(large, bytes)
    expect(said(changed)).toEqual([
      expect.stringMatching(
        /^bundle\.json: integrity does not match the files \(sha256-87b57\w+ vs sha256-\w+\) — the bundle is incomplete or was edited$/,
      ),
    ])
    expect((await verifyProvenance(changed)).state).toBe('invalid')

    const missing = await opened()
    unlinkSync(join(missing, 'media/a_1/empty.bin'))
    expect(said(missing)).toEqual([
      expect.stringContaining('media/a_1/empty.bin: '),
      expect.stringContaining('integrity does not match the files'),
    ])

    const extra = await opened()
    writeFileSync(join(extra, 'media/extra.bin'), 'x')
    expect(said(extra)).toEqual(['media/extra.bin: this file is not listed in media.json'])
  })

  test('says what is wrong in a page after its hash, page by page', async () => {
    const dir = await opened()
    const nodes = loadBundle(dir).set?.nodes.map((n) => join(dir, `nodes/${n.key}.json`)) ?? []
    const [first, second] = nodes.filter(existsSync).sort()
    writeFileSync(second as string, '{')
    writeFileSync(first as string, '{')
    const files = loadBundle(dir).problems.map((p) => p.file)
    expect(files.slice(0, 3)).toEqual([
      'bundle.json',
      (first as string).slice(dir.length + 1),
      (second as string).slice(dir.length + 1),
    ])
  })
})

describe('a bundle read once', () => {
  test('gives a media file only as it was checked', async () => {
    const dir = await opened()
    const loaded = loadBundle(dir)
    const { openBlob } = openBundle(loaded, undefined)
    const bytes = new Uint8Array(readFileSync(loaded.blobs.get('Cc/one.bin') as string))
    expect(openBlob('Cc/one.bin', bytes)).toEqual(bytes)
    expect(() => openBlob('Cc/one.bin', new Uint8Array([1, 2, 4]))).toThrow(
      'media/Cc/one.bin changed after the bundle was checked',
    )
  })

  test('knows whether its files are still the ones it read', async () => {
    const change: Record<string, (dir: string) => void> = {
      media: (dir) => appendFileSync(join(dir, 'media/a-1/large.bin'), 'x'),
      'a new media file': (dir) => writeFileSync(join(dir, 'media/extra.bin'), 'x'),
      'a public file': (dir) => appendFileSync(join(dir, 'public/robots.txt'), 'x'),
      'a new page': (dir) => writeFileSync(join(dir, 'nodes/extra.json'), '{}'),
      manifest: (dir) => {
        const file = join(dir, 'bundle.json')
        writeFileSync(file, readFileSync(file, 'utf8').replace('Before', 'After'))
      },
      'its package': (dir) => rmSync(join(dir, 'package.json')),
    }
    for (const [what, edit] of Object.entries(change)) {
      const dir = await opened()
      const loaded = loadBundle(dir)
      expect([what, loaded.unchanged()]).toEqual([what, true])
      edit(dir)
      expect([what, loaded.unchanged()]).toEqual([what, false])
    }
  })
})
