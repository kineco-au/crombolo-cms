/**
 * Translation from the command line (story 585): where it is asked for, what a job's output
 * declares, and how one prints. Each goes through the routes the Translations screen uses.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'
import { whereField } from './site-flags.ts'
import type { WorkSite } from './work-site.ts'

export interface Job {
  id: string
  name: string
  source: string
  language: string
  languageName: string
  state: 'sent' | 'review' | 'done' | 'cancelled'
  sentBy: { key: string; name: string }
  sentAt: string
  closedAt: string | null
  workspace: { key: string; name: string } | null
  items: Array<{ kind: 'page' | 'dictionary'; key: string; name: string }>
  /** Story 600: where a job sent to a service stands with it; null for a file's. */
  service?: ServiceState | null
  /** Story 600: who, beside its sender, are members of its workspace from the start. */
  sharedWith?: Array<{ kind: 'user' | 'group'; key: string; name: string }>
  returnedAt?: string | null
}

export interface ServiceState {
  name: string
  says: string
  tries: number
  nextTry: string | null
  failingSince: string | null
  stopped: string | null
}

export interface JobDetail extends Omit<Job, 'items'> {
  items: Array<{
    kind: 'page' | 'dictionary'
    key: string
    name: string
    texts: number
    returned: number
    mayPreview: boolean
    sourceChanged: boolean
    problems: Array<{ label: string; says: string }>
  }>
}

export interface PageStatus {
  page: { key: string; name: string }
  source: string
  maySend: boolean
  mayMark: boolean
  languages: Array<{
    language: string
    name: string
    state: 'current' | 'behind' | 'none'
    exists: boolean
    source: string
    behind: Array<{ label: string; change: 'new' | 'changed' }>
    job: { id: string; name: string; sourceChanged: boolean } | null
    mayEdit: boolean
  }>
}

const named = [
  { name: 'key', type: 'string' },
  { name: 'name', type: 'string' },
] as const

const aboutJob = [
  { name: 'id', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'source', type: 'string', description: 'the language it is translated from' },
  { name: 'language', type: 'string', description: 'the language it is translated into' },
  { name: 'languageName', type: 'string' },
  { name: 'state', type: 'string', description: '`sent`, `review`, `done` or `cancelled`' },
  { name: 'sentBy', type: 'object', fields: named },
  { name: 'sentAt', type: 'string' },
  { name: 'closedAt', type: 'string', nullable: true },
  {
    name: 'workspace',
    type: 'object',
    nullable: true,
    description: 'where what came back is reviewed and published',
    fields: named,
  },
  {
    name: 'service',
    type: 'object',
    nullable: true,
    description: 'where a job sent to the translation service stands; null for a file',
    fields: [
      { name: 'name', type: 'string', description: 'the service' },
      { name: 'says', type: 'string', description: 'why it waits' },
      { name: 'tries', type: 'integer' },
      { name: 'nextTry', type: 'string', nullable: true },
      {
        name: 'failingSince',
        type: 'string',
        nullable: true,
        description: 'since when every try has failed',
      },
      {
        name: 'stopped',
        type: 'string',
        nullable: true,
        description: 'when it stopped being tried, after failing for a day',
      },
    ],
  },
  {
    name: 'sharedWith',
    type: 'array',
    optional: true,
    description: 'the people and user groups its workspace is shared with from the start',
    items: {
      type: 'object',
      fields: [{ name: 'kind', type: 'string', description: '`user` or `group`' }, ...named],
    },
  },
  {
    name: 'returnedAt',
    type: 'string',
    nullable: true,
    optional: true,
    description: 'when its translation last came back to review',
  },
] as const

/** A job in a list, as a command's output declares it. */
export const jobFields = [
  ...aboutJob,
  {
    name: 'items',
    type: 'array',
    items: {
      type: 'object',
      fields: [{ name: 'kind', type: 'string', description: '`page` or `dictionary`' }, ...named],
    },
  },
] as const

