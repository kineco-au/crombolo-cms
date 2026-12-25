/** What a site's host carries out for the Marketplace (story 824): waited for, listed, given up on. */
import type { ExtensionJobView } from '@crombolo/server'
import { Flags } from '@oclif/core'
import type { OutputField } from '../base.ts'
import { CliError } from '../errors.ts'
import { type HostedSite, profileArg } from '../profiles/choose.ts'
import { RemoteError } from '../remote/client.ts'
import { connectSite, needEnvironment } from './remote.ts'
import type { Io } from './site.ts'

const EVERY_MS = 2000

export const waitFlag = {
  timeout: Flags.integer({
    summary: "with --profile, seconds to wait for the site's host; it carries on after that",
    default: 1800,
    min: 1,
  }),
}

export const extensionJobFields = [
  { name: 'job', type: 'string' },
  { name: 'kind', type: 'string', enum: ['install', 'upgrade', 'remove'] },
  { name: 'id', type: 'string', description: "the extension's id" },
  { name: 'packageName', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'from', type: 'string', nullable: true, description: 'the version an upgrade replaces' },
  {
    name: 'state',
    type: 'string',
    enum: ['working', 'done', 'refused', 'failed', 'not-started', 'given-up'],
  },
  { name: 'restarting', type: 'boolean' },
  { name: 'message', type: 'string', nullable: true },
  { name: 'reasons', type: 'array', items: { type: 'string' } },
  { name: 'askedBy', type: 'string' },
  { name: 'askedAt', type: 'string' },
  {
    name: 'silentSince',
    type: 'string',
    nullable: true,
    description: 'since when the host has not answered',
  },
  { name: 'endedAt', type: 'string', nullable: true },
  { name: 'endedBy', type: 'string', nullable: true, description: 'who gave up on it' },
] as const satisfies readonly OutputField[]

/** A hosted site's extension jobs; `verb` says what an older one is too old to do. */
export async function remoteExtensionJobs(remote: HostedSite, verb: string) {
  const { client, discovery, environment } = await connectSite(remote)
  if (!(discovery.capabilities ?? []).includes('extension-jobs'))
    throw new CliError('refused', `This site needs a newer crombolo to ${verb}.`, {
      hint: `${discovery.name} has to be upgraded first.`,
    })
  const base = `environments/${needEnvironment(environment, discovery)}/extension-jobs`
  return {
    list: async () => (await client.json<{ items: ExtensionJobView[] }>(base)).items,
    giveUp: (name: string) =>
      client.json<{ ok: boolean; message: string; job?: ExtensionJobView }>(
        `${base}/${encodeURIComponent(name)}/give-up`,
        { method: 'POST' },
      ),
  }
}

const DOING = { install: 'Installing', upgrade: 'Upgrading', remove: 'Removing' } as const
const DONE = { install: 'installed', upgrade: 'upgraded', remove: 'removed' } as const

const clock = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`

/** One job in a line. Pure. */
export function extensionJobLine(job: ExtensionJobView): string {
  const what = `${job.packageName}@${job.version}`
  const since = `${job.askedBy}, ${clock(job.askedAt)}`
  if (job.state === 'working') {
    const now = job.silentSince ? `no answer since ${clock(job.silentSince)}` : job.message
    return `${what}  ${DOING[job.kind].toLowerCase()}${now ? `: ${now}` : ''}  (${since})`
  }
  return `${what}  ${endedWords(job)}${job.reasons.length > 0 ? `: ${job.reasons.join('; ')}` : ''}  (${since})`
}

function endedWords(job: ExtensionJobView): string {
  if (job.state === 'done') return DONE[job.kind]
  if (job.state === 'refused') return 'refused'
  if (job.state === 'given-up') return `given up by ${job.endedBy ?? job.askedBy}`
  if (job.restarting) return `${DONE[job.kind]}, not restarted`
  return job.state === 'not-started' ? 'not started' : `not ${DONE[job.kind]}`
}

/** The site is restarting, or something before it says so. */
const passing = (error: unknown): boolean =>
  error instanceof RemoteError
    ? [408, 429, 502, 503, 504].includes(error.problem.status)
    : error instanceof TypeError ||
      (error instanceof Error &&
        /ConnectionRefused|ConnectionClosed|ECONN|FailedToOpenSocket|TimeoutError/.test(
          `${error.name} ${(error as { code?: string }).code ?? ''}`,
        ))

/** Follows a job to its end, through the site's own restart; past the limit it is left to go on. */
export async function followExtensionJob(
  io: Io & { progress(line: string): void },
  site: HostedSite,
  started: ExtensionJobView,
  timeout: number,
): Promise<ExtensionJobView> {
  const deadline = Date.now() + timeout * 1000
  let job = started
  let said = ''
  let jobs: Awaited<ReturnType<typeof remoteExtensionJobs>> | undefined
  while (job.state === 'working') {
    const line = `  ${extensionJobLine(job)}`
    if (line !== said) io.progress(line)
    said = line
    const left = deadline - Date.now()
    if (left <= 0)
      throw new CliError('timeout', `${DOING[job.kind]} ${job.name} has not ended yet.`, {
        hint: `It goes on there. See it with \`crombolo extension jobs${profileArg(site)}\`.`,
      })
    await Bun.sleep(Math.min(EVERY_MS, left))
    try {
      jobs ??= await remoteExtensionJobs(site, 'say how an install went')
      const found = (await jobs.list()).find((one) => one.job === started.job)
      if (!found)
        throw new CliError('not_found', `${site.name} no longer lists how this ended.`, {
          hint: `Another change to ${job.name} came after it.`,
        })
      job = found
    } catch (error) {
      if (!passing(error)) throw error
    }
  }
  if (job.state !== 'done')
    throw new CliError('refused', `${job.name}: ${endedWords(job)}.`, {
      ...(job.reasons.length > 0 ? { details: job.reasons } : {}),
    })
  io.say(
    `  ${job.kind === 'remove' && job.message ? job.message : `${job.name} ${job.version} is ${DONE[job.kind]}.`}`,
  )
  if (job.kind !== 'remove' && job.message) io.say(`  ${job.message}`)
  return job
}
