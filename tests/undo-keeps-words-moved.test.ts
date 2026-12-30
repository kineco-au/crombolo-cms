/** Story 1134: words kept as an import is undone stay in the dictionary where their nesting was changed. */
import { describe, expect, test } from 'bun:test'
import { dictionaryUndo } from '../packages/server/src/dictionary-undo.ts'
import { readUdt, type UdtItem, writeUdtAll } from '../packages/server/src/udt.ts'

interface Words {
  [name: string]: Words
}
type Renamed = Readonly<Record<string, string>>

const keyOf = (id: string) =>
  `00000000-0000-4000-8000-${id.charCodeAt(0).toString(16).padStart(12, '0')}`
const items = (words: Words, names: Renamed): UdtItem[] =>
  Object.entries(words).map(([id, below]) => ({
    key: keyOf(id),
    name: names[id] ?? id,
    translations: [{ isoCode: 'en-US', translation: `The words of ${id}` }],
    children: items(below, names),
  }))
const written = (words: Words, names: Renamed = {}) => writeUdtAll(items(words, names))

const nestedAs = (found: readonly UdtItem[]): Words =>
  Object.fromEntries(found.map(({ name, children }) => [name, nestedAs(children)]))
const undone = (now: string, left: string, back: string) => {
  const { changed, keeping } = dictionaryUndo(now, left, back)
  return { changed, keeping: nestedAs(readUdt(keeping) ?? []) }
}

describe('an undo keeping words whose nesting was changed since (story 1134)', () => {
  test('one put in what the undo puts back in it: it stays there, and all below both', () => {
    const back = written({ A: { B: { D: {} }, C: {} }, Z: {} })
    const left = written({ A: { C: {} }, B: { D: {} }, Z: {} })
    const now = written({ B: { D: {}, A: { C: {} } }, Z: {} })
    expect(undone(now, left, back)).toEqual({
      changed: ['A'],
      keeping: { B: { D: {}, A: { C: {} } }, Z: {} },
    })
  })

  test('through one the import removed, which goes back where it was', () => {
    const back = written({ A: { R: { B: {} } } })
    const left = written({ A: {}, B: {} })
    const now = written({ B: { A: {} } })
    expect(undone(now, left, back)).toEqual({ changed: ['A'], keeping: { B: { A: { R: {} } } } })
  })

  test('two loops at once, and one that is in neither', () => {
    const back = written({ A: { B: {} }, C: { D: { E: {} } } })
    const left = written({ A: {}, B: {}, C: {}, D: { E: {} } })
    const now = written({ B: { A: {} }, D: { E: { C: {} } } })
    expect(undone(now, left, back)).toEqual({
      changed: ['A', 'C'],
      keeping: { B: { A: {} }, D: { E: { C: {} } } },
    })
  })

  test('what the import brought is not kept for it', () => {
    const back = written({ A: { B: {} } })
    const left = written({ A: {}, N: { B: {} } })
    const now = written({ N: { B: { A: {} } } })
    expect(undone(now, left, back)).toEqual({ changed: ['A'], keeping: { B: { A: {} } } })
  })

  test('one that has the name of what it is in', () => {
    const back = written({ P: { K: {} } })
    const left = written({ P: { K: {} } }, { P: 'Q' })
    const now = written({ P: { K: {} } }, { P: 'Q', K: 'P' })
    expect(undone(now, left, back)).toEqual({ changed: ['P'], keeping: { P: {} } })
  })

  test('with no loop, each goes back where it was', () => {
    const back = written({ A: { B: {} }, C: {} })
    const left = written({ A: {}, B: {}, C: {} })
    const now = written({ A: {}, B: {}, C: {} }, { C: 'Changed' })
    expect(undone(now, left, back)).toEqual({
      changed: ['Changed'],
      keeping: { A: { B: {} }, Changed: {} },
    })
  })
})
