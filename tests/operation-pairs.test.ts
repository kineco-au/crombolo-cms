/**
 * Story 938: the list of operations is whole: every write the contract has on pages, media and the
 * Library is one of them, or is here with why not; and so is every pair that isn't tried.
 */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { idOf, ON, PLACES, pairs, SEQUENCES, whyNot } from './support/operation-pairs.ts'
import { EXCEPTED, WAITING } from './support/operation-pairs-waiting.ts'
import { fromWords, newIn } from './support/operation-sequences.ts'
import { TREES } from './support/operation-site.ts'
import { typeIdOf, typePairs, whyNotTyped } from './support/operation-type-pairs.ts'
import { OPERATIONS } from './support/operations.ts'

/** Writes of these kinds that aren't tried in pairs, with why. */
const NOT_TRIED: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(Post|Put)(Document|Media|Element)(ById)?Validate/, 'it checks, and writes nothing'],
  [/PublicAccess/, 'it says who may see a page, so what it opens is meant: 460 tries it'],
  [/Domains|Notifications|Permissions/, 'it is not what a page has: 892 tries it'],
  [/PublishWithDescendants/, 'a job does it: 926 tries it'],
  [/Folder$|FolderById$/, 'a folder is made as an item is, and is one of the Library’s kinds'],
  [/CreateAndPublish$/, 'it is a make and a publish at once: that pair is tried'],
  [/Rollback/, 'it writes an earlier text, as a change does'],
  [/Blueprint/, 'a blueprint is never live and in no tree of pages'],
]

const writes = listOperations(loadSpec())
  .filter((o) => ['post', 'put', 'patch', 'delete'].includes(o.method.toLowerCase()))
  .filter((o) =>
    /^\/umbraco\/management\/api\/v1\/(recycle-bin\/)?(document|media|element)(\/|$)/.test(o.path),
  )
  .map((o) => o.operationId)

describe('what is tried one after another (story 938)', () => {
  test('every write of a page, media item or Library item is an operation, or is here with why not', () => {
    const named = new Set(Object.values(OPERATIONS).flatMap((o) => o.operations))
    expect(
      writes.filter((id) => !named.has(id) && !NOT_TRIED.some(([which]) => which.test(id))),
    ).toEqual([])
    expect([...named].filter((id) => !writes.includes(id))).toEqual([])
  })

  test('every operation is paired with every other, in each place, or it is said why not', () => {
    const names = Object.keys(OPERATIONS).sort()
    for (const tree of TREES)
      for (const where of PLACES) {
        const all = pairs(tree, where)
        expect([...new Set(all.map((p) => p.first))].sort()).toEqual(names)
        expect([...new Set(all.map((p) => p.then))].sort()).toEqual(names)
        const subjects = new Set(all.map((p) => p.subject)).size
        expect(all).toHaveLength(names.length ** 2 * ON.length * subjects)
      }
  })

  test('each kind and place has a test file', () => {
    const files = readdirSync(import.meta.dir)
      .filter((f) => f.startsWith('operation-pairs-'))
      .map((f) => readFileSync(join(import.meta.dir, f), 'utf8'))
      .join('')
    for (const tree of TREES)
      for (const where of PLACES) expect(files).toContain(`tryPairs('${tree}', '${where}')`)
    for (const where of PLACES) expect(files).toContain(`tryTypePairs('${where}')`)
  })

  test('each pair that waits is one that is tried, once for a story', () => {
    const tried = new Set([
      ...SEQUENCES,
      ...TREES.flatMap((tree) =>
        PLACES.flatMap((where) =>
          pairs(tree, where)
            .filter((p) => !whyNot(p))
            .map(idOf),
        ),
      ),
      ...PLACES.flatMap((where) =>
        typePairs(where)
          .filter((p) => !whyNotTyped(p))
          .map(typeIdOf),
      ),
    ])
    for (const { story, pairs } of WAITING) {
      expect([story, pairs.filter((id) => !tried.has(id))]).toEqual([story, []])
      expect(new Set(pairs).size).toBe(pairs.length)
    }
    for (const { story, why } of EXCEPTED) expect(story > 0 && why.length > 0).toBe(true)
  })

  const steps = ['published: bin Above', 'published: the days pass', 'published: undo step 1']
  const gone = { rule: 'carried' as const, says: 'Before is not there' }
  const other = {
    rule: 'carried' as const,
    says: 'in Above the order is After, Before, not Before, After',
    at: 'undo',
  }
  for (const [says, sequence, faults, found] of [
    ['it', {}, [{ ...gone, at: 'undo' }], 0],
    ['it, at the publish of an undo left', {}, [{ ...gone, at: 'publish the undo of' }], 0],
    ['it, with another beside it', {}, [{ ...gone, at: 'undo' }, other], 1],
    ['at another step', {}, [{ ...gone, at: 'move' }], 1],
    ['once all is done', {}, [gone], 1],
    ['of pages', { tree: 'pages' }, [{ ...gone, at: 'undo' }], 1],
    [
      'before its days',
      { steps: fromWords(['published: bin Above', 'published: undo step 1']) },
      [{ ...gone, at: 'undo' }],
      1,
    ],
    ['on the first site', {}, [{ ...gone, rule: 'undone' as const, at: 'undo' }], 1],
  ] as const)
    test(`a Library folder gone for good on the other site waits for 1078 once its deletion is undone, and nothing else: ${says}`, () => {
      const its = { tree: 'library' as const, steps: fromWords(steps), ...sequence }
      expect(newIn(its, faults)).toHaveLength(found)
    })
})
