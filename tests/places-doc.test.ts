/** Story 1087: `docs/places.md` has a row for all that changes an item’s place, and each names what holds it. */
import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KEPT } from './support/operation-sequences-kept.ts'
import { OPERATIONS } from './support/operations.ts'
import { type Known, OTHER_STEPS, placesProblems } from './support/places-doc.ts'

const DOC = join(import.meta.dir, '..', 'docs', 'places.md')

test('each operation has a row, each row an answer, and each test it names is there', () => {
  const doc = existsSync(DOC) ? readFileSync(DOC, 'utf8') : ''
  const known: Known = {
    operations: Object.keys(OPERATIONS),
    kept: new Map(KEPT.map(({ name, steps }) => [name, steps])),
    test(file) {
      const path = join(import.meta.dir, file)
      return existsSync(path) ? readFileSync(path, 'utf8') : undefined
    },
  }
  expect(placesProblems(doc, known)).toEqual([])
})

const known: Known = {
  operations: ['bin'],
  kept: new Map([
    ['binned twice', ['one workspace: bin A', 'Main: undo step 1']],
    ['binned in Main', ['Main: bin A', 'one workspace: move A']],
  ]),
  test: (file) => (file === 'a.test.ts' ? "test('it goes', …)" : undefined),
}
const done = (rows: ReadonlyArray<readonly [string, string]>) => [
  '| Done | Parent | Held by |',
  '| --- | --- | --- |',
  ...rows.map((r) => `| ${r.join(' | ')} |`),
]
const OTHERS = OTHER_STEPS.map((name) => [name, 'as it was | `a.test.ts` “it goes”'] as const)
const BIN = ['`bin`', 'none | kept “binned twice”'] as const
const meets = (...cells: string[]) => [
  '',
  '| Row | What comes of it | Held by |',
  '| --- | --- | --- |',
  `| ${cells.join(' | ')} |`,
]
const GOOD = ['W1', 'Both stand: …', '`a.test.ts` “it goes”']
const said = (...lines: string[]) => placesProblems(lines.join('\n'), known)

test.each([
  ['nothing', [...done([BIN, ...OTHERS]), ...meets(...GOOD)], []],
  ['an operation with no row', [...done(OTHERS), ...meets(...GOOD)], ['`bin`: no row']],
  [
    'a row for what is no operation',
    [...done([BIN, ['`fold`', 'none | `a.test.ts`'], ...OTHERS]), ...meets(...GOOD)],
    ['`fold`: no such operation'],
  ],
  [
    'another answer, and a cell left empty',
    [
      ...done([['`bin`', ' | kept “binned twice”'], ...OTHERS]),
      ...meets('W1', 'Maybe', GOOD[2] as string),
    ],
    [
      '`bin`: nothing under “Parent”',
      'W1: ends in none of One stands, Both stand, Asked, To be decided',
    ],
  ],
  [
    'tests and sequences that are not there',
    [
      ...done([BIN, ...OTHERS]),
      ...meets(
        'W1',
        'Asked',
        '`a.test.ts` “it stays”, `b.test.ts`, kept “binned never”, “binned twice”',
      ),
    ],
    [
      'W1: no kept sequence “binned never”',
      'W1: no test “it stays” in a.test.ts',
      'W1: no file b.test.ts',
    ],
  ],
  [
    'a row held only by a step straight in Main',
    [...done([BIN, ...OTHERS]), ...meets('W1', 'One stands', 'kept “binned in Main”')],
    ['W1: held only by a step straight in Main, and not marked'],
  ],
  [
    'nothing that says so, and a mark',
    [
      ...done([['`bin`', 'none | kept “binned in Main” †'], ...OTHERS]),
      ...meets('W1', 'To be decided', 'Not yet held'),
    ],
    [],
  ],
  [
    'a row that names nothing',
    [...done([BIN, ...OTHERS]), ...meets('W1', 'Asked', 'the tests')],
    ['W1: names no test or kept sequence'],
  ],
])('the check says %s', (_, lines, problems) => {
  expect(said(...lines)).toEqual(problems)
})
