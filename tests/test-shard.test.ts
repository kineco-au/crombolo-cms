/** CI's split of the suite into parallel jobs (scripts/test-shard.ts). */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { jobShard, secondsOf } from '../scripts/test-parallel.ts'
import { ciFiles, PAIRS, shards, testFiles } from '../scripts/test-shard.ts'
import { mergeWeights, secondsFromLog } from '../scripts/test-weights.ts'

describe('the test shards', () => {
  test('put every file in exactly one shard', () => {
    const files = testFiles()
    const split = shards(files, 4, {})
    expect(split.flat().sort()).toEqual(files)
    expect(new Set(split.flat()).size).toBe(files.length)
  })

  test('balance by measured time, heaviest first onto the lightest', () => {
    const split = shards(['a', 'b', 'c', 'd'], 2, { a: 10, b: 6, c: 4, d: 1 })
    expect(split).toEqual([
      ['a', 'd'],
      ['b', 'c'],
    ])
  })

  test('weigh a file with no time as the median, so a new file still lands somewhere', () => {
    // The median of 1, 2 and 30 is 2: the new file is light, so it joins the
    // light shard rather than the one holding the 30-second file.
    const split = shards(['a', 'b', 'c', 'new'], 2, { a: 1, b: 2, c: 30 })
    expect(split.flat().sort()).toEqual(['a', 'b', 'c', 'new'])
    expect(split.find((s) => s.includes('c'))).toEqual(['c'])
  })

  test('agree between jobs: the same input gives the same split', () => {
    const files = testFiles()
    expect(shards(files, 4, {})).toEqual(shards([...files].reverse(), 4, {}))
  })

  test('leave the pairs of operations out only where CI says so', () => {
    const files = testFiles()
    const pairs = files.filter((file) => PAIRS.test(file))
    expect(pairs.length).toBeGreaterThan(10)
    expect(ciFiles(files, {})).toEqual(files)
    expect(ciFiles(files, { CROMBOLO_TEST_PAIRS: 'true' })).toEqual(files)
    expect(ciFiles(files, { CROMBOLO_TEST_PAIRS: 'false' })).toEqual(
      files.filter((file) => !pairs.includes(file)),
    )
  })

  test('one shard is the whole suite', () => {
    expect(shards(testFiles(), 1, {})[0]).toEqual(testFiles())
  })
})

const select = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, join(ROOT, 'scripts/test-shard.ts'), ...args], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  return { code, stdout, stderr }
}

