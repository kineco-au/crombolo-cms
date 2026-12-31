/** Which of a type's fields a sync saves, a prepared one and any other (story 1127). */
import { describe, expect, test } from 'bun:test'
import { fieldsSaved } from '../packages/schema/src/fields-saved.ts'

/** A field as `alias:key`, or `alias` alone with a key of its own that nothing else has. */
const fields = (said: string) =>
  said
    .split(' ')
    .filter(Boolean)
    .map((one) => {
      const [alias, key = `new-${one}`] = one.split(':') as [string, string?]
      return { alias, key }
    })
const said = (all: ReadonlyArray<{ alias: string; key: string }>) =>
  all.map(({ alias, key }) => `${alias}:${key}`).join(' ')

describe('which fields are saved', () => {
  for (const [what, before, files, ready, over] of [
    ['a rename', 'a:1', 'b:1', { saved: 'a:1', renamed: ['a b'] }, { renamed: ['a b'] }],
    [
      'a rename, its name used again',
      'a:1',
      'b:1 a:2',
      { saved: 'a:1', waiting: ['a'], renamed: ['a b'] },
      { renamed: ['a b'], created: 1 },
    ],
    [
      'a chain of three',
      'a:1 b:2 c:3',
      'b:1 c:2 d:3',
      { saved: 'a:1 b:2 c:3', renamed: ['a b', 'b c', 'c d'] },
      { renamed: ['a b', 'b c', 'c d'] },
    ],
    [
      'two that swap',
      'a:1 b:2',
      'b:1 a:2',
      { saved: 'a:1 b:2', renamed: ['a b', 'b a'] },
      { renamed: ['a b', 'b a'] },
    ],
    [
      'a removed field whose name another takes',
      'a:1 b:2',
      'b:1',
      { saved: 'a:1 b:2', renamed: ['a b'], retired: ['b'] },
      { renamed: ['a b'], retired: ['b'] },
    ],
    [
      'one of the same name with another key, the same field',
      'a:1',
      'a:9',
      { saved: 'a:9' },
      { saved: 'a:9' },
    ],
    ['a removed field', 'a:1', '', { saved: 'a:1', retired: ['a'] }, { retired: ['a'] }],
    ['a new field', 'a:1', 'a:1 b:2', { saved: 'a:1 b:2', created: 1 }, { created: 1 }],
  ] as const)
    test(what, () => {
      const nothing = { waiting: [], renamed: [], retired: [], created: 0 }
      const of = (prepared: boolean) => {
        const { saved, waiting, renamed, retired, created } = fieldsSaved(
          fields(files),
          fields(before),
          prepared,
        )
        return {
          saved: said(saved),
          waiting: waiting.map((one) => one.alias),
          renamed: renamed.map((pair) => pair.join(' ')),
          retired,
          created,
        }
      }
      expect(of(true)).toEqual({ ...nothing, ...ready } as never)
      expect(of(false)).toEqual({ ...nothing, saved: files, ...over } as never)
    })
})