/** A job on its own, with what came back for each item. */
export const jobDetailFields = [
  ...aboutJob,
  {
    name: 'items',
    type: 'array',
    items: {
      type: 'object',
      fields: [
        { name: 'kind', type: 'string', description: '`page` or `dictionary`' },
        ...named,
        { name: 'texts', type: 'integer', description: 'how many texts were sent' },
        { name: 'returned', type: 'integer', description: 'how many came back and were taken' },
        { name: 'mayPreview', type: 'boolean', description: 'whether you may preview this page' },
        {
          name: 'sourceChanged',
          type: 'boolean',
          description: 'whether the source was changed since it was sent',
        },
        {
          name: 'problems',
          type: 'array',
          description: 'each text not taken, and what is wrong with one that was',
          items: {
            type: 'object',
            fields: [
              { name: 'label', type: 'string' },
              { name: 'says', type: 'string' },
            ],
          },
        },
      ],
    },
  },
] as const

export const statusFields = [
  whereField,
  { name: 'page', type: 'object', fields: named },
  { name: 'source', type: 'string', description: 'the language it is translated from' },
  { name: 'maySend', type: 'boolean', description: 'whether this site takes translation jobs' },
  {
    name: 'mayMark',
    type: 'boolean',
    description: 'whether a language can be marked up to date here',
  },
  {
    name: 'languages',
    type: 'array',
    items: {
      type: 'object',
      fields: [
        { name: 'language', type: 'string' },
        { name: 'name', type: 'string' },
        {
          name: 'state',
          type: 'string',
          description: '`current`, `behind`, or `none` where no translation of it is recorded',
        },
        { name: 'exists', type: 'boolean', description: 'whether the page is in this language' },
        { name: 'source', type: 'string' },
        {
          name: 'behind',
          type: 'array',
          items: {
            type: 'object',
            fields: [
              { name: 'label', type: 'string' },
              { name: 'change', type: 'string', description: '`new` or `changed`' },
            ],
          },
        },
        {
          name: 'job',
          type: 'object',
          nullable: true,
          description: 'the job it is out with',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'name', type: 'string' },
            {
              name: 'sourceChanged',
              type: 'boolean',
              description: 'whether the source was changed since it was sent',
            },
          ],
        },
        { name: 'mayEdit', type: 'boolean' },
      ],
    },
  },
] as const

export const translationFlags = { ...profileFlags }

/** Story 640: a job named by its id, or by a page and the language it is translated into. */
const JOB = 'the job: its id, or a page (a path or a uuid) with --to'
export const jobArg = () => Args.string({ required: true, description: JOB })
export const optionalJobArg = () => Args.string({ description: JOB })

export const jobFlags = {
  to: Flags.string({
    summary: 'the language of the job, when it is named by its page',
    helpValue: '<iso>',
  }),
}

const NAMED = 'translation-named'

const looksLikeId = (job: string) => /^[0-9a-f-]{36}$/i.test(job)

/** The job named: by its id, or the one open job for a page in a language. */
export async function jobNamed(
  site: WorkSite,
  job: string,
  to: string | undefined,
): Promise<{ id: string; detail?: JobDetail }> {
  if (!to) {
    if (!looksLikeId(job))
      throw new CliError('usage', `Name the job by its id, or say its language with --to.`, {
        hint: `\`--to <iso>\` names the job for the page ${job} in that language.`,
      })
    return { id: job }
  }
  if (!site.offers(NAMED))
    throw new CliError('refused', 'This site needs a newer crombolo to name a job by its page.', {
      hint: 'Name the job by its id, from `crombolo translation list`.',
    })
  const detail = await site.json<JobDetail>(
    'GET',
    `translation/job?page=${encodeURIComponent(job)}&language=${encodeURIComponent(to)}`,
  )
  return { id: detail.id, detail }
}

/** Takes a file back into the job it names, the site reading which from the file. */
export async function takeFile(site: WorkSite, file: string): Promise<JobDetail> {
  if (!site.offers(NAMED))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to read the job from the file.',
      {
        hint: 'Name the job before the file.',
      },
    )
  return site.json<JobDetail>('POST', 'translation/file', { file })
}

