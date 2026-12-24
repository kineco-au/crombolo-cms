/**
 * `bun run ci:weights <run-id>`: `tests/shard-weights.json` from a CI run's Postgres
 * jobs, so `scripts/test-shard.ts` splits the suite by what each file takes now.
 *
 * Read from the jobs' logs, a file's time being the sum of its tests' own.
 * A file this run did not time keeps its weight; a file no longer there is dropped.
 *
 * `bun run ci:weights <timings.json>` reads what a whole local Postgres run timed instead
 * (`CROMBOLO_TEST_TIMINGS`, docs/testing.md).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './packages.ts'
import { secondsOf } from './test-parallel.ts'
import { testFiles } from './test-shard.ts'

const WEIGHTS = join(ROOT, 'tests', 'shard-weights.json')

/** Seconds per file from a CI job's log, whose every line opens with a time. Pure. */
export const secondsFromLog = (log: string): Record<string, number> =>
  secondsOf(log.replace(/^\S+Z /gm, ''))

/** The weights a run's seconds make, keeping what it did not time, for the files there are. Pure. */
export function mergeWeights(
  before: Record<string, number>,
  seconds: Record<string, number>,
  files: readonly string[],
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const file of [...files].sort()) {
    const time = seconds[file] ?? before[file]
    if (time !== undefined) out[file] = Math.max(0.1, Math.round(time * 10) / 10)
  }
  return out
}

const gh = (args: string[]) => {
  const run = Bun.spawnSync(['gh', ...args], { stdout: 'pipe', stderr: 'pipe' })
  if (run.exitCode !== 0) throw new Error(`gh ${args.join(' ')}: ${run.stderr.toString()}`)
  return run.stdout.toString()
}

function writeWeights(seconds: Record<string, number>, from: string): void {
  const before = JSON.parse(readFileSync(WEIGHTS, 'utf8')) as Record<string, number>
  const files = testFiles('unit')
  writeFileSync(WEIGHTS, `${JSON.stringify(mergeWeights(before, seconds, files), null, 2)}\n`)
  const timed = files.filter((f) => seconds[f] !== undefined).length
  console.log(`tests/shard-weights.json: ${timed} of ${files.length} files timed by ${from}`)
}

async function main(runId: string | undefined): Promise<number> {
  if (!runId) {
    console.error(
      'Usage: bun run ci:weights <run-id>, a CI run with Postgres jobs, or <timings.json>.',
    )
    return 2
  }
  if (runId.endsWith('.json')) {
    writeWeights(JSON.parse(readFileSync(runId, 'utf8')) as Record<string, number>, runId)
    return 0
  }
  const seconds: Record<string, number> = {}
  const jobs = JSON.parse(gh(['run', 'view', runId, '--json', 'jobs'])) as {
    jobs: Array<{ name: string; databaseId: number }>
  }
  for (const job of jobs.jobs.filter((j) => j.name.startsWith('test (postgres'))) {
    const path = `repos/{owner}/{repo}/actions/jobs/${job.databaseId}/logs`
    Object.assign(seconds, secondsFromLog(gh(['api', '--allow-escape-sequences', path])))
  }
  if (Object.keys(seconds).length === 0) {
    console.error(`Run ${runId} timed no test file: did its Postgres jobs run?`)
    return 1
  }
  writeWeights(seconds, `run ${runId}`)
  return 0
}

if (import.meta.main) process.exit(await main(process.argv[2]))
