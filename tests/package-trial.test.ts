/** Story 1220: what a trial of packages needs of the site, what it says, and who waits for it: each by a table. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CHANGE_REQUEST_IDLE_SECONDS,
  mayWait,
  whileNothingIsSent,
} from '../packages/server/src/change-requests.ts'
import {
  foldersNamed,
  installFailed,
  tryPackages,
  upFrom,
} from '../packages/server/src/package-trial.ts'
import { createTrialsBeside, dueSince, turnOf } from '../packages/server/src/trials-beside.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'
import { writeFiles } from './support/schema-files.ts'

const HOUR = 3600_000

describe('the files beside package.json an install reads', () => {
  test.each([
    ['none', {}, []],
    [
      'a version, a tag and an address',
      { dependencies: { a: '^1.0.0', b: 'latest', c: 'https://x.y/c.tgz' } },
      [],
    ],
    ['a folder', { dependencies: { a: 'file:./words' } }, ['words']],
    ['a bare path', { devDependencies: { a: './words', b: '../b' } }, ['../b', 'words']],
    ['one above', { optionalDependencies: { a: 'file:../../a' } }, ['../../a']],
    ['a full path', { dependencies: { a: 'file:/srv/a' } }, []],
    ['the site itself', { dependencies: { a: 'file:.' } }, []],
    ['overrides', { overrides: { a: 'file:./a' }, resolutions: { b: 'file:b' } }, ['a', 'b']],
    [
      'a patch',
      { patchedDependencies: { 'a@1.0.0': 'patches/a@1.0.0.patch' } },
      ['patches/a@1.0.0.patch'],
    ],
    ['not JSON', undefined, []],
  ])('%s', (_what, json, named) => {
    expect(foldersNamed(json === undefined ? '{' : JSON.stringify(json))).toEqual(named)
  })

  test('how far above the site they go', () => {
    expect(upFrom([])).toBe(0)
    expect(upFrom(['words', '../b', '../../a/b'])).toBe(2)
  })
})

test('what a failed install says: its errors, with no address’s password and no folder of the trial', () => {
  const said = installFailed(
    'bun install v1.4.5\nerror: GET https://me:secret@packages.example/word - 404\nerror: word@1.0.0 failed to resolve in /site/.crombolo/trying/1/site\n',
    '/site/.crombolo/trying/1/site',
  )
  expect(said).toBe(
    'Its packages can’t be installed: GET https://packages.example/word - 404; word@1.0.0 failed to resolve in the site’s folder.',
  )
  expect(installFailed('', '/x')).toBe('Its packages can’t be installed.')
})

describe('one that is due, with others due before it', () => {
  test.each([
    [
      'nobody before it',
      { before: 0, packagesBefore: false, packages: false, inCommon: false },
      'now',
    ],
    [
      'nobody, and its own packages',
      { before: 0, packagesBefore: false, packages: true, inCommon: false },
      'now',
    ],
    [
      'one that changes no packages',
      { before: 1, packagesBefore: false, packages: false, inCommon: false },
      'waits',
    ],
    [
      'one that tries its packages',
      { before: 1, packagesBefore: true, packages: false, inCommon: false },
      'passes',
    ],
    [
      'one that does, and changes what it changes',
      { before: 1, packagesBefore: true, packages: false, inCommon: true },
      'waits',
    ],
    [
      'one that does, as it does itself',
      { before: 1, packagesBefore: true, packages: true, inCommon: false },
      'waits',
    ],
  ] as const)('%s', (_what, given, turn) => {
    expect(turnOf(given)).toBe(turn)
  })

  test('its hour counts from when it last waited behind a trial', () => {
    const at = new Date('2027-01-04T08:00:00Z')
    const waited = new Date('2027-01-04T09:30:00Z')
    expect(dueSince(at, undefined)).toEqual(at)
    expect(dueSince(at, waited)).toEqual(waited)
    expect(dueSince(waited, at)).toEqual(waited)
  })
})

describe('packages tried in a folder of their own', () => {
  let registry: TestRegistry
  let root: string
  beforeAll(() => {
    registry = testRegistry()
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'package-trial-'))
    writeFiles(root, { 'bunfig.toml': registry.bunfig })
  })
  afterAll(async () => {
    rmSync(root, { recursive: true, force: true })
    await registry.stop()
  })
  const trials = () => readdirSync(join(root, '.crombolo', 'trying'))
  const trying = (texts: { json: string; lock?: string }, more = {}) =>
    tryPackages({
      siteDir: root,
      texts: { 'package.json': texts.json, 'bun.lock': texts.lock ?? null, 'bun.lockb': null },
      ...more,
    })

  test('a package in the site’s folder, one above it, a workspace and a patch are found', async () => {
    const above = join(root, '..', `above-${crypto.randomUUID()}`)
    try {
      mkdirSync(above)
      writeFileSync(join(above, 'package.json'), '{ "name": "above", "version": "1.0.0" }')
      writeFiles(root, {
        'words/one/package.json': '{ "name": "one", "version": "1.0.0" }',
        'parts/two/package.json': '{ "name": "two", "version": "1.0.0" }',
        'patches/one@1.0.0.patch': '',
      })
      const json = (dependencies: Record<string, string>, more = {}) =>
        `${JSON.stringify({ name: 'site', dependencies, ...more })}\n`
      const each: Array<Record<string, string>> = [
        { one: 'file:./words/one' },
        { above: `file:../${above.split('/').at(-1)}` },
        { two: 'workspace:*' },
      ]
      for (const dependencies of each)
        expect(await trying({ json: json(dependencies, { workspaces: ['parts/*'] }) })).toBe(
          undefined,
        )
      expect(await trying({ json: json({ none: 'file:./words/none' }) })).toContain(
        'Its packages can’t be installed',
      )
      expect(existsSync(join(root, 'parts', 'two', 'node_modules'))).toBe(false)
      expect(existsSync(join(above, 'node_modules'))).toBe(false)
      expect(trials()).toEqual([])
    } finally {
      rmSync(above, { recursive: true, force: true })
    }
  })

  test('one that takes too long, and one the site stops in, are given up', async () => {
    const word = registry.package()
    const release = registry.hold()
    try {
      const texts = { json: word.json, lock: word.lock }
      expect(await trying(texts, { limitMs: 300 })).toBe(
        'Its packages were not installed within ten minutes.',
      )
      const stopping = new AbortController()
      const tried = trying(texts, { signal: stopping.signal })
      await Bun.sleep(200)
      stopping.abort()
      expect(await tried).toBe('The site stopped while it tried the packages. Publish it again.')
      expect(trials()).toEqual([])
    } finally {
      release()
    }
  })
})

test('one missed while the site was down is not taken for one that waited', () => {
  const trials = createTrialsBeside(HOUR)
  const at = new Date('2027-01-04T08:00:00Z')
  const past = (hours: number) => new Date(at.getTime() + hours * HOUR)
  trials.heldUp('waits', at, past(0.9))
  trials.heldUp('waits', at, past(1.8))
  expect(trials.missed('waits', at, past(2.7))).toBe(false)
  expect(trials.missed('waits', at, past(2.9))).toBe(true)
  trials.heldUp('down', at, past(2))
  expect(trials.missed('down', at, past(2))).toBe(true)
})

test('a request is not cut off while its packages are tried, and is held to its limit after', async () => {
  const limits: number[] = []
  const answer = () =>
    whileNothingIsSent(async () => {
      limits.push(-1)
      throw new Error('refused')
    })
  await expect(mayWait((seconds) => limits.push(seconds), answer)).rejects.toThrow('refused')
  expect(limits).toEqual([0, -1, CHANGE_REQUEST_IDLE_SECONDS])
  expect(await whileNothingIsSent(async () => 'with no request')).toBe('with no request')
})
