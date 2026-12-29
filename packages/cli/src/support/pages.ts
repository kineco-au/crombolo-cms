/**
 * Pages written from the command line (story 253): what the commands take and say. The work is
 * done by `@crombolo/server/content-commands`, as it is on a hosted site.
 */
import { readFileSync } from 'node:fs'
import { normaliseUuid } from '@crombolo/core'
import { looksLikeKey, type NameTaken, nameTakenWords } from '@crombolo/data'
import type { ShownValue } from '@crombolo/server'
import {
  type PageSite,
  type Sets,
  withPages as withPagesAsked,
} from '@crombolo/server/content-commands'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { acceptFlag } from './accept.ts'
import { commandActor } from './acting.ts'
import { type AskedFlags, askedHere } from './asked.ts'
import { shownValue } from './describe.ts'
import {
  heldIn,
  reasonFlag,
  skipApprovalFlag,
  withoutApprovalFlag,
  workspaceFlag,
} from './in-workspace.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'

export {
  type FoundPage,
  findPage,
  type PageSite,
  pagePath,
  refusedPage,
} from '@crombolo/server/content-commands'

/** This folder's pages, in the workspace named, for one command. */
export const withPages = <T>(
  work: (site: PageSite) => Promise<T>,
  options: AskedFlags & { reading?: boolean } = {},
): Promise<T> => withPagesAsked(askedHere(options), work, { reading: options.reading })

/** The person at this command line, under the rules a back office save follows. */
export const pageActor = () => commandActor()

/** `alias=value` pairs, and `alias=file` pairs read from the file. */
export function setsOf(sets: readonly string[] = [], files: readonly string[] = []): Sets {
  const split = (pair: string, flag: string): [string, string] => {
    const at = pair.indexOf('=')
    if (at <= 0)
      throw new CliError('usage', `${flag} takes <property>=<value>: "${pair}" has no "=".`)
    return [pair.slice(0, at).trim(), pair.slice(at + 1)]
  }
  return [
    ...sets.map((pair) => split(pair, '--set')),
    ...files.map((pair) => {
      const [alias, file] = split(pair, '--set-file')
      try {
        return [alias, readFileSync(file, 'utf8')] as [string, string]
      } catch {
        throw new CliError('not_found', `--set-file: there is no file "${file}".`)
      }
    }),
  ]
}

/** The names a page took for want of those asked for. */
export function sayNamed(io: Io, named: readonly NameTaken[]): void {
  for (const taken of named) io.say(`  ${nameTakenWords(taken)}`)
}

/** The languages something was published in; nothing for one the same in each. */
export const inLanguages = (cultures: readonly string[] = []): string =>
  cultures.length > 0 ? ` in ${cultures.join(', ')}` : ''

export const culturesField = {
  name: 'cultures',
  type: 'array',
  items: { type: 'string' },
  description: 'the languages published; empty for one that is the same in every language',
} as const

/** A draft saved in Main. */
const DRAFT_HERE = '\nA draft: `crombolo content publish` takes it live.'

/** What a page saved is now: live, a draft, or in a workspace waiting for its merge. */
export function saySaved(
  io: Io,
  workspace: string | null,
  published: boolean,
  cultures: readonly string[] = [],
): void {
  if (published) io.say(`  published${inLanguages(cultures)}`)
  if (workspace !== null) io.say(heldIn({ name: workspace }))
  else if (!published) io.say(DRAFT_HERE)
}

/** The flags every command that writes a page takes. */
export const pageFlags = {
  accept: acceptFlag,
  set: Flags.string({
    summary: 'a value, in the shorthand content files use; JSON for a toggle, number or list',
    helpValue: '<property>=<value>',
    multiple: true,
  }),
  'set-file': Flags.string({
    summary: 'a value read from a file: Markdown for rich text, say',
    helpValue: '<property>=<file>',
    multiple: true,
  }),
  culture: Flags.string({
    summary: 'the language the values and name are in, for a page that varies by language',
    helpValue: '<iso>',
  }),
  publish: Flags.boolean({ summary: 'publish it too, as `content publish` would' }),
  'skip-approval': skipApprovalFlag,
  'without-approval': withoutApprovalFlag,
  reason: reasonFlag,
  'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
  workspace: workspaceFlag,
  ...profileFlags,
}

/** `--publish` on what is there already (story 862). */
export const publishFlag = Flags.boolean({
  summary: 'publish it too; with --culture, that language alone',
})

interface ShownBlock {
  type: string
  alias?: string
  key: string
  values: Record<string, unknown>
}

const isBlocks = (value: unknown): value is ShownBlock[] =>
  Array.isArray(value) &&
  value.every((b) => typeof b === 'object' && b !== null && 'type' in b && 'key' in b)

/** What a value is of, as it is printed: `title (fr-FR, vip, production)`. */
export const valueLabel = (v: Omit<ShownValue, 'value'>): string => {
  const held = [v.culture, v.segment, v.environment].filter(Boolean)
  return `${v.property}${held.length > 0 ? ` (${held.join(', ')})` : ''}`
}

/** A page's values as `content show` prints them, each block with its alias, type and key. */
export function sayValues(io: Io, values: ReadonlyArray<ShownValue>): void {
  for (const v of values) {
    const label = valueLabel(v)
    if (isBlocks(v.value)) {
      io.say(`\n  ${label}`)
      for (const block of v.value) {
        io.say(`    ${block.alias ?? '(no alias)'}  ${block.type}  ${block.key}`)
        for (const [alias, value] of Object.entries(block.values))
          io.say(`      ${alias.padEnd(20)} ${shownValue(value)}`)
      }
    } else io.say(`  ${label.padEnd(22)} ${shownValue(v.value)}`)
  }
}

/** A key that looks like one, or undefined. */
export const keyIn = (ref: string) => (looksLikeKey(ref) ? normaliseUuid(ref) : undefined)
