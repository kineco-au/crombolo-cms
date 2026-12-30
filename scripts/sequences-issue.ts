/**
 * The issue a nightly run of the random sequences keeps (`.github/workflows/sequences.yml`,
 * story 1033). It names seeds and never steps, as anyone can read it.
 *
 *   bun run scripts/sequences-issue.ts before   whether there is anything to run, and the seeds
 *                                               the open issue has, to run again first
 *   bun run scripts/sequences-issue.ts after    opens the issue, adds to it or closes it
 */
import { appendFileSync } from 'node:fs'

export const TITLE = 'The nightly random operations found a fault'
const BOT = 'github-actions[bot]'
const DIALECTS = ['sqlite', 'postgres'] as const
type Dialect = (typeof DIALECTS)[number]
const SERVICES: Record<Dialect, string> = { sqlite: 'cms-test-sqlite', postgres: 'cms-test' }

/** As `sequences 604` or `stops 12`, for each database. */
export type Seeds = Record<Dialect, string[]>

export interface Issue {
  number: number
  title: string
  body: string | null
  user: { login: string } | null
  pull_request?: unknown
}

export interface Night {
  /** The result of the matrix of runs, as `needs` has it. */
  result: string
  sha: string
  url: string
  seeds: Seeds
}

const SEED = /\b(sequences|stops) (\d+)\b/g
const each = (text: string) => [
  ...new Set([...text.matchAll(SEED)].map(([, kind, seed]) => `${kind} ${seed}`)),
]

export const seedsIn = (found: Partial<Record<Dialect, string>>): Seeds => ({
  sqlite: each(found.sqlite ?? ''),
  postgres: each(found.postgres ?? ''),
})

const command = (dialect: Dialect, found: string) => {
  const [kind, seed] = found.split(' ')
  return `docker compose run --rm ${SERVICES[dialect]} bun run test:${kind} --seed ${seed}`
}
const COMMAND = /--rm (cms-test-sqlite|cms-test) bun run test:(sequences|stops) --seed (\d+)/g

/** The seeds an issue's commands run. */
export function seedsOf(body: string): Seeds {
  const seeds: Seeds = { sqlite: [], postgres: [] }
  for (const [, service, kind, seed] of body.matchAll(COMMAND)) {
    const of = seeds[service === SERVICES.sqlite ? 'sqlite' : 'postgres']
    if (!of.includes(`${kind} ${seed}`)) of.push(`${kind} ${seed}`)
  }
  return seeds
}

const count = (seeds: Seeds) => seeds.sqlite.length + seeds.postgres.length
const commands = (seeds: Seeds) =>
  DIALECTS.flatMap((dialect) => seeds[dialect].map((found) => command(dialect, found))).join('\n')

const night = ({ sha, url, seeds }: Night) =>
  count(seeds) > 0
    ? `Found at ${sha} (${url}):\n\n\`\`\`\n${commands(seeds)}\n\`\`\``
    : `Failed at ${sha} without naming a seed: ${url}`

export type Act =
  | { do: 'nothing' }
  | { do: 'open'; body: string }
  | { do: 'add'; body: string; comment: string }
  | { do: 'close'; comment: string }

/** What a night does to the issue that is open, if one is. */
export function next(open: Issue | undefined, ran: Night): Act {
  if (ran.result === 'success')
    return open
      ? { do: 'close', comment: `Nothing found at ${ran.sha}, these seeds included: ${ran.url}` }
      : { do: 'nothing' }
  if (ran.result !== 'failure') return { do: 'nothing' }
  if (!open)
    return {
      do: 'open',
      body: `${night(ran)}\n\nHow to run a seed again is in \`docs/testing.md\`, “Each night”. Don't write its steps here.`,
    }
  const had = seedsOf(open.body ?? '')
  const fresh = (dialect: Dialect) =>
    ran.seeds[dialect].filter((found) => !had[dialect].includes(found))
  const added: Seeds = { sqlite: fresh('sqlite'), postgres: fresh('postgres') }
  if (count(added) === 0 && count(ran.seeds) > 0)
    return {
      do: 'add',
      body: open.body ?? '',
      comment: `Still there at ${ran.sha}, nothing new: ${ran.url}`,
    }
  const comment = night({ ...ran, seeds: added })
  return { do: 'add', body: `${open.body ?? ''}\n\n${comment}`, comment }
}

/** The open issue these runs keep: one of the same title by anybody else is not it. */
export const ours = (issues: readonly Issue[]): Issue | undefined =>
  issues.find(
    ({ title, user, pull_request }) => !pull_request && title === TITLE && user?.login === BOT,
  )

/** On a schedule, only where `main` has changed since a night passed. */
export const worthRunning = (event: string, sha: string, passed: string | undefined): boolean =>
  event !== 'schedule' || passed !== sha

async function github<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`https://api.github.com/repos/${Bun.env.GITHUB_REPOSITORY}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${Bun.env.GITHUB_TOKEN}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`)
  return (await response.json()) as T
}

const openIssue = async () =>
  ours(await github<Issue[]>(`/issues?state=open&per_page=100&creator=${encodeURIComponent(BOT)}`))

async function before(sha: string): Promise<void> {
  const { workflow_runs: passed } = await github<{ workflow_runs: Array<{ head_sha: string }> }>(
    '/actions/workflows/sequences.yml/runs?branch=main&status=success&per_page=1',
  )
  const run = worthRunning(Bun.env.GITHUB_EVENT_NAME ?? '', sha, passed[0]?.head_sha)
  const seeds = seedsOf((await openIssue())?.body ?? '')
  const lines = DIALECTS.map((dialect) => `${dialect}=${seeds[dialect].join(', ')}`)
  const out = [`run=${run}`, ...lines].join('\n')
  console.log(out)
  if (Bun.env.GITHUB_OUTPUT) appendFileSync(Bun.env.GITHUB_OUTPUT, `${out}\n`)
}

async function after(sha: string): Promise<void> {
  const open = await openIssue()
  const act = next(open, {
    result: Bun.env.CROMBOLO_SEQUENCES_RESULT ?? '',
    sha,
    url: `https://github.com/${Bun.env.GITHUB_REPOSITORY}/actions/runs/${Bun.env.GITHUB_RUN_ID}`,
    seeds: seedsIn({ sqlite: Bun.env.FOUND_SQLITE, postgres: Bun.env.FOUND_POSTGRES }),
  })
  console.log(act.do)
  if (act.do === 'open') await github('/issues', 'POST', { title: TITLE, body: act.body })
  if (!open || act.do === 'nothing' || act.do === 'open') return
  await github(`/issues/${open.number}/comments`, 'POST', { body: act.comment })
  await github(
    `/issues/${open.number}`,
    'PATCH',
    act.do === 'close' ? { state: 'closed' } : { body: act.body },
  )
}

if (import.meta.main) {
  const sha = Bun.env.GITHUB_SHA ?? ''
  if (Bun.argv[2] === 'before') await before(sha)
  else if (Bun.argv[2] === 'after') await after(sha)
  else {
    console.error('usage: bun run scripts/sequences-issue.ts before|after')
    process.exit(2)
  }
}
