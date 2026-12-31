/**
 * Story 938: sequences kept by name, of those that found a fault: each step, and what comes after,
 * is held to the rules.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { settleAnswers } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { publish, type Run, settled, step, visited } from './support/operation-pairs.ts'
import { closedText, stateOf } from './support/operation-rules.ts'
import { fromWords, played } from './support/operation-sequences.ts'
import { KEPT } from './support/operation-sequences-kept.ts'
import { type SequenceSite, sequenceSite, type Tree } from './support/operation-site.ts'
import { typeMadeAgain } from './support/operation-type-pairs.ts'

setDefaultTimeout(20_000)

let s: SequenceSite
const begun = async (tree: Tree): Promise<Run> => {
  s = await sequenceSite(tree)
  const start = await stateOf(s)
  return { s, faults: [], steps: [], closed: closedText(start), began: start }
}
afterEach(() => s?.close().catch(() => {}))
/** Nothing broke, but for what waits for a story. */
const nothingBroke = async (run: Run, story: string) => {
  await visited(run, await stateOf(s))
  expect(await settleAnswers()).toEqual([])
  expect([...run.steps, ...settled(`sequence ${story}`, run.faults)]).toEqual(run.steps)
}

describe(`what a seed found (${dialectUnderTest}, story 938)`, () => {
  for (const {
    name,
    trees,
    steps,
    carried,
    between,
    publishes,
    ahead = false,
    once = false,
    until = false,
    asked = false,
    files = false,
  } of KEPT)
    for (const tree of trees)
      test(`${name} (${tree})`, async () => {
        const sites = between && dialectUnderTest === 'postgres' ? { between } : {}
        const { steps: did, faults } = await played(
          { tree, steps: fromWords(steps), ahead, once, until, asked, files, ...sites },
          { alone: !carried },
        )
        expect([...did, ...settled(`sequence ${name} (${tree})`, faults)]).toEqual(did)
        if (publishes) expect(did.join('\n')).toContain('one workspace, publish: done')
      })
})

describe(`what was done one after another before (${dialectUnderTest}, story 938)`, () => {
  test('933: a type deleted, made again by its name with a page, then another workspace publishes', async () => {
    const { steps, faults } = await typeMadeAgain()
    expect([...steps, ...settled('sequence 933', faults)]).toEqual(steps)
    expect(steps.at(-1)).toBe('another publish: done')
  })

  test('934: a page binned with what is below it, one of those deleted for good, then the first undone', async () => {
    const run = await begun('pages')
    const { item, below } = s.keys
    const on = { kind: 'document', inWorkspace: false } as const
    const binned = await step(run, { ...on, operation: 'bin', key: item })
    await step(run, { ...on, operation: 'delete', key: below })
    // What was deleted is put back with it: the undo of the move is of all it took.
    const { before, after, change } = binned
    await step(run, { ...on, operation: 'undo', key: item, undoes: { before, after, change } })
    expect((await stateOf(s)).get(below)?.live).toEqual(before.get(below)?.live)
    await nothingBroke(run, '934')
  })

  test('935: a page moved out of a binned branch in a workspace, then published and undone', async () => {
    const run = await begun('pages')
    const { item, below } = s.keys
    await step(run, { operation: 'bin', key: item, kind: 'document', inWorkspace: false })
    run.workspace = await s.opened('Here')
    run.began = await stateOf(s)
    await step(run, { operation: 'move', key: below, kind: 'document', inWorkspace: true })
    await publish(run, true)
    await nothingBroke(run, '935')
  })

  test('937: a Library folder binned, then an import into it', async () => {
    const run = await begun('library')
    const on = { key: s.keys.item, kind: 'folder', inWorkspace: false } as const
    await step(run, { ...on, operation: 'bin' })
    await step(run, { ...on, operation: 'import' })
    expect(run.steps.at(-1)).toContain('refused')
    await nothingBroke(run, '937')
  })
})
