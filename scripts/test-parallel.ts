/**
 * `bun run test`: the unit suite in parallel, split into shards of about equal
 * time (`scripts/test-shard.ts`), one `bun test` process each. Every process is
 * isolated by `tests/support/isolate.ts`: its own directories and, on Postgres,
 * its own database. Each shard's output is printed as it finishes, then the
 * totals.
 *
 * Naming a file or a filter runs one plain `bun test` instead, as does
 * `CROMBOLO_TEST_SHARDS=1`. `--shard <n>/<total>` runs one CI job's share of the suite,
 * the files `scripts/test-shard.ts` gives that job, split again across this machine's
 * processes: CI shards across jobs, then each job across its processes.
 *
 * `CROMBOLO_TEST_FIRST` names test files to run first, in one process: a failure there
 * stops the run before the rest. `bun run test:first` on the host gives it the test files
 * changed since `main`, so a story's own tests fail fast (docs/testing.md).
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { ROOT } from './packages.ts'
import { shards, testFiles } from './test-shard.ts'

/** Flags whose value is the next argument, so it is not mistaken for a file or filter. */
const TAKES_VALUE = new Set([
  '--timeout',
  '-t',
  '--test-name-pattern',
  '--rerun-each',
  '--preload',
  '--reporter',
  '--reporter-outfile',
  '--coverage-dir',
  '--seed',
])

export function namesTests(args: readonly string[]): boolean {
  return args.some((arg, i) => !arg.startsWith('-') && !TAKES_VALUE.has(args[i - 1] ?? ''))
}

export function shardCount(env: Record<string, string | undefined>, cpus: number): number {
  const asked = Number(env.CROMBOLO_TEST_SHARDS)
  if (Number.isInteger(asked) && asked >= 1) return asked
  // Postgres shards share one server locally, so fewer of them keep its timing
  // close to CI's, where each shard has a server of its own (story 231).
  const most = env.CROMBOLO_DB === 'postgres' ? 4 : 6
  return Math.max(1, Math.min(most, Math.floor(cpus / 2)))
}

export interface Totals {
  pass: number
  fail: number
  skip: number
}

/**
 * The files `CROMBOLO_TEST_FIRST` names that are in this run, in its order, and the rest:
 * comma, space or newline separated, `./` and anything not a unit test file ignored.
 */
