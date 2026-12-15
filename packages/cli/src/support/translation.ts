/**
 * Translation from the command line (story 585): where it is asked for, what a job's output
 * declares, and how one prints. Each goes through the routes the Translations screen uses.
 */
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
}

export interface JobDetail extends Omit<Job, 'items'> {
  items: Array<{
    kind: 'page' | 'dictionary'
    key: string
    name: string
    texts: number
    returned: number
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
    description: 'where what came back is reviewed and merged',
    fields: named,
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

export const jobLine = (job: Job | JobDetail): string =>
  `  ${job.id}  ${job.name}  ${STATES[job.state]}${job.state === 'review' && job.workspace ? ` in the workspace "${job.workspace.name}"` : ''}`

export function jobLines(job: JobDetail): string[] {
  return [
    jobLine(job),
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
