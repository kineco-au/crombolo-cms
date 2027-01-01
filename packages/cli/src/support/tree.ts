/** What the `content` and `media` commands that move, copy, sort and delete take and say (story 165). */
import type { Db } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import {
  type Copied,
  type Moved,
  resolveItem as resolveItemFor,
  resolvePlace as resolvePlaceFor,
  type Selected,
  type Sorted,
  type TreeKind,
} from '@crombolo/server/content-commands'
import { Args } from '@oclif/core'
import { signedInPerson } from './acting.ts'
import { heldIn } from './in-workspace.ts'
import { saying } from './refusals.ts'
import { type Io, siteConfig } from './site.ts'

export { TOP } from '@crombolo/server/content-commands'

/** The node a path or key names, of those whoever is at this command line may open. */
export const resolveItem = (db: Db, kind: TreeKind, ref: string, workspace?: number) =>
  resolveItemFor(db, signedInPerson(), kind, ref, workspace)
export const resolvePlace = (db: Db, kind: TreeKind, ref: string, workspace?: number) =>
  resolvePlaceFor(db, signedInPerson(), kind, ref, workspace)

const NOUN: Record<TreeKind, string> = { content: 'page', media: 'media item' }

const itemFields = [
  { name: 'key', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'changed', type: 'boolean' },
  { name: 'waits', type: 'boolean', optional: true, description: 'waiting for approval' },
] as const

export const selectionFields = [
  { name: 'items', type: 'array', items: { type: 'object', fields: itemFields } },
  { name: 'changed', type: 'boolean' },
] as const

/** The place an item is moved or copied to: null for the top level. */
export const placeField = {
  name: 'target',
  type: 'object',
  nullable: true,
  fields: [
    { name: 'key', type: 'string' },
    { name: 'name', type: 'string' },
  ],
} as const

export const itemsArg = (kind: TreeKind) =>
  Args.string({
    required: true,
    description: `the ${NOUN[kind]}: a path or a uuid; name more after it`,
  })

/** The site's database for one command, closed after it. */
export async function withSite<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}

/** The positional arguments as typed, flags left out: a command that takes many. */
export const positionals = (argv: readonly unknown[]): string[] =>
  argv.filter((arg): arg is string => typeof arg === 'string' && !arg.startsWith('-'))

/** Under an item, or the top level. */
const placeWords = (target: Moved['target'], top: string) => (target ? `under ${target.name}` : top)

const heldLine = (io: Io, { workspace, changed }: Pick<Selected, 'workspace' | 'changed'>) => {
  if (workspace !== null && changed) io.say(heldIn({ name: workspace }))
}

/** What a selection's command answers as JSON: a Library item's says nothing of a workspace. */
const selectionJson = ({ items, changed, library, workspace }: Selected) => ({
  items,
  changed,
  ...(library ? {} : { workspace }),
})

/** `content move` and `media move`. */
export async function sayMoved(io: Io, kind: TreeKind, dryRun: boolean, work: Promise<Moved>) {
  const whereOf = (done: Moved) =>
    placeWords(done.target, done.library ? 'to the top of the Library' : 'to the top level')
  const each = (done: Moved) => {
    for (const { name, changed } of done.items)
      io.say(
        `  ${changed ? (dryRun ? 'would move' : 'moved') : `already ${whereOf(done)}:`}  ${name}`,
      )
    for (const warning of done.warnings) io.say(`  ${warning}`)
  }
  const done = await saying(work, each, each)
  const noun = done.library ? 'Library item' : NOUN[kind]
  io.say(`\n${done.count} ${noun}(s) ${dryRun ? 'would be moved' : 'moved'} ${whereOf(done)}.`)
  heldLine(io, done)
  return { ...selectionJson(done), target: done.target }
}

/** `content delete` and `media delete`: to the recycle bin. */
export async function sayDeleted(io: Io, dryRun: boolean, work: Promise<Selected>) {
  const did = dryRun ? 'would move to the recycle bin' : 'moved to the recycle bin'
  const each = (done: Selected) => {
    for (const { name, changed, waits } of done.items)
      if (!waits) io.say(`  ${changed ? did : 'already in the recycle bin:'}  ${name}`)
    for (const warning of done.warnings) io.say(`  ${warning}`)
  }
  const done = await saying(work, each, each)
  heldLine(io, done)
  return selectionJson(done)
}

/** `content copy`. */
export async function sayCopied(
  io: Io,
  flags: { descendants: boolean; 'dry-run': boolean },
  work: Promise<Copied>,
) {
  const say = (done: Copied) => {
    const branch = flags.descendants && !done.library ? ' and the pages below it' : ''
    const top = done.library ? 'at the top of the Library' : 'at the top level'
    io.say(
      `  ${flags['dry-run'] ? 'would copy' : 'copied'}  ${done.name}${branch} ${placeWords(done.target, top)}`,
    )
  }
  const done = await saying(work, say, say)
  heldLine(io, done)
  const { library, workspace, ...copied } = done
  return library ? copied : { ...copied, workspace }
}

/** `content sort`. */
export async function saySorted(io: Io, dryRun: boolean, work: Promise<Sorted>) {
  const order = (done: Sorted) => {
    for (const [index, item] of done.order.entries()) io.say(`  ${index + 1}. ${item.name}`)
  }
  const { differs, ...done } = await saying(work, order, order)
  if (!differs) io.say('\nThey were already in that order.')
  else io.say(dryRun ? '\nWould be sorted in this order.' : '\nSorted.')
  heldLine(io, done)
  return done
}
