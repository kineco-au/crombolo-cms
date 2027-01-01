/**
 * Story 1120: an import that brings other bytes for a media file is a change like any other. What
 * is live stays as it is until that is published, and has the new file then.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { picture } from './support/media-languages.ts'
import { undoneByCommand } from './support/undone.ts'

let site: LocalSite
const FILES = { 'notes.txt': ['first', 'second', 'third'].map((text) => Buffer.from(text)) }
const PICTURES = { 'shop.png': [picture(16, 8), picture(8, 16), picture(4, 4)] }
const WAS: Record<string, Uint8Array[]> = { ...FILES, ...PICTURES }

const ok = (...args: string[]) => {
  const run = cli(site, args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const put = (at: number) => {
  for (const [name, held] of Object.entries(WAS))
    writeFileSync(join(site.dir, 'content', 'media', name), held[at] as Uint8Array)
}
/** Each file Main has, by which of its versions it is. */
const live = (): Record<string, number> => {
  const out = join(site.dir, 'out')
  rmSync(out, { recursive: true, force: true })
  ok('media', 'export', '--out', out)
  return Object.fromEntries(
    readdirSync(out)
      .filter((name) => WAS[name])
      .map((name) => [
        name,
        (WAS[name] as Uint8Array[]).findIndex((held) =>
          readFileSync(join(out, name)).equals(Buffer.from(held)),
        ),
      ]),
  )
}
const each = (at: number) => ({ 'notes.txt': at, 'shop.png': at })
const publish = (said: string) => {
  const change = /changes publish ([\w-]+)/.exec(said)?.[1]
  expect(change, said).toBeTruthy()
  ok('changes', 'publish', change as string, '--yes')
  return change as string
}

beforeAll(() => {
  site = localSite('import-replaces-media')
  mkdirSync(join(site.dir, 'content', 'media'), { recursive: true })
  ok('types', 'sync')
}, 60_000)
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

describe('a media file with other bytes in an import', () => {
  test('is live once the change is published, each time, and undone with it', async () => {
    put(0)
    publish(ok('site', 'apply'))
    expect(live()).toEqual(each(0))

    put(1)
    const said = ok('site', 'apply')
    expect(live()).toEqual(each(0))
    const second = publish(said)
    expect(live()).toEqual(each(1))
    expect(ok('site', 'apply')).toContain('Nothing to import')

    put(2)
    const third = publish(ok('site', 'apply'))
    expect(live()).toEqual(each(2))

    await undoneByCommand((args) => cli(site, [...args]), third)
    expect(live()).toEqual(each(1))
    await undoneByCommand((args) => cli(site, [...args]), second)
    expect(live()).toEqual(each(0))
  }, 120_000)
})
