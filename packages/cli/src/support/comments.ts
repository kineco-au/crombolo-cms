/**
 * Comments on a page from the command line (story 583): where they are asked for, who they
 * act as, and how a thread prints. Each goes through the routes the Comments panel uses.
 */
import { CliError } from '../errors.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'

interface Person {
  key: string
  name: string
}

/** Someone a comment mentions; an older site gives no handle. */
interface Mentioned extends Person {
  handle?: string | null
}

export interface Item {
  kind: string
  key: string
  name: string
}

export interface Thread {
  id: string
  /** Story 849: what it is on, and whether it is about its rejection; not from an older site. */
  item?: Item
  rejection?: boolean
  property: { alias: string; name: string } | null
  culture: string | null
  resolved: { by: Person | null; at: string } | null
  comments: Array<{
    id: string
    author: Person
    text: string
    at: string
    editedAt: string | null
    mentions: Mentioned[]
    unread?: boolean
  }>
}

const person = [
  { name: 'key', type: 'string' },
  { name: 'name', type: 'string' },
] as const

const mentioned = [
  ...person,
  { name: 'handle', type: 'string', nullable: true, optional: true },
] as const

/** Story 849: an item of a workspace, as its marks name it. */
export const itemFields = [
  { name: 'kind', type: 'string', description: 'page, media, library, types, settings or loss' },
  { name: 'key', type: 'string' },
  { name: 'name', type: 'string' },
] as const

/** A thread, as a command's output declares it. */
export const threadFields = [
  { name: 'id', type: 'string' },
  {
    name: 'item',
    type: 'object',
    optional: true,
    description: 'what it is on; none from an older site',
    fields: itemFields,
  },
  {
    name: 'rejection',
    type: 'boolean',
    optional: true,
    description: 'whether it is about the item’s rejection, which accepting the item resolves',
  },
  {
    name: 'property',
    type: 'object',
    nullable: true,
    description: 'null for the page itself',
    fields: [
      { name: 'alias', type: 'string' },
      { name: 'name', type: 'string' },
    ],
  },
  { name: 'culture', type: 'string', nullable: true },
  {
    name: 'resolved',
    type: 'object',
    nullable: true,
    description: 'who resolved it and when; null while it is open',
    fields: [
      { name: 'by', type: 'object', nullable: true, fields: person },
      { name: 'at', type: 'string' },
    ],
  },
  {
    name: 'comments',
    type: 'array',
    items: {
      type: 'object',
      fields: [
        { name: 'id', type: 'string' },
        { name: 'author', type: 'object', fields: person },
        { name: 'text', type: 'string' },
        { name: 'at', type: 'string' },
        { name: 'editedAt', type: 'string', nullable: true },
        { name: 'mentions', type: 'array', items: { type: 'object', fields: mentioned } },
        { name: 'unread', type: 'boolean', optional: true },
      ],
    },
  },
] as const

/** Runs `work` on the site as the person signed in, in the workspace named. */
export async function onComments<T>(
  io: Io,
  flags: { profile?: string; env?: string; workspace?: string },
  work: (ask: <A>(method: string, path: string, body?: unknown) => Promise<A>) => Promise<T>,
  capability = 'comments',
): Promise<T & { where: string }> {
  // Loaded as the command runs, so declaring one loads no site package.
  const { workSite, workspaceNamed, jsonOf } = await import('./work-site.ts')
  const site: WorkSite = await workSite(flags, { needsPerson: 'Comments are said by you.' })
  try {
    if (!site.offers(capability))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo for comments from the command line.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const chosen = flags.workspace ? await workspaceNamed(site, flags.workspace) : undefined
    const inOne = chosen && chosen.key !== 'main' ? chosen : undefined
    const where = site.where(inOne?.name)
    io.say(`  ${where}`)
    const { handlesIn } = await import('@crombolo/data')
    const result = await work(async (method, path, body) => {
      const { text = '', mentions = [] } = (body ?? {}) as { text?: string; mentions?: string[] }
      if (!site.offers('comment-handles')) {
        if (mentions.some((ref) => ref.startsWith('@')))
          throw new CliError(
            'refused',
            'This site needs a newer crombolo to find people by handle.',
            {
              hint: 'Give their e-mail address, sign-in name or key.',
            },
          )
        if (handlesIn(text).length > 0)
          io.say('  This site needs a newer crombolo for handles, so the text mentions nobody.')
      }
      return jsonOf(
        await site.call(method, path, body, inOne ? { 'crombolo-workspace': inOne.key } : {}),
      )
    })
    return { where, ...result }
  } finally {
    await site.close()
  }
}

const when = (at: string) => at.slice(0, 16).replace('T', ' ')

/** Story 675: the workspace a kept thread came in with. */
export interface PublishedView {
  id: string
  name: string
  at: string
  by: Person | null
}

/** The line above a published workspace's threads: its name, when, and who sent it. */
export const publishedLine = (merge: PublishedView) =>
  `  ${merge.name}, published ${when(merge.at)}${merge.by ? `, sent by ${merge.by.name}` : ''}`

/** A thread, its place first and then each comment; `named` says which item it is on. */
export function threadLines(thread: Thread, { named = false } = {}): string[] {
  const property = thread.property
    ? `${thread.property.name}${thread.culture ? ` (${thread.culture})` : ''}`
    : undefined
  const at = property ?? (thread.rejection ? 'Rejected' : 'The page')
  const place = named && thread.item ? `${thread.item.name}  ${at}` : at
  return [
    `  ${thread.id}  ${place}${thread.resolved ? '  resolved' : ''}`,
    ...thread.comments.map(
      (c) =>
        `    ${c.author.name}, ${when(c.at)}${c.editedAt ? ' (edited)' : ''}: ${c.text.replace(/\n/g, '\n      ')}  [${c.id}]`,
    ),
  ]
}
