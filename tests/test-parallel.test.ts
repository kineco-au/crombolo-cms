/** `bun run test` shards the suite locally: when it does, how many, and how it adds up. */
import { describe, expect, test } from 'bun:test'
import { changedTests } from '../scripts/test-first.ts'
import { firstFiles, namesTests, shardCount, totalsOf } from '../scripts/test-parallel.ts'

describe('naming tests', () => {
  test('a file or a filter runs one plain bun test', () => {
    expect(namesTests(['tests/documents.test.ts'])).toBe(true)
    expect(namesTests(['--timeout', '20000', 'documents'])).toBe(true)
  })

  test("a flag's value is not a filter", () => {
    expect(namesTests([])).toBe(false)
    expect(namesTests(['--timeout', '20000'])).toBe(false)
    expect(namesTests(['-t', 'publishes', '--bail'])).toBe(false)
  })
})

describe('the number of shards', () => {
  test('is half the processors, at most six, and at least one', () => {
    expect(shardCount({}, 14)).toBe(6)
    expect(shardCount({}, 8)).toBe(4)
    expect(shardCount({}, 1)).toBe(1)
    // Postgres shards share a server locally (story 231).
    expect(shardCount({ CROMBOLO_DB: 'postgres' }, 14)).toBe(4)
  })

  test('CROMBOLO_TEST_SHARDS sets it, and a nonsense value is ignored', () => {
    expect(shardCount({ CROMBOLO_TEST_SHARDS: '3' }, 14)).toBe(3)
    expect(shardCount({ CROMBOLO_TEST_SHARDS: '1' }, 14)).toBe(1)
    expect(shardCount({ CROMBOLO_TEST_SHARDS: 'lots' }, 14)).toBe(6)
  })
})

test('the totals are read from the end of a run', () => {
  const output = '(pass) a > b\n\n 12 pass\n 2 skip\n 1 fail\n 40 expect() calls\n'
  expect(totalsOf(output)).toEqual({ pass: 12, fail: 1, skip: 2 })
  expect(totalsOf('no summary')).toEqual({ pass: 0, fail: 0, skip: 0 })
})

describe('the files run first', () => {
  const files = ['tests/a.test.ts', 'tests/b.test.ts', 'tests/c.test.ts']

  test('are the named test files of this run, in the order named, and the rest follow', () => {
    expect(firstFiles('tests/c.test.ts,./tests/a.test.ts', files)).toEqual({
      first: ['tests/c.test.ts', 'tests/a.test.ts'],
      rest: ['tests/b.test.ts'],
    })
    expect(firstFiles('tests/b.test.ts\ntests/b.test.ts tests/a.test.ts', files).first).toEqual([
      'tests/b.test.ts',
      'tests/a.test.ts',
    ])
  })

  test('none named, or none of this run, leaves the run as it was', () => {
    expect(firstFiles(undefined, files)).toEqual({ first: [], rest: files })
    expect(firstFiles('', files)).toEqual({ first: [], rest: files })
    expect(firstFiles('tests/browser/x.browser.ts docs/a.md', files)).toEqual({
      first: [],
      rest: files,
    })
  })
})

test('the changed files run first are unit test files, each once', () => {
  expect(
    changedTests([
      'tests/a.test.ts',
      'tests/support/db.ts',
      'tests/browser/x.browser.ts',
      'tests/integration/y.integration.ts',
      'tests/a.test.ts',
      'tests/b.test.tsx',
    ]),
  ).toEqual(['tests/a.test.ts', 'tests/b.test.tsx'])
})
