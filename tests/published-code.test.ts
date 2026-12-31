/** Story 1220: what publishing a change's own code asks of the site, by what it writes. */
import { describe, expect, test } from 'bun:test'
import {
  codeRefused,
  codeWaits,
  folderShared,
  foldersRefused,
  installsRefused,
  packagesAfter,
  publishedCode,
  restartReason,
  sentCodeRefused,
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
    'an extension’s own folder',
    { 'site/extensions/shop/bun.lock': [null, '{}'], 'site/extensions/shop/src/a.ts': ['a', 'b'] },
    ['extensions/shop/bun.lock', 'extensions/shop/src/a.ts'],
    ['extensions/shop/bun.lock'],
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

  test('it is refused where packages change and can’t be installed, or the host delivers it', () => {
    const code = { restarts: ['bun.lock', 'routes/a.ts'], installs: ['bun.lock'] }
    const none = { restarts: [], installs: [] }
    expect(codeRefused(code, { runtimeInstalls: true })).toBeUndefined()
    expect(codeRefused({ ...code, installs: [] }, { runtimeInstalls: false })).toBeUndefined()
    expect(codeRefused(code, { runtimeInstalls: false })).toBe(
      'This site doesn’t install packages while it runs, so a change to bun.lock can’t be published here.',
    )
    for (const runtimeInstalls of [true, false]) {
      expect(codeRefused(none, { runtimeInstalls, codeFromHost: true })).toBeUndefined()
      expect(codeRefused(code, { runtimeInstalls, codeFromHost: true })).toBe(
        'This site’s code is installed elsewhere, so a change to bun.lock and routes/a.ts can’t be published here.',
      )
    }
  })

  test('a change sent to a site whose host delivers its code is refused for the code in it', () => {
    expect(sentCodeRefused('Spring', ['components/shared/card.tsx'])).toBeUndefined()
    expect(
      sentCodeRefused('Spring', ['site/routes/a.ts', 'site/package.json', 'schema/a.ts']),
    ).toBe(
      '"Spring": this site’s code is installed elsewhere, so the change can’t bring package.json and routes/a.ts.',
    )
  })

  test('where nothing is installed while it runs, an import is refused for what it would write', () => {
    const code = ['code/package.json', 'components/shared/card.tsx']
    const held = (path: string) => path.startsWith('components/')
    expect(installsRefused(code, 'to the site', held)).toEqual(code)
    expect(installsRefused(code, 'as a deploy', held)).toEqual(['code/package.json'])
    expect(installsRefused(code, 'into a workspace', held)).toEqual([])
  })

  const at = (place: string | null, older = false) => ({ place, older })
  test.each([
    ['alone', 'a', [], undefined],
    ['alone, in a folder with no id', undefined, [], undefined],
    ['beside one in the same folder', 'a', [at('a'), at('a')], undefined],
    ['beside one in another', 'a', [at('a'), at('b')], 'don’t share a folder'],
    ['beside one whose folder has no id', 'a', [at(null)], 'don’t share a folder'],
    ['a command, whose own folder has none', undefined, [at('a')], 'don’t share a folder'],
    ['beside one of an earlier release', 'a', [at(null, true)], 'an earlier release'],
    ['beside both', 'a', [at('b'), at(null, true)], 'an earlier release'],
  ])('a server %s', (_what, here, servers, says) => {
    const code = { restarts: ['routes/a.ts'], installs: [] }
    const refused = foldersRefused(code, here, servers)
    expect(folderShared(here, servers)).toBe(
      says === undefined ? 'shared' : says === 'don’t share a folder' ? 'apart' : 'unsaid',
    )
    if (says === undefined) expect(refused).toBeUndefined()
    else expect(refused).toContain(says)
    expect(foldersRefused({ restarts: [], installs: [] }, here, servers)).toBeUndefined()
  })

  test('a restart is asked for by what waits for it', () => {
    expect(codeWaits({ restarts: [], installs: [] })).toEqual([])
    expect(codeWaits({ restarts: ['routes/a.ts'], installs: [] })).toHaveLength(1)
    expect(restartReason(['crombolo.config.ts', 'routes/a.ts'])).toBe(
      'crombolo.config.ts and routes/a.ts published',
    )
    expect(restartReason(['a', 'b', 'c', 'd'])).toBe('4 files of the site’s own code published')
  })

  const plan = (writes: Record<string, string | null>, befores: Record<string, string | null>) => ({
    writes,
    befores,
  })
  const JSON_FILE = 'site/package.json'
  const LOCK = 'site/bun.lock'
  test.each([
    ['none', [], undefined],
    ['no package file', [plan({ 'site/routes/a.ts': 'a' }, {})], undefined],
    ['one changed', [plan({ [LOCK]: 'new' }, { [LOCK]: 'lock' })], ['json', 'new']],
    ['one taken away', [plan({ [LOCK]: null }, { [LOCK]: 'lock' })], ['json', null]],
    [
      'two after one another',
      [
        plan({ [LOCK]: 'first' }, { [LOCK]: 'lock' }),
        plan({ [LOCK]: 'second', [JSON_FILE]: 'more' }, { [LOCK]: 'first', [JSON_FILE]: 'json' }),
      ],
      ['more', 'second'],
    ],
  ])('the packages after changes: %s', (_what, plans, after) => {
    const here = () => ({ 'package.json': 'json', 'bun.lock': 'lock', 'bun.lockb': null })
    expect(packagesAfter(plans, here)).toEqual(
      after && {
        '': {
          'package.json': after[0] as string | null,
          'bun.lock': after[1] as string | null,
          'bun.lockb': null,
        },
      },
    )
  })
})