export function firstFiles(
  named: string | undefined,
  files: readonly string[],
): { first: string[]; rest: string[] } {
  const known = new Set(files)
  const first = [
    ...new Set(
      (named ?? '')
        .split(/[\s,]+/)
        .map((f) => f.replace(/^\.\//, ''))
        .filter((f) => known.has(f)),
    ),
  ]
  const picked = new Set(first)
  return { first, rest: files.filter((f) => !picked.has(f)) }
}

/** `--shard <n>/<total>`, taken out of the arguments: which CI job's share this is. */
export function jobShard(args: readonly string[]): {
  job?: { shard: number; total: number }
  rest: string[]
} {
  const at = args.indexOf('--shard')
  if (at < 0) return { rest: [...args] }
  const match = /^(\d+)\/(\d+)$/.exec(args[at + 1] ?? '')
  if (!match) throw new Error('--shard takes <n>/<total>, such as 2/4.')
  const shard = Number(match[1])
  const total = Number(match[2])
  if (shard < 1 || shard > total) throw new Error(`--shard ${shard}/${total} is not one of them.`)
  return { job: { shard, total }, rest: [...args.slice(0, at), ...args.slice(at + 2)] }
}

/**
 * A file's results begin with its path on a line of its own, as `bun test` prints it: on
 * GitHub Actions in a log group, `##[group]tests/x.test.ts:`.
 */
export const FILE_HEADER = /^(?:##\[group\])?(tests\/[^\s:]+\.test\.tsx?):\s*$/

/**
 * Seconds per file, from what `bun test` printed: the sum of its tests' own times. When the
 * lines arrived says nothing, as on GitHub Actions they all come at the end. Pure.
 */
export function secondsOf(output: string): Record<string, number> {
  const seconds: Record<string, number> = {}
  let file: string | undefined
  // biome-ignore lint/suspicious/noControlCharactersInRegex: colour codes are what it strips
  for (const line of output.replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    const header = FILE_HEADER.exec(line)?.[1]
    if (header) {
      file = header
      seconds[file] ??= 0
      continue
    }
    const took = /^\((?:pass|fail)\) .*\[([\d.]+)(ms|s)\]\s*$/.exec(line)
    if (file && took)
      seconds[file] = (seconds[file] ?? 0) + Number(took[1]) / (took[2] === 's' ? 1 : 1000)
  }
  return seconds
}

/** The counts `bun test` prints at the end of a run. */
export function totalsOf(output: string): Totals {
  const count = (word: string) =>
    Number(new RegExp(`^\\s*(\\d+) ${word}$`, 'm').exec(output)?.[1] ?? 0)
  return { pass: count('pass'), fail: count('fail'), skip: count('skip') }
}

async function main(argv: string[]): Promise<number> {
  const { job, rest: args } = jobShard(argv)
  const total = shardCount(Bun.env, availableParallelism())
  const weights = JSON.parse(
    readFileSync(join(ROOT, 'tests', 'shard-weights.json'), 'utf8'),
  ) as Record<string, number>
  // A CI job's share of the suite, or all of it.
  const mine = job
    ? (shards(testFiles('unit'), job.total, weights)[job.shard - 1] ?? [])
    : testFiles('unit')
  if (!job && (total === 1 || namesTests(args))) {
    const run = Bun.spawn(['bun', 'test', ...args], { stdio: ['inherit', 'inherit', 'inherit'] })
    return run.exited
  }
  const { first, rest } = job
    ? { first: [] as string[], rest: mine }
    : firstFiles(Bun.env.CROMBOLO_TEST_FIRST, mine)
  const started = performance.now()
  let before: Totals = { pass: 0, fail: 0, skip: 0 }
  if (first.length > 0) {
    console.log(`bun run test: ${first.length} files first`)
    const run = Bun.spawn(['bun', 'test', ...args, ...first.map((f) => `./${f}`)], {
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err, code] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
      run.exited,
    ])
    const output = out + err
    console.log(output.trimEnd())
    before = totalsOf(output)
    const seconds = ((performance.now() - started) / 1000).toFixed(1)
    console.log(`\n── first ${first.length} files, ${seconds}s ──`)
    if (code !== 0) {
      console.log(` ${before.pass} pass\n ${before.skip} skip\n ${before.fail} fail`)
      console.log('the first files failed: the rest were not run')
      return 1
    }
  }
  const sets = shards(rest, total, weights).filter((files) => files.length > 0)
  const timings: Record<string, number> = {}
  console.log(`bun run test: ${sets.length} shards in parallel`)
  const results = await Promise.all(
    sets.map(async (files, i) => {
      const run = Bun.spawn(['bun', 'test', ...args, ...files.map((f) => `./${f}`)], {
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const [out, err, code] = await Promise.all([
        new Response(run.stdout).text(),
        new Response(run.stderr).text(),
        run.exited,
      ])
      const output = out + err
      Object.assign(timings, secondsOf(output))
      const seconds = ((performance.now() - started) / 1000).toFixed(0)
      console.log(
        `\n── shard ${i + 1}/${sets.length}: ${files.length} files, done at ${seconds}s ──`,
      )
      console.log(output.trimEnd())
      return { code, totals: totalsOf(output), shard: i + 1 }
    }),
  )
  const sum = results.reduce(
    (acc, r) => ({
      pass: acc.pass + r.totals.pass,
      fail: acc.fail + r.totals.fail,
      skip: acc.skip + r.totals.skip,
    }),
    before,
  )
  // For `bun run ci:weights`: each file's seconds, where a run asks for them.
  if (Bun.env.CROMBOLO_TEST_TIMINGS)
    writeFileSync(Bun.env.CROMBOLO_TEST_TIMINGS, `${JSON.stringify(timings, null, 2)}\n`)
  const failed = results.filter((r) => r.code !== 0).map((r) => r.shard)
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  console.log(`\n── all shards, ${seconds}s ──`)
  console.log(` ${sum.pass} pass\n ${sum.skip} skip\n ${sum.fail} fail`)
  if (failed.length > 0) console.log(`shards that failed: ${failed.join(', ')}`)
  return failed.length > 0 ? 1 : 0
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
