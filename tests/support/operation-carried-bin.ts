/**
 * Story 1045: each operation of a workspace on what another workspace has since put in the bin,
 * itself or with what it is in, the two published and taken one after the other on a second site;
 * and on what that site alone has in its bin, which the change takes out (story 430). Story 1279:
 * and what is restored in Main, taken by a site that had deleted it for good.
 */
import { describe, expect, test } from 'bun:test'
import { settleAnswers } from './answers.ts'
import { dialectUnderTest } from './db.ts'
import { carried } from './operation-carried.ts'
import {
  goLive,
  kindOf,
  plain,
  type Run,
  SUBJECTS,
  type Subject,
  settled,
  step,
} from './operation-pairs.ts'
import { breaks, closedText, type Fault, type State, stateOf } from './operation-rules.ts'
import {
  CHANGES,
  closeChanges,
  type SequenceSite,
  sequenceSite,
  type Tree,
} from './operation-site.ts'
import { OPERATIONS, type Place } from './operations.ts'
import { expectUndamaged } from './undamaged.ts'

const HERE: Place = 'a workspace'
const BINNED = ['it', 'what it is in', 'it there alone'] as const
type Binned = (typeof BINNED)[number]

const runOf = (s: SequenceSite, began: State, workspace: string): Run => ({
  s,
  workspace,
  faults: [],
  steps: [],
  closed: closedText(began),
  began,
})

/** What the first site makes of it is the pairs' to judge. */
const onTaking = ({ rule }: Fault) => ['carried', 'damage', 'server error'].includes(rule)

async function tried(tree: Tree, subject: Subject, operation: string, binned: Binned) {
  const [s, second] = [await sequenceSite(tree), await sequenceSite(tree)]
  const kind = kindOf(tree, subject)
  const [key, home] = subject === 'leaf' ? [s.keys.deep, s.keys.below] : [s.keys.item, s.keys.above]
  const faults: Fault[] = []
  const steps: string[] = []
  try {
    if (operation === 'publish')
      for (const each of [s, second])
        await each.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null })
    const began = await stateOf(s)
    const here = runOf(s, began, await s.opened('Here'))
    const bins = runOf(s, began, await s.opened('Bins'))
    if (operation === 'undo')
      await step(here, { operation: 'change', key, kind, inWorkspace: true })
    await step(here, { operation, key, kind, inWorkspace: true })
    const top = binned === 'what it is in' ? home : key
    const its = began.get(top)?.kind ?? kind
    if (binned === 'it there alone') {
      await second.ok(
        'PUT',
        `/${kind === 'folder' ? 'element/folder' : kind}/${key}/move-to-recycle-bin`,
      )
      steps.push('bin it on the other site')
      const published = await goLive(here, false)
      steps.push(...here.steps)
      faults.push(...here.faults)
      if (published) faults.push(...(await carried(s, second, published, steps, true)))
      return { steps, faults: plain({ faults: faults.filter((f) => f.rule === 'carried') }, s) }
    }
    // The Library's folders are Main's, so one is binned there.
    const inMain = its === 'folder'
    await step(bins, {
      operation: 'bin',
      key: top,
      kind: its,
      inWorkspace: !inMain,
    })
    const went = inMain ? undefined : await goLive(bins, true)
    // No change carries what was done to a folder of the Library (986), so it is done there too.
    if (inMain) await second.ok('PUT', `/element/folder/${top}/move-to-recycle-bin`)
    steps.push(...here.steps, ...bins.steps)
    faults.push(...here.faults, ...bins.faults)
    if (went) faults.push(...(await carried(s, second, went, steps)))
    // What Main did meanwhile is judged by the pairs: here, only what the second site makes of it.
    const [done, said] = [here.steps.length, here.faults.length]
    const published = await goLive(here, false)
    steps.push(...here.steps.slice(done))
    faults.push(...here.faults.slice(said))
    if (published) faults.push(...(await carried(s, second, published, steps)))
  } finally {
    for (const each of [s, second])
      await expectUndamaged(each.h).catch((error: Error) => {
        faults.push(...breaks('damage', [error.message]))
      })
    faults.push(...breaks('server error', await settleAnswers()))
    for (const each of [s, second]) await each.close().catch(() => {})
  }
  return { steps, faults: plain({ faults: faults.filter(onTaking) }, s) }
}

