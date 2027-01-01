/**
 * The site's background jobs from the command line (story 359), as Settings →
 * Background jobs shows them: on this site's database through the core the
 * dashboard uses, or, with --profile, on a hosted site through the remote
 * protocol's routes. A retry and a drop are audited as the person signed in.
 */
import { connect } from '@crombolo/data'
import {
  type BackgroundJob,
  BackgroundJobError,
  bootstrapDatabase,
  CHANGE_JOBS,
  type ChangeJobShown,
  type DroppedJob,
  dropJob,
  JOB_PREFIX_LENGTH,
  JOB_STATE_WORDS,
  type JobPage,
  type JobQuery,
  jobOf,
  listJobs,
  retryJob,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { commandActorName } from '../operations/commands.ts'
import { type HostedSite, hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { RemoteError } from '../remote/client.ts'
import { commandActor } from './acting.ts'
import { connectSite, needEnvironment } from './remote.ts'
import { siteConfig } from './site.ts'
import { ago } from './undo.ts'

/** A background job, or a hosted site's making, publishing or undoing of a change (story 1257). */
export type ShownJob = Omit<BackgroundJob, 'state'> & {
  state: BackgroundJob['state'] | 'refused'
  /** What one that was made, published or undone left there. */
  change?: string | null
  workspace?: string | null
}

/** The states as the command line names them, the dashboard's words. */
export const STATE_FLAGS = {
  waiting: 'queued',
  running: 'running',
  failed: 'failed',
  done: 'succeeded',
} as const

export const stateFlag = Flags.string({
  summary: 'only the jobs in this state',
  options: Object.keys(STATE_FLAGS),
})

export interface JobSite {
  hosted: boolean
  /** A page of jobs, and, on a hosted site, since when nothing has been running them. */
  list(
    query: JobQuery,
  ): Promise<Omit<JobPage, 'items'> & { items: ShownJob[]; waitingSince: string | null }>
  show(id: string): Promise<ShownJob>
  retry(id: string): Promise<{ job: BackgroundJob; message: string }>
  drop(id: string): Promise<DroppedJob>
}

const refusal = (error: BackgroundJobError): CliError =>
  new CliError(error.kind, error.message, error.hint ? { hint: error.hint } : undefined)

/** Who a retry is made as: the signed-in person, or the command line. */
function retrier() {
  const actor = commandActor()
  return actor.kind === 'user'
    ? { key: actor.principal.id, name: actor.principal.name, source: 'cli' as const }
    : { name: commandActorName(), source: 'cli' as const }
}

/** Runs `work` on the site chosen: this one, a folder profile's, or a hosted one. */
export async function withJobs<T>(
  flags: ProfileFlagValues,
  work: (site: JobSite) => Promise<T>,
): Promise<T> {
  const hosted = hostedOrHere(flags)
  try {
    if (hosted) return await work(await hostedJobs(hosted))
    const { db } = await bootstrapDatabase(await siteConfig())
    try {
      return await work({
        hosted: false,
        list: async (query) => ({ ...(await listJobs(db, query)), waitingSince: null }),
        show: (id) => jobOf(db, id),
        retry: (id) => retryJob(db, id, retrier()),
        drop: (id) => dropJob(db, id, retrier()),
      })
    } finally {
      await db.close()
    }
  } catch (error) {
    throw error instanceof BackgroundJobError ? refusal(error) : error
  }
}

/**
 * Drops a job on the site chosen. Here the database is opened as it is: one waiting stops an
 * upgrade (story 751), so it is dropped before the upgrade's steps are run.
 */
export async function dropped(flags: ProfileFlagValues, id: string): Promise<DroppedJob> {
  if (hostedOrHere(flags)) return withJobs(flags, (site) => site.drop(id))
  const config = await siteConfig()
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    return await dropJob(db, id, retrier())
  } catch (error) {
    throw error instanceof BackgroundJobError ? refusal(error) : error
  } finally {
    await db.close()
  }
}

const CHANGE_JOB_NAMES = {
  stage: 'changes.stage',
  publish: 'changes.publish',
  undo: 'changes.undo',
} as const
const CHANGE_JOB_STATES = {
  running: 'running',
  done: 'succeeded',
  refused: 'refused',
  failed: 'failed',
} as const
const CHANGE_JOB_WORDS = {
  stage: 'Making a change',
  publish: 'Publishing a change',
  undo: 'Reverting a change',
} as const

/** Such a job in the fields of any other. Pure. */
export function changeJobAsJob(job: ChangeJobShown): ShownJob {
  const said = job.answer?.body as { message?: string; title?: string } | null | undefined
  return {
    id: job.id,
    owner: 'site',
    name: CHANGE_JOB_NAMES[job.kind],
    state: CHANGE_JOB_STATES[job.state],
    attempts: 1,
    maxAttempts: 1,
    nextAttemptAt: job.createdAt,
    progress: null,
    error:
      job.state === 'refused' || job.state === 'failed'
        ? (job.problem?.title ?? said?.message ?? said?.title ?? null)
        : null,
    queuedBy: job.requestedBy,
    createdAt: job.createdAt,
    finishedAt: null,
    change: job.change ?? null,
    workspace: job.workspace ?? null,
  }
}

async function hostedJobs(site: HostedSite): Promise<JobSite> {
  const { discovery, client, environment } = await connectSite(site)
  const offers = (capability: string) => discovery.capabilities?.includes(capability) ?? false
  const background = offers('background-jobs')
  const changes = offers(CHANGE_JOBS)
  if (!background && !changes)
    throw new CliError('refused', 'This site needs a newer crombolo to show its background jobs.', {
      hint: `${discovery.name} has to be upgraded first.`,
    })
  const at = `environments/${needEnvironment(environment, discovery)}`
  const env = `${at}/background-jobs`
  const named = (id: string) => {
    if (id.trim().length < JOB_PREFIX_LENGTH)
      throw new CliError(
        'usage',
        `A job is named by its id, or at least the first ${JOB_PREFIX_LENGTH} characters of it.`,
        { hint: 'crombolo jobs list gives each one.' },
      )
    return encodeURIComponent(id.trim())
  }
  /** What this person made, published and undid there as jobs, the newest first. */
  const own = async () =>
    changes ? (await client.json<{ items: ChangeJobShown[] }>(`${at}/changes/jobs`)).items : []
  const ownNamed = async (id: string) => {
    const wanted = decodeURIComponent(named(id)).toLowerCase()
    return (await own()).find((job) => job.id.startsWith(wanted))
  }
  /** One of a change's is neither run again nor dropped. */
  const refuseOwn = async (id: string, why: string) => {
    const job = await ownNamed(id)
    if (job) throw new CliError('refused', `${CHANGE_JOB_WORDS[job.kind]} ${why}`)
  }
  return {
    hosted: true,
    async list(query) {
      const skip = query.skip ?? 0
      const take = query.take ?? 50
      const mine = (query.owner && query.owner !== 'site' ? [] : await own())
        .map(changeJobAsJob)
        .filter((job) => !query.state || job.state === query.state)
      const first = mine.slice(skip, skip + take)
      const asked = new URLSearchParams()
      if (query.state) asked.set('state', query.state)
      if (query.owner) asked.set('owner', query.owner)
      asked.set('skip', String(Math.max(0, skip - mine.length)))
      asked.set('take', String(Math.max(1, take - first.length)))
      const rest = background
        ? await client
            .json<JobPage & { waitingSince: string | null }>(`${env}?${asked}`)
            .catch((error: unknown) => {
              // Whoever may not see the site's background jobs still sees their own.
              if (!(changes && error instanceof RemoteError && error.problem.status === 403))
                throw error
              return undefined
            })
        : undefined
      return {
        ...rest,
        items: [...first, ...(rest?.items ?? []).slice(0, take - first.length)],
        total: mine.length + (rest?.total ?? 0),
        waitingSince: rest?.waitingSince ?? null,
      }
    },
    async show(id) {
      const mine = await ownNamed(id)
      if (mine)
        return changeJobAsJob(await client.json<ChangeJobShown>(`${at}/changes/jobs/${mine.id}`))
      return client.json(`${env}/${named(id)}`)
    },
    async retry(id) {
      await refuseOwn(id, 'is not run again as a job. Ask for it again as you did.')
      return client.json(`${env}/${named(id)}/retry`, { method: 'POST' })
    },
    async drop(id) {
      await refuseOwn(id, 'cannot be dropped: it goes on, or it has ended.')
      if (!offers('background-job-drops'))
        throw new CliError('refused', 'This site needs a newer crombolo to drop a job.', {
          hint: `${discovery.name} has to be upgraded first.`,
        })
      return client.json(`${env}/${named(id)}/drop`, { method: 'POST' })
    },
  }
}

/** "The site", or the bundle's id, as the dashboard says whose a job is. */
export const ownerWord = (owner: string): string => (owner === 'site' ? 'The site' : owner)

export const stateWord = (job: Pick<ShownJob, 'state'>): string =>
  job.state === 'refused' ? 'Refused' : JOB_STATE_WORDS[job.state]

/** "40 of 100: species checked", or none. */
export function progressWords(job: Pick<BackgroundJob, 'progress'>): string | undefined {
  const p = job.progress
  if (!p) return undefined
  const count = p.total ? `${p.done} of ${p.total}` : `${p.done}`
  return p.note ? `${count}: ${p.note}` : count
}

/** "1a2b3c4d  queued 3 hours ago  The site  imports.run  Failed  tried 5 of 5". */
export function jobLine(job: ShownJob, now = Date.now()): string {
  const progress = job.state === 'running' ? progressWords(job) : undefined
  return [
    `  ${job.id.slice(0, JOB_PREFIX_LENGTH)}`,
    `queued ${ago(job.createdAt, now)}`.padEnd(24),
    ownerWord(job.owner).padEnd(16),
    job.name.padEnd(24),
    stateWord(job).padEnd(8),
    progress ?? `tried ${job.attempts} of ${job.maxAttempts}`,
  ].join('  ')
}

/** What `jobs show` says of a job, a line each. */
export function jobDetails(job: ShownJob, now = Date.now()): string[] {
  const progress = progressWords(job)
  return [
    `  ${job.name}  (${job.id})`,
    `  from      ${ownerWord(job.owner)}`,
    `  state     ${stateWord(job)}`,
    `  queued    ${job.createdAt} (${ago(job.createdAt, now)})${job.queuedBy ? ` by ${job.queuedBy}` : ''}`,
    `  tried     ${job.attempts} of ${job.maxAttempts}`,
    ...(job.state === 'queued' ? [`  next try  ${job.nextAttemptAt}`] : []),
    ...(progress ? [`  progress  ${progress}`] : []),
    ...(job.finishedAt ? [`  finished  ${job.finishedAt}`] : []),
    ...(job.change ? [`  change    ${job.change}`] : []),
    ...(job.workspace ? [`  workspace ${job.workspace}`] : []),
    ...(job.error ? ['  error', ...job.error.split('\n').map((line) => `    ${line}`)] : []),
  ]
}

/** What the dashboard warns of when nothing is running the jobs. */
export const WAITING_WARNING =
  "Background work is waiting: nothing is running it. Queued jobs, scheduled workspaces and notifications will go out once the site's background worker is running again."

export const jobFields = [
  { name: 'id', type: 'string' },
  { name: 'owner', type: 'string', description: '`site`, or the bundle’s id' },
  { name: 'name', type: 'string' },
  { name: 'state', type: 'string', enum: ['queued', 'running', 'succeeded', 'refused', 'failed'] },
  { name: 'attempts', type: 'integer' },
  { name: 'maxAttempts', type: 'integer' },
  { name: 'nextAttemptAt', type: 'string' },
  {
    name: 'progress',
    type: 'object',
    nullable: true,
    fields: [
      { name: 'done', type: 'integer' },
      { name: 'total', type: 'integer', nullable: true },
      { name: 'note', type: 'string', nullable: true },
    ],
  },
  { name: 'error', type: 'string', nullable: true },
  { name: 'queuedBy', type: 'string', nullable: true },
  { name: 'createdAt', type: 'string' },
  { name: 'finishedAt', type: 'string', nullable: true },
  {
    name: 'change',
    type: 'string',
    nullable: true,
    description: "of a change published or reverted on a hosted site, that change's id",
  },
  {
    name: 'workspace',
    type: 'string',
    nullable: true,
    description: 'of a change made there, the workspace it is in',
  },
] as const
