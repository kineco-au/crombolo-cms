/** Story 1220: what publishing a change's own code asks of the site, by what it writes. */
import { describe, expect, test } from 'bun:test'
import {
  codeWaits,
  installRefused,
  publishedCode,
  restartReason,
} from '../packages/server/src/published-code.ts'

const pkg = (more: Record<string, unknown> = {}) =>
  JSON.stringify({ name: 'site', dependencies: { zod: '^4.0.0' }, ...more })

type Case = [
  what: string,
  files: Record<string, [before: string | null, after: string | null]>,
  restarts: string[],
  installs: string[],
]
const CASES: Case[] = [
  ['a template', { 'components/a.tsx': ['a', 'b'] }, [], []],
  ['the config', { 'site/crombolo.config.ts': ['a', 'b'] }, ['crombolo.config.ts'], []],
  ['a route taken away', { 'site/routes/a.ts': ['a', null] }, ['routes/a.ts'], []],
  [
    'a package added',
    { 'site/package.json': [pkg(), pkg({ dependencies: { zod: '^4.0.0', ky: '^1.0.0' } })] },
    ['package.json'],
    ['package.json'],
  ],
  [
    'a first package.json',
    { 'site/package.json': [null, pkg()] },
    ['package.json'],
    ['package.json'],
  ],
  [
    'a field no install reads',
    { 'site/package.json': [pkg(), pkg({ scripts: { dev: 'crombolo start' }, private: true })] },
    ['package.json'],
    [],
  ],
  [
    'a field nobody has named',
    { 'site/package.json': [pkg(), pkg({ overrides: { zod: '4.0.1' } })] },
    ['package.json'],
    ['package.json'],
  ],
  [
    'one that is not JSON',
    { 'site/package.json': [pkg(), '{'] },
    ['package.json'],
    ['package.json'],
  ],
  ['the lockfile', { 'site/bun.lock': ['a', 'b'] }, ['bun.lock'], ['bun.lock']],
  ['the same text', { 'site/bun.lock': ['a', 'a'] }, [], []],
]

describe('what a publish of the site’s own code asks', () => {
  for (const [what, files, restarts, installs] of CASES)
    test(what, () => {
      const [befores, writes] = [0, 1].map((side) =>
        Object.fromEntries(Object.entries(files).map(([path, texts]) => [path, texts[side]])),
      ) as [Record<string, string | null>, Record<string, string | null>]
      expect(publishedCode(writes, befores)).toEqual({ restarts, installs })
    })

  test('it is refused only where packages change and can’t be installed', () => {
    const code = { restarts: ['bun.lock', 'package.json'], installs: ['bun.lock', 'package.json'] }
    expect(installRefused(code, true)).toBeUndefined()
    expect(installRefused({ ...code, installs: [] }, false)).toBeUndefined()
    expect(installRefused(code, false)).toBe(
      'This site doesn’t install packages while it runs, so a change to bun.lock and package.json can’t be published here.',
    )
  })

  test('a restart is asked for by what waits for it', () => {
    expect(codeWaits({ restarts: [], installs: [] })).toEqual([])
    expect(codeWaits({ restarts: ['routes/a.ts'], installs: [] })).toHaveLength(1)
    expect(restartReason(['crombolo.config.ts', 'routes/a.ts'])).toBe(
      'crombolo.config.ts and routes/a.ts published',
    )
    expect(restartReason(['a', 'b', 'c', 'd'])).toBe('4 files of the site’s own code published')
  })
})
