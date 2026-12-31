/**
 * `bun run test`: the unit suite in parallel, split into shards of about equal
 * time (`scripts/test-shard.ts`), one `bun test` process each. Every process is
 * isolated by `tests/support/isolate.ts`: its own directories and, on Postgres,
 * its own database. Each shard's output is printed as it finishes, then the
 * totals. Once all have ended, or it is stopped, the databases of the run that are
 * still there are dropped (`tests/support/run-databases.ts`).
 *
 * Naming files, or parts of their names, runs those files the same way, in no more
 * processes than there are files. One file, any flag but `--timeout`, or
 * `CROMBOLO_TEST_SHARDS=1` is one plain `bun test`.
 *
 * `--shard <n>/<total>` runs one CI job's share of the suite, the files
 * `scripts/test-shard.ts` gives that job, split again across this machine's processes:
 * CI shards across jobs, then each job across its processes.
 *
 * `CROMBOLO_TEST_FIRST` names test files to run first, in one process: a failure there
 * stops the run before the rest. `bun run test:first` on the host gives it the test files
 * changed since `main`, so a story's own tests fail fast (docs/testing.md).
 */

import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { dropRun, newRun, RUN_GIVEN, testServer } from '../tests/support/run-databases.ts'
import { ROOT } from './packages.ts'
import { ciFiles, shards, testFiles } from './test-shard.ts'

/** Flags whose value is the next argument, so it is not mistaken for a file or filter. */
const TAKES_VALUE = new Set([
  '--timeout',
  '-t',
  '--test-name-pattern',
  '--rerun-each',
  '--retry',
  '--max-concurrency',
  '--path-ignore-patterns',
  '--timings',
  '--parallel-delay',
  '--preload',
  '-r',
  '--require',
  '--import',
  '--env-file',
  '--reporter',
  '--reporter-outfile',
  '--coverage-dir',
  '--coverage-reporter',
  '--seed',
])

/** The files or parts of names in the arguments, and the flags with their values. */
export function splitArgs(args: readonly string[]): { names: string[]; flags: string[] } {
  const names: string[] = []
  const flags: string[] = []
  args.forEach((arg, i) => {
    const name = !arg.startsWith('-') && !TAKES_VALUE.has(args[i - 1] ?? '')
    ;(name ? names : flags).push(arg)
  })
  return { names, flags }
}

/** Whether named files can be split: a name pattern, a rerun, snapshots and the like cannot. */
export function splittable(flags: readonly string[]): boolean {
  return flags.every((flag, i) => /^--timeout(=|$)/.test(flag) || flags[i - 1] === '--timeout')
}

const isFile = (path: string) =>
  statSync(join(ROOT, path), { throwIfNoEntry: false })?.isFile() ?? false

/**
 * The test files the names take, each once, and the names that take none. A path is that
 * file, or the unit tests in that directory; anything else is a part of a unit test's path.
 */
