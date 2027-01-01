/**
 * Story 938: sequences from one seed after another until the time is up, by
 * `scripts/operation-sequences.ts`. What fails is cut down and printed, each cause once.
 */
import { expect, test } from 'bun:test'
import { dialectUnderTest } from '../support/db.ts'
import {
  aheadOf,
  askedOf,
  betweenOf,
  causeOf,
  daysOf,
  filesIn,
  inWords,
  newIn,
  onceOf,
  played,
  type Sequence,
  sequenceOf,
  shortened,
  untilOf,
  waitsFor,
  withDays,
} from '../support/operation-sequences.ts'
import { leavesUndoIn, withUndoLeft } from '../support/operation-undo.ts'
import { foundAt, SEEDS_ONLY } from '../support/seeds-found.ts'

const number = (name: string, or: number) => Number(Bun.env[`CROMBOLO_SEQUENCES_${name}`] ?? or)
const FIRST = number('SEED', 1)
const STEP = number('STEP', 1)
const COUNT = number('COUNT', Number.POSITIVE_INFINITY)
const UNTIL = Date.now() + number('SECONDS', 600) * 1000
/** Without the second site (story 1049), to see what it adds. */
const ALONE = Bun.env.CROMBOLO_SEQUENCES_ALONE === 'true'
/** One tree alone, as `mixed`. */
const TREE = Bun.env.CROMBOLO_SEQUENCES_TREE
const SAY = Bun.env.CROMBOLO_SEQUENCES === 'say'
/** So many causes are enough to look at from one run. */
const MOST = 20

/** As `operation-sequences-kept.ts` has it, to be kept there under a name. */
const told = ({ tree, steps, between, ahead, once, until, asked, files }: Sequence) =>
  `  trees: ['${tree}'],\n${between ? `  between: ['${between.join("', '")}'],\n` : ''}${ahead ? '  ahead: true,\n' : ''}${once ? '  once: true,\n' : ''}${until ? '  until: true,\n' : ''}${asked ? '  asked: true,\n' : ''}${files ? '  files: true,\n' : ''}  steps: [\n${inWords(
    steps,
  )
    .map((step) => `    '${step}',`)
    .join('\n')}\n  ],`

test(`sequences of operations (${dialectUnderTest}, story 938)`, async () => {
  const causes = new Map<string, string>()
  const waited = new Map<number | string, number>()
  let tried = 0
  for (let n = 0; n < COUNT && Date.now() < UNTIL && causes.size < MOST; n++) {
    const seed = FIRST + n * STEP
    const between = betweenOf(seed, dialectUnderTest)
    const drawn = sequenceOf(seed)
    const chosen = leavesUndoIn(seed) ? withUndoLeft(drawn, 1 + (seed % 2)) : drawn
    const sequence = {
      ...(daysOf(seed) ? withDays(chosen) : chosen),
      ahead: aheadOf(seed),
      once: onceOf(seed),
      until: untilOf(seed),
      asked: askedOf(seed),
      files: filesIn(seed),
      ...(between ? { between } : {}),
    }
    if (TREE && sequence.tree !== TREE) continue
    const { faults, steps } = await played(sequence, { alone: ALONE }).catch((error: unknown) => {
      foundAt('sequences', seed)
      throw SEEDS_ONLY ? new Error(`seed ${seed} could not be played`) : error
    })
    tried++
    if (SAY) console.log(`SEQUENCE ${JSON.stringify({ seed, tree: sequence.tree, steps, faults })}`)
    for (const story of new Set(waitsFor(sequence, faults).map((w) => w.story)))
      if (story !== null) waited.set(story, (waited.get(story) ?? 0) + 1)
    const [first] = newIn(sequence, faults)
    if (!first || causes.has(causeOf(first))) continue
    const cause = causeOf(first)
    foundAt('sequences', seed)
    if (SEEDS_ONLY) {
      causes.set(cause, `seed ${seed}`)
      console.log(`FOUND seed ${seed}`)
      continue
    }
    const same = async (less: Sequence) =>
      newIn(less, (await played(less, { alone: ALONE })).faults).some(
        (fault) => causeOf(fault) === cause,
      )
    const fewest = await shortened(sequence, same)
    const last = await played(fewest, { alone: ALONE })
    const says = [
      `seed ${seed}, ${fewest.steps.length} of ${sequence.steps.length} steps:`,
      ...last.steps.map((step) => `  ${step}`),
      ...newIn(fewest, last.faults).map((fault) => `  ✗ ${fault}`),
      told(fewest),
    ].join('\n')
    causes.set(cause, says)
    console.log(`FOUND ${says}\n`)
  }
  const waits = [...waited].map(([story, times]) => `${story}: ${times}`).join(', ')
  console.log(
    `${tried} sequences from seed ${FIRST}${STEP === 1 ? '' : `, every ${STEP}`}; ended at a fault a story has: ${waits || 'none'}`,
  )
  expect([...causes.values()].join('\n\n')).toBe('')
}, 5_400_000)