/** Writes a job's XLIFF file; says and answers where. */
export async function writeJobFile(
  io: Io,
  site: WorkSite,
  id: string,
  out: string,
): Promise<string> {
  const [{ jsonOf }, { here }] = await Promise.all([
    import('./work-site.ts'),
    import('./describe.ts'),
  ])
  const answer = await site.call('GET', `translation/jobs/${encodeURIComponent(id)}/file`)
  if (!answer.ok) await jsonOf(answer)
  await mkdir(dirname(resolve(out)), { recursive: true })
  await writeFile(out, await answer.text())
  io.say(`  wrote    ${here(out)}`)
  return here(out)
}

/** Runs `work` on the site, as the person signed in. */
export async function onTranslation<T extends object>(
  io: Io,
  flags: { profile?: string; env?: string },
  work: (site: WorkSite) => Promise<T>,
): Promise<{ where: string } & T> {
  // Loaded as the command runs, so declaring one loads no site package.
  const { workSite } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('translation'))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to translate from the command line.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const where = site.where()
    io.say(`  ${where}`)
    return { where, ...(await work(site)) }
  } finally {
    await site.close()
  }
}

const STATES = {
  sent: 'waiting for its translation',
  review: 'in review',
  done: 'done',
  cancelled: 'cancelled',
} as const

function stateOf(job: Job | JobDetail): string {
  const service = job.service
  if ((job.state === 'review' || job.state === 'done') && service)
    return `${STATES[job.state]}, from ${service.name}`
  if (job.state !== 'sent' || !service) return STATES[job.state]
  const says = service.says === `Waiting for ${service.name}.` ? '' : `: ${service.says}`
  const next =
    !service.stopped && service.nextTry && service.tries > 0
      ? ` Tried ${service.tries} time(s); next at ${service.nextTry}.`
      : ''
  return `waiting for ${service.name}${says}${next}`
}

export const jobLine = (job: Job | JobDetail): string =>
  `  ${job.id}  ${job.name}  ${stateOf(job)}${job.state === 'review' && job.workspace ? ` in the workspace "${job.workspace.name}"` : ''}`

/** Story 600: what a site offers of a translation service, or the refusal when it is older. */
export function needsService(site: WorkSite, to = 'send to a translation service'): void {
  if (!site.offers('translation-service'))
    throw new CliError('refused', `This site needs a newer crombolo to ${to}.`, {
      hint: `${site.site} has to be upgraded first.`,
    })
}

/** Whom a job is shared with, in words. */
export const sharedLine = (job: Job | JobDetail): string[] =>
  job.sharedWith?.length
    ? [
        `    shared with ${job.sharedWith.map((s) => (s.kind === 'group' ? `${s.name} (group)` : s.name)).join(', ')}`,
      ]
    : []

export function jobLines(job: JobDetail): string[] {
  return [
    jobLine(job),
    ...sharedLine(job),
    ...job.items.flatMap((item) => [
      `    ${item.name}: ${item.texts} text(s)${job.state === 'review' || job.state === 'done' ? `, ${item.returned} taken` : ''}${item.sourceChanged ? ', its source has changed since' : ''}`,
      ...item.problems.map((p) => `      ${p.label}: ${p.says}`),
    ]),
  ]
}

const LANGUAGE_STATES = { current: 'up to date', behind: 'behind', none: 'not translated' } as const

export function statusLines(status: PageStatus): string[] {
  if (status.languages.length === 0) return ['  The page is the same in every language.']
  return status.languages.flatMap((l) => [
    `  ${l.language}  ${l.state === 'none' && l.exists ? 'not recorded as a translation' : LANGUAGE_STATES[l.state]}${l.job ? `, out in "${l.job.name}"${l.job.sourceChanged ? ', its source has changed since' : ''}` : ''}`,
    ...l.behind.map((b) => `    ${b.label} (${b.change})`),
  ])
}
