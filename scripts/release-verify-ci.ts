/**
 * Before a release publishes, checks the tagged commit passed CI on `main` as a release
 * commit: the run green, with the release tried beside the ones before it (story 601), the
 * browser suite, the load tests and the sequences of operations (story 938) in it. Nothing in
 * a message skips the first. A commit whose message says `--skip-load-tests` is let through
 * without the load tests, one saying `--skip-browser-tests` without the browser suite, and one
 * saying `--skip-sequences` without the sequences.
 *
 *   bun run release:verify-ci
 *
 * Reads `GITHUB_REPOSITORY`, `GITHUB_SHA` and `GITHUB_TOKEN`; the commit's message
 * comes from `CROMBOLO_COMMIT_MESSAGE`.
 */

import { appendFileSync } from 'node:fs'

export interface CiRun {
  id: number
  status: string
  conclusion: string | null
  run_number: number
  html_url: string
}

export interface CiJob {
  name: string
  conclusion: string | null
}

export const BROWSER_JOB = 'browser suite'
export const BESIDE_JOBS = ['beside (newest)', 'beside (previous-minor)']
export const isLoadJob = (name: string) => name.startsWith('load (')
export const SEQUENCE_JOBS = ['sequences (sqlite)', 'sequences (postgres)']

/** Why the tagged commit may not be published, or undefined when it may. */
export function ciProblem(
  runs: readonly CiRun[],
  jobs: readonly CiJob[],
  message: string,
): string | undefined {
  const run = [...runs].sort((a, b) => b.run_number - a.run_number)[0]
  if (!run)
    return 'CI never ran on main for this commit: push main with --release in the last commit, and tag it once that run has passed.'
  if (run.status !== 'completed') return `CI is still running for this commit (${run.html_url}).`
  if (run.conclusion !== 'success')
    return `CI did not pass for this commit: ${run.conclusion} (${run.html_url}).`
  const passed = (job: CiJob) => job.conclusion === 'success'
  if (!BESIDE_JOBS.every((name) => jobs.some((job) => job.name === name && passed(job))))
    return `CI ran without trying this release beside the ones before it (${run.html_url}): the last commit needs --release.`
  const browser = jobs.find((job) => job.name === BROWSER_JOB)
  if (!message.includes('--skip-browser-tests') && (!browser || !passed(browser)))
    return `CI ran without the browser suite (${run.html_url}): the last commit needs --release.`
  const load = jobs.filter((job) => isLoadJob(job.name))
  if (!message.includes('--skip-load-tests') && (load.length === 0 || !load.every(passed)))
    return `CI ran without the load tests (${run.html_url}): the last commit needs --release.`
  if (
    !message.includes('--skip-sequences') &&
    !SEQUENCE_JOBS.every((name) => jobs.some((job) => job.name === name && passed(job)))
  )
    return `CI ran without the sequences of operations (${run.html_url}): the last commit needs --release.`
  return undefined
}

async function github<T>(path: string): Promise<T> {
  const response = await fetch(`https://api.github.com/repos/${Bun.env.GITHUB_REPOSITORY}${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${Bun.env.GITHUB_TOKEN}`,
    },
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`)
  return (await response.json()) as T
}

if (import.meta.main) {
  const sha = Bun.env.GITHUB_SHA
  const { workflow_runs: runs } = await github<{ workflow_runs: CiRun[] }>(
    `/actions/workflows/ci.yml/runs?head_sha=${sha}&branch=main&event=push&per_page=100`,
  )
  const latest = [...runs].sort((a, b) => b.run_number - a.run_number)[0]
  const jobs: CiJob[] = []
  if (latest)
    for (let page = 1; ; page++) {
      const found = await github<{ jobs: CiJob[] }>(
        `/actions/runs/${latest.id}/jobs?per_page=100&page=${page}`,
      )
      jobs.push(...found.jobs)
      if (found.jobs.length < 100) break
    }
  const problem = ciProblem(runs, jobs, Bun.env.CROMBOLO_COMMIT_MESSAGE ?? '')
  if (problem) {
    console.error(problem)
    process.exit(1)
  }
  if (Bun.env.GITHUB_OUTPUT) appendFileSync(Bun.env.GITHUB_OUTPUT, `run_url=${latest?.html_url}\n`)
  console.log(`CI passed for ${sha} as a release commit (${latest?.html_url}).`)
}