export function namedFiles(
  names: readonly string[],
  files: readonly string[],
  exists: (path: string) => boolean = isFile,
): { files: string[]; missing: string[] } {
  const slashes = (path: string) => path.replaceAll('\\', '/')
  const root = `${slashes(ROOT)}/`
  const found = new Set<string>()
  const missing: string[] = []
  for (const name of names) {
    const given = slashes(name)
    const isPath = given.startsWith('./') || given.startsWith(root)
    const path = given.startsWith(root) ? given.slice(root.length) : given.replace(/^\.\//, '')
    const takes = files.includes(path)
      ? [path]
      : isPath && exists(path)
        ? [path]
        : files.filter((file) =>
            isPath ? file.startsWith(`${path.replace(/\/$/, '')}/`) : file.includes(path),
          )
    if (takes.length === 0) missing.push(name)
    for (const file of takes) found.add(file)
  }
  return { files: [...found], missing }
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
  for (const line of plain(output).split('\n')) {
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

// biome-ignore lint/suspicious/noControlCharactersInRegex: colour codes are what it strips
const plain = (output: string) => output.replace(/\x1b\[[0-9;]*m/g, '')

/**
 * Whether `bun test` reached the end of its run, which an exit code of 0 does not say. Its last
 * line counts every file it was given; a test that printed a run of its own counts others.
 */
export function finished(output: string, files?: readonly string[]): boolean {
  const said = plain(output)
  if (/^error: regex .* matched 0 tests/m.test(said)) return true
  const across = [...said.matchAll(/^Ran \d+ tests? across (\d+) files?/gm)].at(-1)?.[1]
  return across !== undefined && (!files || Number(across) === files.length)
}

/**
 * What went wrong in one process, a line each: its failing tests with their files, and,
 * where it stopped before its totals, the file it stopped in and those it never reached.
 */
export function problemsOf(
  output: string,
  files: readonly string[],
  ended?: { code: number; signal?: string | null | undefined },
): string[] {
  const problems: string[] = []
  const left = new Set(files)
  let file = ''
  for (const line of plain(output).split('\n')) {
    // Its closing list says each failure again, under no file.
    if (/^\d+ tests? failed:/.test(line)) break
    const header = line.trimEnd().replace(/^::group::|^##\[group\]/, '')
    if (header.endsWith(':') && left.delete(header.slice(0, -1))) file = header.slice(0, -1)
    const failed = /^(?:\(fail\)|✗) (.*?)(?: \[[\d.]+m?s\])?\s*$/.exec(line)?.[1]
    if (failed) problems.push(`${file}: ${failed}`)
    if (line.startsWith('# Unhandled error between tests'))
      problems.push(`${file}: an error outside its tests`)
  }
  if (!finished(output, files)) {
    const how = ended && ` (${ended.signal ? `killed by ${ended.signal}` : `exit ${ended.code}`})`
    problems.push(
      `${file || 'before any file'}: the process stopped here, without its totals${how ?? ''}`,
    )
    if (left.size > 0) problems.push(`not run, as it had stopped: ${[...left].join(', ')}`)
  }
  return problems
}

/** The counts `bun test` prints at the end of a run, passes first; not those of a run a test made. */
export function totalsOf(output: string): Totals {
  const said = plain(output)
  const last = said.slice([...said.matchAll(/^\s*\d+ pass$/gm)].at(-1)?.index ?? said.length)
  const count = (word: string) =>
    Number(new RegExp(`^\\s*(\\d+) ${word}$`, 'm').exec(last)?.[1] ?? 0)
  return { pass: count('pass'), fail: count('fail'), skip: count('skip') }
}

/** Starts one of the run's processes: `bun test` with these arguments. */
type Start = <Out extends 'inherit' | 'pipe'>(
  args: readonly string[],
  out: Out,
) => Bun.Subprocess<'inherit' | 'ignore', Out, Out>

async function main(argv: string[], start: Start): Promise<number> {
  const { job, rest: args } = jobShard(argv)
  const total = shardCount(Bun.env, availableParallelism())
  const weights = JSON.parse(
    readFileSync(join(ROOT, 'tests', 'shard-weights.json'), 'utf8'),
  ) as Record<string, number>
  // A CI job's share of the suite, or all of it.
  const mine = job
    ? (shards(ciFiles(testFiles('unit'), Bun.env), job.total, weights)[job.shard - 1] ?? [])
    : testFiles('unit')
  const { names, flags } = splitArgs(args)
  const named = !job && names.length > 0
  const chosen = namedFiles(named ? names : [], mine)
  if (chosen.missing.length > 0) {
    console.error(`bun run test: no test file matches ${chosen.missing.join(', ')}`)
    return 1
  }
  const one = total === 1 || (named && (chosen.files.length === 1 || !splittable(flags)))
  if (!job && one) {
    const paths = chosen.files.map((f) => `./${f}`)
    return start([...flags, ...paths], 'inherit').exited
  }
  const { first, rest } =
    job || named
      ? { first: [] as string[], rest: named ? chosen.files : mine }
      : firstFiles(Bun.env.CROMBOLO_TEST_FIRST, mine)
  const started = performance.now()
  let before: Totals = { pass: 0, fail: 0, skip: 0 }
  if (first.length > 0) {
    console.log(`bun run test: ${first.length} files first`)
    const run = start([...args, ...first.map((f) => `./${f}`)], 'pipe')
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
    if (code !== 0 || !finished(output, first)) {
      console.log(` ${before.pass} pass\n ${before.skip} skip\n ${before.fail} fail`)
      console.log('the first files failed: the rest were not run')
      return 1
    }
  }
  const passed = named ? flags : args
  const sets = shards(rest, Math.min(total, rest.length), weights).filter(
    (files) => files.length > 0,
  )
  const timings: Record<string, number> = {}
  console.log(
    `bun run test: ${named ? `${rest.length} files, ` : ''}${sets.length} shards in parallel`,
  )
  const results = await Promise.all(
    sets.map(async (files, i) => {
      const run = start([...passed, ...files.map((f) => `./${f}`)], 'pipe')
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
      const ok = code === 0 && finished(output, files)
      const problems = ok ? [] : problemsOf(output, files, { code, signal: run.signalCode })
      return { ok, totals: totalsOf(output), problems, shard: i + 1 }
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
  const failed = results.filter((r) => !r.ok).map((r) => r.shard)
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  console.log(`\n── all shards, ${seconds}s ──`)
  console.log(` ${sum.pass} pass\n ${sum.skip} skip\n ${sum.fail} fail`)
  for (const problem of results.flatMap((r) => r.problems)) console.log(`  ${problem}`)
  if (failed.length > 0) console.log(`shards that failed: ${failed.join(', ')}`)
  return failed.length > 0 ? 1 : 0
}

const STOPS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const
const DROPS_TAKE_MS = 60_000

/** Drops what the run's processes left on the server, and says what it couldn't. */
async function dropLeft(run: string): Promise<void> {
  const url = testServer(Bun.env)
  if (!url) return
  const left = await Promise.race([
    dropRun(url, run).catch((error) => String(error)),
    Bun.sleep(DROPS_TAKE_MS).then(() => 'the server took too long'),
  ])
  if (typeof left === 'string')
    console.error(`bun run test: the databases of the run could not be dropped: ${left}`)
  else if (left.length > 0)
    console.error(`bun run test: ${left.length} databases of the run could not be dropped`)
}

/** The whole run: its processes, and what they leave behind, however it ends. */
async function whole(argv: string[]): Promise<number> {
  const run = newRun()
  const processes: Bun.Subprocess[] = []
  const stopped = Promise.withResolvers<number>()
  let stopping = false
  for (const [signal, code] of Object.entries(STOPS))
    process.on(signal, () => {
      stopping = true
      for (const one of processes) one.kill('SIGKILL')
      stopped.resolve(code)
    })
  const start: Start = (args, out) => {
    if (stopping) throw new Error('The run was stopped.')
    const one = Bun.spawn(['bun', 'test', ...args], {
      stdin: out === 'inherit' ? 'inherit' : 'ignore',
      stdout: out,
      stderr: out,
      env: { ...process.env, [RUN_GIVEN]: `${run}_${processes.length}` },
    })
    processes.push(one)
    return one
  }
  try {
    return await Promise.race([main(argv, start), stopped.promise])
  } finally {
    await Promise.all(processes.map((one) => one.exited))
    await dropLeft(run)
  }
}

if (import.meta.main) process.exit(await whole(process.argv.slice(2)))
