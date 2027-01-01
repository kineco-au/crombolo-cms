/** Story 1279: a folder restored on one site and pulled by another that had deleted it for good. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dialectUnderTest } from './support/db.ts'
import { type Site, TwoSites } from './support/two-sites.ts'

setDefaultTimeout(240_000)

const ACCEPT = ['--accept-lossy', 'page-deleted']

describe(`restored by the command line, and pulled (${dialectUnderTest})`, () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: {}, b: {} })
    for (const site of ['a', 'b'] as const) await sites.ok(site, 'types', 'sync')
  })
  afterAll(() => sites?.close())

  const named = async (site: Site, under?: string) => {
    const ran = await sites.run(site, [
      ...['media', 'list', '-o', 'json'],
      ...(under ? ['--under', under] : []),
    ])
    return [...ran.all.matchAll(/"name":\s*"([^"]+)"/g)].map(([, name]) => name).sort()
  }
  const pull = () => sites.ok('b', 'workspace', 'pull', '--from', 'a', '--publish', '--yes')

  test('a media folder with a folder and files in it arrives whole', async () => {
    mkdirSync(sites.at('a', 'papers', 'older'), { recursive: true })
    writeFileSync(sites.at('a', 'papers', 'new.txt'), 'new')
    writeFileSync(sites.at('a', 'papers', 'older', 'old.txt'), 'old')
    await sites.ok('a', 'media', 'folder', 'new', '/Kept', '--workspace', 'Papers', '--new')
    await sites.ok('a', 'media', 'import', 'papers', '--under', '/Kept', '--workspace', 'Papers')
    await sites.ok('a', 'workspace', 'publish', 'Papers', '--yes')
    await pull()
    const inIt = [await named('a', '/Kept'), await named('a', '/Kept/older')]
    expect(inIt.flat().length).toBeGreaterThanOrEqual(3)
    expect([await named('b', '/Kept'), await named('b', '/Kept/older')]).toEqual(inIt)

    await sites.ok('a', 'media', 'delete', '/Kept', '--workspace', 'Gone', '--new')
    await sites.ok('a', 'workspace', 'publish', 'Gone', '--yes', ...ACCEPT)
    await sites.ok('b', 'media', 'delete', '/Kept', '--workspace', 'Gone', '--new')
    await sites.ok('b', 'workspace', 'publish', 'Gone', '--yes', ...ACCEPT)
    await sites.ok('b', 'recycle-bin', 'empty', '--media', '--yes')
    expect(await named('b')).not.toContain('Kept')

    await sites.ok('a', 'recycle-bin', 'restore', 'Kept')
    await pull()
    expect([await named('b', '/Kept'), await named('b', '/Kept/older')]).toEqual(inIt)
  })
})