/** One restored, and taken by a second site that has it in its bin, or had deleted it for good. */
async function restored(tree: Tree, subject: Subject, forGood: boolean) {
  const [s, second] = [await sequenceSite(tree), await sequenceSite(tree)]
  const kind = kindOf(tree, subject)
  const key = subject === 'leaf' ? s.keys.deep : s.keys.item
  const at = kind === 'folder' ? 'element/folder' : kind
  const run = runOf(s, await stateOf(s), '')
  try {
    for (const each of [s, second]) {
      await each.ok('PUT', `/${at}/${key}/move-to-recycle-bin`)
      await closeChanges(each)
    }
    s.binnedFrom.set(key, run.began.get(key)?.parent ?? null)
    if (forGood) await second.ok('DELETE', `/recycle-bin/${kind === 'folder' ? 'element' : kind}`)
    const before = await stateOf(s)
    await step(run, { operation: 'restore', key, kind, inWorkspace: false })
    await closeChanges(s)
    const { items } = await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)
    const taken = { change: items[0]?.id, before, after: await stateOf(s) }
    run.faults.push(...(await carried(s, second, taken, run.steps)))
  } finally {
    for (const each of [s, second])
      await expectUndamaged(each.h).catch((error: Error) => {
        run.faults.push(...breaks('damage', [error.message]))
      })
    run.faults.push(...breaks('server error', await settleAnswers()))
    for (const each of [s, second]) await each.close().catch(() => {})
  }
  return { steps: run.steps, faults: plain({ faults: run.faults.filter(onTaking) }, s) }
}

const SAY = Bun.env.CROMBOLO_PAIRS === 'say'

/** A kind's operations, a test each. */
export function tryOnBinned(tree: Tree): void {
  describe(`${tree} another workspace binned, on the other site (${dialectUnderTest}, story 1045)`, () => {
    for (const subject of SUBJECTS[tree])
      for (const operation of Object.keys(OPERATIONS)) {
        const not = OPERATIONS[operation]?.not?.(kindOf(tree, subject), HERE, true)
        // What an import brings is staged in a workspace of its own.
        if (
          not ||
          operation === 'import' ||
          (tree !== 'pages' && subject === 'leaf' && operation === 'make')
        )
          continue
        for (const binned of BINNED) {
          // One made in what is in the bin there is refused, named.
          if (binned === 'it there alone' && operation === 'make') continue
          const name = `${subject === 'leaf' ? 'leaf: ' : ''}${operation}, ${binned} binned`
          test(name, async () => {
            const { faults, steps } = await tried(tree, subject, operation, binned)
            const id = `${tree} on the other site: ${name}`
            if (SAY) console.log(`PAIR ${JSON.stringify({ id, steps, faults })}`)
            const left = settled(id, faults)
            expect(left.length === 0 ? '' : [...steps, ...left].join('\n')).toBe('')
          })
        }
      }
  })
}

/** What is restored, for one that holds others and for one that doesn't. */
export function tryRestored(tree: Tree): void {
  describe(`${tree} restored, on a site that had deleted it (${dialectUnderTest}, story 1279)`, () => {
    for (const subject of SUBJECTS[tree])
      for (const forGood of [false, true]) {
        const name = `${subject === 'leaf' ? 'leaf: ' : ''}restore, ${forGood ? 'deleted for good' : 'in its bin'}`
        test(name, async () => {
          const { faults, steps } = await restored(tree, subject, forGood)
          const id = `${tree} on the other site: ${name}`
          if (SAY) console.log(`PAIR ${JSON.stringify({ id, steps, faults })}`)
          const left = settled(id, faults)
          expect(left.length === 0 ? '' : [...steps, ...left].join('\n')).toBe('')
        })
      }
  })
}