describe('selecting a suite from the command line', () => {
  test('keeps the existing unit invocation as the default', async () => {
    const [implicit, explicit] = await Promise.all([select('1', '4'), select('1', '4', 'unit')])
    expect(implicit.code).toBe(0)
    expect(implicit).toEqual(explicit)
    expect(implicit.stdout).toContain('.test.ts')
    expect(implicit.stdout).not.toContain('tests/load/')
  })

  test('covers every load test and benchmark exactly once, with no empty job', async () => {
    const files = testFiles('load')
    expect(files).toContain('tests/load/concurrency.load.ts')
    expect(files).toContain('tests/load/large-site.bench.ts')
    expect(files).toContain('tests/load/media-library.bench.ts')
    const results = await Promise.all([1, 2, 3].map((shard) => select(String(shard), '3', 'load')))
    const selected = results.flatMap(({ code, stdout, stderr }) => {
      expect(code, stderr).toBe(0)
      expect(stdout.trim()).not.toBe('')
      return stdout
        .trim()
        .split('\n')
        .map((file) => file.replace(/^\.\//, ''))
    })
    expect(selected.sort()).toEqual(files)
    expect(new Set(selected).size).toBe(files.length)
  })

  test('refuses an unknown suite or invalid index before printing any files', async () => {
    for (const args of [
      ['1', '3', 'bench'],
      ['0', '3', 'load'],
      ['4', '3', 'load'],
      ['1', '0', 'load'],
    ]) {
      const result = await select(...args)
      expect(result.code).toBe(2)
      expect(result.stdout).toBe('')
      expect(result.stderr).toContain('usage:')
    }
  })
})

interface LoadJob {
  strategy: {
    'fail-fast': boolean
    matrix: { include: Array<{ dialect: string; shard: number; shards: number }> }
  }
  steps: Array<{ if?: string; run?: string }>
  env: Record<string, string>
}

describe('the release load matrix, in CI', () => {
  const workflow = Bun.YAML.parse(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')) as {
    jobs: {
      load: LoadJob
      browser: { if: string }
      sequences: LoadJob & { if: string }
      test: LoadJob
    }
  }
  const job = workflow.jobs.load

  test('runs all three Postgres shards and keeps SQLite whole', () => {
    const postgres = job.strategy.matrix.include.filter((entry) => entry.dialect === 'postgres')
    expect(postgres.map((entry) => entry.shard).sort()).toEqual([1, 2, 3])
    expect(postgres.every((entry) => entry.shards === 3)).toBe(true)
    expect(job.strategy.matrix.include.filter((entry) => entry.dialect === 'sqlite')).toEqual([
      { dialect: 'sqlite', shard: 1, shards: 1 },
    ])
    expect(job.strategy['fail-fast']).toBe(false)
  })

  test('selects the load suite for shards and retains both SQLite wrappers', () => {
    const shard = job.steps.find((step) => step.run?.includes('scripts/test-shard.ts'))
    expect(shard?.if).toBe('matrix.shards > 1')
    expect(shard?.run).toMatch(/\$\{\{ matrix\.shard \}\} \$\{\{ matrix\.shards \}\} load/)
    expect(shard?.run).toContain('test -n "$files"')
    expect(shard?.run).toContain('bun run test:ci --timeout 600000 $files')
    for (const wrapper of ['test:load', 'test:bench'])
      expect(job.steps.find((step) => step.run === `bun run ${wrapper}`)?.if).toBe(
        'matrix.shards == 1',
      )
    expect(job.env.CROMBOLO_LOAD_OPS).toBe('1500')
  })

  test('runs on a release commit to main, with the browser suite, unless it skips them', () => {
    const when = (job as unknown as { if: string }).if
    expect(when).toContain("github.ref == 'refs/heads/main'")
    expect(when).toContain("'--release'")
    expect(when).toContain("!contains(github.event.head_commit.message, '--skip-load-tests')")
    expect(workflow.jobs.browser.if).toContain("'--release'")
    expect(workflow.jobs.browser.if).toContain("'--browser-tests'")
  })

  test('runs the sequences of operations beside them, on both databases, unless it skips them', () => {
    const { if: when, steps, env, strategy } = workflow.jobs.sequences
    expect(when).toContain("github.ref == 'refs/heads/main'")
    expect(when).toContain("contains(github.event.head_commit.message, '--release')")
    expect(when).toContain("!contains(github.event.head_commit.message, '--skip-sequences')")
    expect(when).not.toContain('--skip-load-tests')
    expect(steps.slice(-2).map(({ run }) => run)).toEqual([
      'bun run test:sequences --minutes 20',
      'bun run test:stops --minutes 5',
    ])
    // The run's number is another for each push, and the same for a job run again.
    expect(env.CROMBOLO_SEQUENCES_SEED).toMatch(/^\$\{\{ github\.run_id \}\}$/)
    expect(strategy).toMatchObject({ matrix: { dialect: ['sqlite', 'postgres'] } })
  })

  test('runs the pairs of operations on SQLite every time, and on Postgres for a release', () => {
    const { steps } = workflow.jobs.test
    const suite = steps.find((step) => step.run?.startsWith('bun run test:ci:shard'))
    const { CROMBOLO_TEST_PAIRS: pairs } = (suite as { env?: Record<string, string> }).env ?? {}
    expect(pairs).toMatch(
      /matrix\.dialect == 'sqlite' \|\| contains\(github\.event\.head_commit\.message, '--release'\)/,
    )
  })

  test('runs the small site beside the concurrency test, not behind the large site', () => {
    const small = job.steps.find((step) => step.run?.includes('large-site.bench.ts'))
    expect(small?.if).toBe('matrix.shard == matrix.shards')
  })
})

// CI shards across jobs, then each job across its processes, timed per file for rebalancing.
describe('a CI job’s share, across its processes', () => {
  test('--shard names one job of several, and nothing else is taken for it', () => {
    expect(jobShard(['--shard', '2/4', '--timeout', '5000'])).toEqual({
      job: { shard: 2, total: 4 },
      rest: ['--timeout', '5000'],
    })
    expect(jobShard(['--timeout', '5000'])).toEqual({ rest: ['--timeout', '5000'] })
    expect(() => jobShard(['--shard', '5/4'])).toThrow('is not one of them')
    expect(() => jobShard(['--shard', 'two'])).toThrow('<n>/<total>')
  })

  test('a file’s time is the sum of its tests’, as bun prints them on GitHub and in a terminal', () => {
    const output = [
      '##[group]tests/a.test.ts:',
      '(pass) one [1500.00ms]',
      '(fail) two > has [brackets] [2.50s]',
      '(skip) three',
      'tests/b.test.ts:',
      '\x1b[0m\x1b[32m(pass)\x1b[0m four\x1b[0m \x1b[2m[250.00ms]\x1b[0m',
      ' 2 pass',
      'Ran 4 tests across 2 files. [90.00s]',
    ].join('\n')
    expect(secondsOf(output)).toEqual({ 'tests/a.test.ts': 4, 'tests/b.test.ts': 0.25 })
  })

  test('the weights from a run: a log whose lines all came at once, merged over what was there', () => {
    const log = [
      '2026-11-24T14:06:12.0Z ##[group]tests/a.test.ts:',
      '2026-11-24T14:06:12.0Z (pass) one [10000.00ms]',
      '2026-11-24T14:06:12.0Z ##[group]tests/b.test.ts:',
      '2026-11-24T14:06:12.0Z (pass) two [2500.00ms]',
      '2026-11-24T14:06:12.0Z  4 pass',
    ].join('\n')
    expect(secondsFromLog(log)).toEqual({ 'tests/a.test.ts': 10, 'tests/b.test.ts': 2.5 })
    expect(
      mergeWeights(
        { 'tests/a.test.ts': 1, 'tests/c.test.ts': 3, 'tests/gone.test.ts': 9 },
        { 'tests/a.test.ts': 10.04 },
        ['tests/a.test.ts', 'tests/c.test.ts'],
      ),
    ).toEqual({ 'tests/a.test.ts': 10, 'tests/c.test.ts': 3 })
  })
})
