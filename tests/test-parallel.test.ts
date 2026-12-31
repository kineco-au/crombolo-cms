/** `bun run test` shards the suite locally: when it does, how many, and how it adds up. */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { changedTests } from '../scripts/test-first.ts'
import {
  finished,
  firstFiles,
  namedFiles,
  problemsOf,
  shardCount,
  splitArgs,
  splittable,
  totalsOf,
} from '../scripts/test-parallel.ts'

describe('naming tests', () => {
  test("files and filters are told from flags and flags' values", () => {
    expect(splitArgs([])).toEqual({ names: [], flags: [] })
    expect(splitArgs(['--timeout', '20000', 'documents', '-t', 'publishes', '--bail'])).toEqual({
      names: ['documents'],
      flags: ['--timeout', '20000', '-t', 'publishes', '--bail'],
    })
  })

  test('only a timeout leaves named files to be split', () => {
    expect(splittable([])).toBe(true)
    expect(splittable(['--timeout', '10000', '--timeout=20000'])).toBe(true)
    for (const flags of [
      ['-t', 'publishes'],
      ['--test-name-pattern=publishes'],
      ['--rerun-each', '3'],
      ['--rerun-each=3'],
      ['-u'],
      ['--update-snapshots'],
      ['--bail'],
    ])
      expect(splittable(['--timeout', '10000', ...flags])).toBe(false)
  })
})

describe('the files named', () => {
  const files = ['tests/a-cli.test.ts', 'tests/a.test.ts', 'tests/b.test.ts']
  const named = (...names: string[]) =>
    namedFiles(names, files, (path) => path === 'tests/load/big.bench.ts')

  test('are each taken once, however often and however they are named', () => {
    expect(
      named('tests/b.test.ts', './tests/b.test.ts', join(ROOT, 'tests/b.test.ts'), 'b.test'),
    ).toEqual({ files: ['tests/b.test.ts'], missing: [] })
  })

  test('a part of a name takes every file it matches, a directory its unit tests', () => {
    expect(named('tests/a').files).toEqual(['tests/a-cli.test.ts', 'tests/a.test.ts'])
    expect(named('./tests/').files).toEqual(files)
  })

  test('a path to a file outside the suite is that file', () => {
    expect(named('./tests/load/big.bench.ts').files).toEqual(['tests/load/big.bench.ts'])
    expect(named('tests/load/big.bench.ts').missing).toEqual(['tests/load/big.bench.ts'])
  })

  test('a name matching none is said, whatever else matches', () => {
    expect(named('tests/a.test.ts', 'nope', './tests/nope.test.ts')).toEqual({
      files: ['tests/a.test.ts'],
      missing: ['nope', './tests/nope.test.ts'],
    })
  })
})

describe('what went wrong in a process', () => {
  const files = ['tests/a.test.ts', 'tests/b.test.ts', 'tests/c.test.ts']
  const totals = '\n 1 pass\n 2 fail\nRan 3 tests across 3 files. [2.00ms]\n'

  test('is each failing test with its file', () => {
    const output = `tests/a.test.ts:\n(pass) ok\n(fail) d > bad [0.08ms]\n\ntests/b.test.ts:\n(fail) worse${totals}`
    const expected = ['tests/a.test.ts: d > bad', 'tests/b.test.ts: worse']
    expect(problemsOf(output, files)).toEqual(expected)
    expect(problemsOf(output.replace(/^tests/gm, '::group::tests'), files)).toEqual(expected)
    const again = output.replace(
      totals,
      `\n\n2 tests failed:\n(fail) d > bad [0.08ms]\n(fail) worse${totals}`,
    )
    expect(problemsOf(again, files)).toEqual(expected)
    expect(problemsOf(output.replaceAll('(fail)', '\x1b[31m✗\x1b[0m'), files)).toEqual(expected)
  })

  test('is a file that fails to load', () => {
    const output = `tests/a.test.ts:\n\n# Unhandled error between tests\n${totals}`
    expect(problemsOf(output, files)).toEqual(['tests/a.test.ts: an error outside its tests'])
  })

  test('is where it stopped without its totals, and what it never reached', () => {
    expect(problemsOf('tests/a.test.ts:\n(pass) ok\n\ntests/b.test.ts:\n', files)).toEqual([
      'tests/b.test.ts: the process stopped here, without its totals',
      'not run, as it had stopped: tests/c.test.ts',
    ])
    const [how] = problemsOf('', files, { code: 137, signal: 'SIGKILL' })
    expect(how).toEndWith('without its totals (killed by SIGKILL)')
    expect(problemsOf('', files, { code: 7 })[0]).toEndWith('without its totals (exit 7)')
  })

  test('an end is its totals, or no test of the name asked for', () => {
    expect(finished(totals)).toBe(true)
    expect(finished('error: regex "x" matched 0 tests. Searched 2 files')).toBe(true)
    expect(finished('tests/a.test.ts:\n(pass) ok\n')).toBe(false)
  })

  test('is nothing when it passed', () => {
    expect(problemsOf(`tests/a.test.ts:\n(pass) ok\n${totals}`, files)).toEqual([])
  })
})

test('a name matching nothing ends the run before it starts', async () => {
  const run = Bun.spawn(
    [process.execPath, 'scripts/test-parallel.ts', 'tests/test-shard.test.ts', 'no-such-file'],
    { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' },
  )
  const [out, err, code] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ])
  expect(code).toBe(1)
  expect(err).toContain('no test file matches no-such-file')
  expect(out).toBe('')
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

describe('a test that runs `bun test` itself, and prints what it said', () => {
  const nested =
    'tests/a.test.ts:\n 9 pass\n 3 skip\n 0 fail\n 9 expect() calls\nRan 12 tests across 1 file. [1.00s]\n'

  test('lends the run none of its totals', () => {
    const own = ' 1 pass\n 2 fail\n 3 expect() calls\nRan 3 tests across 2 files. [2.00s]\n'
    expect(totalsOf(`${nested}(fail) b\n\n${own}`)).toEqual({ pass: 1, fail: 2, skip: 0 })
  })

  test('is no end of the run, which stopped after it', () => {
    const files = ['tests/a.test.ts', 'tests/b.test.ts']
    expect(finished(nested, files)).toBe(false)
    expect(problemsOf(nested, files)).toEqual([
      'tests/a.test.ts: the process stopped here, without its totals',
      'not run, as it had stopped: tests/b.test.ts',
    ])
  })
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

test('no helper makes a hook as it loads: it would run for the first file of a process alone', () => {
  const support = join(ROOT, 'tests', 'support')
  const hooked = readdirSync(support, { recursive: true, encoding: 'utf8' })
    // The preload's own run for every file.
    .filter((file) => /\.tsx?$/.test(file) && file !== 'isolate.ts')
    .filter((file) =>
      /^(before|after)(Each|All)\(/m.test(readFileSync(join(support, file), 'utf8')),
    )
  expect(hooked).toEqual([])
})
