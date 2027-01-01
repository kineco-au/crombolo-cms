/** Story 938: a seed's steps, their words, how a failing sequence is cut down, and the script that runs them. */
import { describe, expect, test } from 'bun:test'
import { asked, processes } from '../scripts/operation-sequences.ts'
import {
  causeOf,
  fromWords,
  inWords,
  SEQUENCE_PLACES,
  sequenceOf,
  shortened,
} from './support/operation-sequences.ts'
import { KEPT } from './support/operation-sequences-kept.ts'
import { TREES } from './support/operation-site.ts'

const SEEDS = Array.from({ length: 500 }, (_, n) => n)

describe('a sequence from a seed (story 938)', () => {
  test('the same seed does the same steps, and the next one others', () => {
    for (const seed of SEEDS) expect(sequenceOf(seed)).toEqual(sequenceOf(seed))
    const all = new Set(SEEDS.map((seed) => JSON.stringify(sequenceOf(seed))))
    expect(all.size).toBeGreaterThan(SEEDS.length * 0.95)
  })

  test('each has five to ten steps, and between them they reach every tree and place', () => {
    const all = SEEDS.map(sequenceOf)
    const lengths = all.map(({ steps }) => steps.length)
    expect([Math.min(...lengths), Math.max(...lengths)]).toEqual([5, 10])
    expect(new Set(all.map(({ tree }) => tree))).toEqual(new Set([...TREES, 'mixed']))
    const places = all.flatMap(({ steps }) => steps.map(({ place }) => place))
    expect(new Set(places)).toEqual(new Set(SEQUENCE_PLACES))
  })

  test('steps read back from their words are the same steps', () => {
    for (const { steps } of SEEDS.map(sequenceOf))
      expect(inWords(fromWords(inWords(steps)))).toEqual(inWords(steps))
    for (const { steps } of KEPT) expect(inWords(fromWords(steps))).toEqual([...steps])
  })

  test('words that are no step are refused', () => {
    expect(() => fromWords(['nowhere: bin Item'])).toThrow('is no step')
    expect(() => fromWords(['published: juggle Item'])).toThrow('no such operation')
  })
})

describe('a failing sequence cut down (story 938)', () => {
  const sequence = {
    tree: 'pages' as const,
    steps: fromWords([
      'published: publish Item',
      'one workspace: make Item',
      'published: bin Before',
      'another: bin Above',
      'one workspace: move what step 2 made',
      'one workspace: go live',
      'published: undo step 3',
    ]),
  }

  test('to the steps it needs, wherever they are, still naming each other', async () => {
    const needed = ['make', 'move', 'go live']
    const less = await shortened(sequence, async ({ steps }) =>
      needed.every((each) => steps.some(({ operation }) => operation === each)),
    )
    expect(inWords(less.steps)).toEqual([
      'one workspace: make Item',
      'one workspace: move what step 1 made',
      'one workspace: go live',
    ])
  })

  test('to nothing less where every step is needed', async () => {
    const all = sequence.steps.length
    const less = await shortened(sequence, async ({ steps }) => steps.length === all)
    expect(less).toEqual(sequence)
  })

  test('one cause is told once, whatever it happened to', () => {
    const cause = causeOf('published: “A 1”: parent is "<Above>", not null')
    expect(causeOf('published: “B 27”: parent is "<Item>", not null')).toBe(cause)
    expect(causeOf('published: “A 1”: binned is false, not true')).not.toBe(cause)
  })
})

describe('bun run test:sequences (story 938)', () => {
  test('ten minutes, unless it is asked for less or for one seed', () => {
    expect(asked([])).toEqual({ minutes: 10 })
    expect(asked(['--minutes', '0.5'])).toEqual({ minutes: 0.5 })
    expect(asked(['--seed', '0'])).toEqual({ minutes: 10, seed: 0 })
    for (const wrong of [['--seed'], ['--seed', 'x'], ['--minutes', '0'], ['--seeds', '1']])
      expect(() => asked(wrong)).toThrow('usage')
  })

  test('no two processes try the same seed', () => {
    const tried = processes({ minutes: 2 }, 100, 3).flatMap((env) => {
      expect(env.CROMBOLO_SEQUENCES_SECONDS).toBe('120')
      const [from, step] = [env.CROMBOLO_SEQUENCES_SEED, env.CROMBOLO_SEQUENCES_STEP].map(Number)
      return [0, 1, 2].map((n) => (from ?? 0) + n * (step ?? 0))
    })
    expect(tried.sort()).toEqual([100, 101, 102, 103, 104, 105, 106, 107, 108])
  })

  test('one seed is run once, in one process', () => {
    expect(processes({ minutes: 10, seed: 7 }, 100, 3)).toEqual([
      { CROMBOLO_SEQUENCES_SEED: '7', CROMBOLO_SEQUENCES_COUNT: '1', CROMBOLO_SEQUENCES: 'say' },
    ])
  })
})
