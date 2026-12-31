/** Which files an undo of an import puts back, keeps and asks about, by cases and with no site (story 1139). */
import { describe, expect, test } from 'bun:test'
import { versionAlone, withWhatTheyName } from '../packages/server/src/revert-files.ts'
import {
  type FileBack,
  type FilesAnswer,
  filesDecided,
  filesTold,
} from '../packages/server/src/written-files.ts'

const file = (
  path: string,
  before: string | null,
  left: string | null | undefined,
  now: string | null,
) => ({ path, before, left, now }) satisfies FileBack

describe('which files an undo puts back', () => {
  const t = 'components/a.tsx'
  const cases: Array<[string, FileBack[], FilesAnswer, 'put' | 'kept' | 'asks' | 'neither']> = [
    ['as the import left it', [file(t, 'old', 'new', 'new')], {}, 'put'],
    ['as it was before already', [file(t, 'old', 'new', 'old')], {}, 'neither'],
    ['changed since', [file(t, 'old', 'new', 'mine')], {}, 'asks'],
    ['made by it and changed since', [file(t, null, 'new', 'mine')], {}, 'asks'],
    ['deleted since', [file(t, 'old', 'new', null)], {}, 'asks'],
    ['taken away by it and made since', [file(t, 'old', null, 'mine')], {}, 'asks'],
    [
      'changed since, and told to stay',
      [file(t, 'old', 'new', 'mine')],
      { resolutions: { [t]: 'skip' } },
      'kept',
    ],
    [
      'changed since, and told to go',
      [file(t, 'old', 'new', 'mine')],
      { resolutions: { [t]: 'discard' } },
      'put',
    ],
    [
      'changed since, and all told to stay',
      [file(t, 'old', 'new', 'mine')],
      { resolveAll: 'skip' },
      'kept',
    ],
    [
      'as left, and all that is asked told to stay',
      [file(t, 'old', 'new', 'new')],
      { resolveAll: 'skip' },
      'put',
    ],
    [
      'as left, and told by name to stay',
      [file(t, 'old', 'new', 'new')],
      { resolutions: { [t]: 'skip' } },
      'kept',
    ],
    [
      'changed since, with nobody to ask',
      [file(t, 'old', 'new', 'mine')],
      { changedFiles: 'skip' },
      'kept',
    ],
    [
      'changed since, and forced',
      [file(t, 'old', 'new', 'mine')],
      { changedFiles: 'discard' },
      'put',
    ],
    ['of a run that doesn’t say', [file(t, 'old', undefined, 'mine')], {}, 'asks'],
    [
      'of a run that doesn’t say, with nobody to ask',
      [file(t, 'old', undefined, 'mine')],
      { changedFiles: 'skip' },
      'put',
    ],
    [
      'a lockfile changed since, beside a package.json that wasn’t',
      [file('package.json', 'old', 'new', 'new'), file('bun.lock', 'old', 'new', 'mine')],
      {},
      'asks',
    ],
    [
      'the two, answered under package.json',
      [file('package.json', 'old', 'new', 'new'), file('bun.lock', 'old', 'new', 'mine')],
      { resolutions: { 'package.json': 'skip' } },
      'kept',
    ],
  ]
  for (const [name, files, answer, where] of cases)
    test(name, () => {
      const { put, kept, asks } = filesDecided(files, answer)
      const paths = files.map(({ path }) => path)
      const of = (found: ReadonlyArray<string | FileBack>) =>
        found.map((one) => (typeof one === 'string' ? one : one.path))
      expect({ put: of(put), kept: of(kept), asks: of(asks) }).toEqual({
        put: where === 'put' ? paths : [],
        kept: where === 'kept' ? paths : [],
        asks: where === 'asks' ? paths : [],
      })
    })

  test('one that is otherwise than when the undo asked stays', () => {
    const files = [file('a', 'old', 'new', 'new'), file('b', 'old', 'new', 'since')]
    const told = filesTold(files, { put: { a: 'new', b: 'new' }, kept: ['c'] })
    expect([told.put.map(({ path }) => path), told.kept]).toEqual([['a'], ['b', 'c']])
  })

  test('a type that stays keeps the files it imports', () => {
    const imports = new Map([
      [
        'components/content-types/a.type.ts',
        ['../data-types/b.type.ts', '@crombolo/crombolo/schema'],
      ],
      ['components/data-types/b.type.ts', ['../content-types/c.type.ts']],
      ['components/content-types/c.type.ts', []],
      ['components/content-types/d.type.ts', []],
    ])
    expect(withWhatTheyName(['components/content-types/a.type.ts'], imports)).toEqual([
      'components/content-types/a.type.ts',
      'components/content-types/c.type.ts',
      'components/data-types/b.type.ts',
    ])
  })

  test('the settings’ version alone is told from the rest of them', () => {
    const at = (version: string, more = '') => `schema({ version: '${version}'${more} })`
    expect(versionAlone(at('1.0.0'), at('1.0.1'))).toBe(true)
    expect(versionAlone(at('1.0.0'), at('1.0.0'))).toBe(false)
    expect(versionAlone(at('1.0.0'), at('1.0.1', ', urls: {}'))).toBe(false)
  })
})
