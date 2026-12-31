/**
 * The site a content command changes (story 831): this folder's, or with `--profile` a hosted
 * one. Either way the same operations answer, those of `@crombolo/server/content-commands`,
 * reached over the remote protocol on a hosted site. docs/remote-protocol.md, "Changing content".
 */
import { WITHOUT_APPROVAL_HEADER, WITHOUT_APPROVAL_REASON_HEADER } from '@crombolo/content'
import type { AppAlias } from '@crombolo/core'
import { looksLikeKey } from '@crombolo/data'
import { refusalIn } from '@crombolo/server'
import * as shared from '@crombolo/server/content-commands'
import type { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import { hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { commandActor } from './acting.ts'
import { type AskedFlags, askedHere } from './asked.ts'
import { namedCommand, needsSection } from './gate.ts'
import { placeInBody } from './hosted-workspace.ts'
import { hostedRefusal } from './refusals.ts'
import { hostedWorkSite, isCutOff, sameSite, type WorkSite } from './work-site.ts'

const OPERATIONS = {
  newContent: shared.newContent,
  updateContent: shared.updateContent,
  plannedUpdate: shared.plannedUpdate,
  copyContent: shared.copyContent,
  moveContent: shared.moveContent,
  deleteContent: shared.deleteContent,
  sortContent: shared.sortContent,
  publishContent: shared.publishContent,
  bringBack: shared.bringBack,
  unscheduleContent: shared.unscheduleContent,
  addBlock: shared.addBlock,
  moveBlock: shared.moveBlock,
  removeBlock: shared.removeBlock,
  updateBlock: shared.updateBlock,
  showMenu: shared.showMenu,
  addMenuItem: shared.addMenuItem,
  moveMenuItem: shared.moveMenuItem,
  removeMenuItem: shared.removeMenuItem,
  listBlueprints: shared.listBlueprints,
  blueprintNamed: shared.blueprintNamed,
  newBlueprint: shared.newBlueprint,
  removeBlueprint: shared.removeBlueprint,
  checkContent: (asked: shared.ContentAsked, _: object) => shared.checkContent(asked),
  repairContent: shared.repairContent,
  moveMedia: shared.moveMedia,
  deleteMedia: shared.deleteMedia,
  listDictionary: shared.listDictionary,
  exportDictionary: shared.exportDictionary,
  setDictionaryItem: shared.setDictionaryItem,
  renameDictionaryItem: shared.renameDictionaryItem,
  moveDictionaryItem: shared.moveDictionaryItem,
  removeDictionaryItem: shared.removeDictionaryItem,
  importDictionary: shared.importDictionary,
  planEmptyBin: shared.planEmptyBin,
  emptyBin: shared.emptyBin,
}

type Operations = typeof OPERATIONS
type Name = keyof Operations
type Input<K extends Name> = Parameters<Operations[K]>[1]
type Done<K extends Name> = Awaited<ReturnType<Operations[K]>>

/** Each operation, with whom it is asked as and where already said. */
export type ContentOperations = {
  [K in Name]: (input: Input<K>) => Promise<Done<K>>
}

/** One request of a hosted site, and what is done where its connection closes first. */
export interface Asked {
  method: string
  path: string
  body?: object
  headers?: Record<string, string>
  /** Whether asking twice comes to what asking once does. */
  again: boolean
  /** Whether it changes nothing, so nothing is left to look for. */
  nothing: boolean
  /** The command that shows whether it went in; undefined for a Library item, which none does. */
  look?: string
  /** What it made is kept under. */
  key?: string
}

export interface HostedContent {
  site: WorkSite
  /** The site's answer, asked for again once where its connection closed and that is safe. */
  send(asked: Asked): Promise<Response>
  /** Refused where the site has not this. */
  needs(capability: string): void
  /** The answer, or the refusal as the command's own. */
  read<T>(answer: Response): Promise<T>
}

export interface ContentSite extends ContentOperations {
  /** The hosted site it is; undefined for this folder's. */
  hosted?: HostedContent
  /** The same site, in this workspace; Main for none. */
  in(workspace: string | undefined): ContentOperations
}

/** How a hosted site is asked for an operation. */
interface Route<I> {
  capability: string
  method?: 'GET' | 'DELETE'
  path: string | ((input: I) => string)
  /** Whether asking twice comes to what asking once does; a read's always. */
  again?: (input: I) => boolean
  /** The command that shows whether a change went in. */
  look?: (input: I) => string | undefined
}

export const quoted = (word: string) => (/^[\w./:@-]+$/.test(word) ? word : `"${word}"`)
const always = () => true
/** A path may name nothing, or another, once the change is made; a key is the same for good. */
const byKeys = ({ refs }: { refs: readonly string[] }) => refs.every(looksLikeKey)
const pageShown = (ref: string) =>
  shared.libraryPath(ref) === undefined ? `content show ${quoted(ref)}` : undefined
const LISTED = 'content find'

const query = (path: string, asked: Record<string, string | undefined>) => {
  const given = Object.entries(asked).filter((one): one is [string, string] => one[1] !== undefined)
  return given.length > 0 ? `${path}?${new URLSearchParams(given)}` : path
}
const menuPath =
  (does: string) =>
  ({ menu }: { menu: string }) =>
    `menus/${encodeURIComponent(menu)}${does}`
const menuLook = ({ menu }: { menu: string }) => `content menu show ${quoted(menu)}`
const blockLook = ({ page }: { page: string }) => `content show ${quoted(page)}`
const DICTIONARY = { capability: 'dictionary', look: () => 'dictionary list' }

const ROUTES: { [K in Name]: Route<Input<K>> } = {
  newContent: {
    capability: 'content-changes',
    path: 'content-changes/new',
    again: ({ key }) => key !== undefined,
    look: ({ key, path }) => pageShown(path) && `content show ${key}`,
  },
  updateContent: {
    capability: 'content-changes',
    path: 'content-changes/update',
    again: ({ ref, name }) => name === undefined || looksLikeKey(ref),
    look: ({ ref }) => pageShown(ref),
  },
  plannedUpdate: {
    capability: 'content-changes',
    path: 'content-changes/plan-update',
    again: always,
  },
  copyContent: {
    capability: 'content-changes',
    path: 'content-changes/copy',
    again: ({ key }) => key !== undefined,
    look: ({ key, ref }) => pageShown(ref) && `content show ${key}`,
  },
  moveContent: {
    capability: 'content-changes',
    path: 'content-changes/move',
    again: byKeys,
    look: () => LISTED,
  },
  deleteContent: {
    capability: 'content-changes',
    path: 'content-changes/delete',
    again: byKeys,
    look: () => 'recycle-bin list',
  },
  sortContent: {
    capability: 'content-changes',
    path: 'content-changes/sort',
    again: always,
    look: () => LISTED,
  },
  publishContent: {
    capability: 'content-publish',
    path: ({ publishing }) => `content-changes/${publishing ? 'publish' : 'unpublish'}`,
    again: always,
    look: ({ ref }) => pageShown(ref),
  },
  bringBack: { capability: 'content-publish', path: 'content-changes/bring-back' },
  unscheduleContent: {
    capability: 'content-publish',
    path: 'content-changes/unschedule',
    again: always,
    look: ({ ref }) => pageShown(ref),
  },
  addBlock: {
    capability: 'content-blocks',
    path: 'content-blocks/add',
    again: ({ key }) => key !== undefined,
    look: blockLook,
  },
  moveBlock: {
    capability: 'content-blocks',
    path: 'content-blocks/move',
    again: always,
    look: blockLook,
  },
  removeBlock: { capability: 'content-blocks', path: 'content-blocks/remove', look: blockLook },
  updateBlock: {
    capability: 'content-blocks',
    path: 'content-blocks/update',
    again: ({ alias, block }) => alias === undefined || looksLikeKey(block),
    look: blockLook,
  },
  showMenu: { capability: 'content-menus', method: 'GET', path: menuPath('') },
  addMenuItem: {
    capability: 'content-menus',
    path: menuPath('/add'),
    again: ({ key }) => key !== undefined,
    look: menuLook,
  },
  moveMenuItem: {
    capability: 'content-menus',
    path: menuPath('/move'),
    again: ({ item }) => looksLikeKey(item),
    look: menuLook,
  },
  removeMenuItem: { capability: 'content-menus', path: menuPath('/remove'), look: menuLook },
  listBlueprints: {
    capability: 'content-blueprints',
    method: 'GET',
    path: ({ type }) => query('content-blueprints', { type }),
  },
  blueprintNamed: {
    capability: 'content-blueprints',
    method: 'GET',
    path: ({ name, type }) => query('content-blueprints', { type, name }),
  },
  newBlueprint: {
    capability: 'content-blueprints',
    path: 'content-blueprints',
    again: ({ key }) => key !== undefined,
    look: () => 'content blueprint list',
  },
  removeBlueprint: {
    capability: 'content-blueprints',
    method: 'DELETE',
    path: ({ key }) => `content-blueprints/${key}`,
    look: () => 'content blueprint list',
  },
  checkContent: { capability: 'content-check', method: 'GET', path: 'content-check' },
  repairContent: {
    capability: 'content-repair',
    path: 'content-check/repair',
    again: always,
    look: () => 'content check',
  },
  moveMedia: {
    capability: 'media-changes',
    path: 'media-changes/move',
    again: byKeys,
    look: () => 'media find',
  },
  deleteMedia: {
    capability: 'media-changes',
    path: 'media-changes/delete',
    again: byKeys,
    look: () => 'recycle-bin list',
  },
  listDictionary: {
    ...DICTIONARY,
    method: 'GET',
    path: ({ missing }) => query('dictionary-items', { missing }),
  },
  exportDictionary: {
    ...DICTIONARY,
    method: 'GET',
    path: ({ item }) => query('dictionary-items/export', { item }),
  },
  setDictionaryItem: { ...DICTIONARY, path: 'dictionary-items/set', again: always },
  renameDictionaryItem: { ...DICTIONARY, path: 'dictionary-items/rename' },
  moveDictionaryItem: { ...DICTIONARY, path: 'dictionary-items/move', again: always },
  removeDictionaryItem: { ...DICTIONARY, path: 'dictionary-items/remove' },
  importDictionary: { ...DICTIONARY, path: 'dictionary-items/import', again: always },
  planEmptyBin: {
    capability: 'recycle-bin-empty',
    path: 'recycle-bin/plan-empty',
    again: always,
  },
  emptyBin: {
    capability: 'recycle-bin-empty',
    path: 'recycle-bin/empty',
    again: always,
    look: () => 'recycle-bin list',
  },
}

/** What saves a page that is there, and publishes it with `publish` (story 862). */
const SAVES_AS_NAMED: ReadonlySet<Name> = new Set([
  'updateContent',
  'addBlock',
  'moveBlock',
  'removeBlock',
  'updateBlock',
])

/** What a site takes in a workspace since it opens one only when asked (story 1120). */
const WORKSPACE_LATER: ReadonlySet<string> = new Set(['content-menus', 'content-blueprints'])

/** A request with no body, made in its place. */
const placed = (path: string, place: { workspace?: string; new?: true }): string =>
  place.workspace === undefined
    ? path
    : `${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams({
        workspace: place.workspace,
        ...(place.new ? { new: 'true' } : {}),
      })}`

/** The content operations on the site the flags name. */
export async function contentSite(
  command: BaseCommand,
  flags: AskedFlags & ProfileFlagValues = {},
): Promise<ContentSite> {
  const chosen = hostedOrHere(flags)
  if (chosen) {
    const { at, ...hosted } = await hostedAt(command, chosen, flags)
    return { ...at(flags.workspace), in: at, hosted }
  }
  const here = (workspace: string | undefined) => {
    const asked = askedHere({ ...flags, workspace })
    return operationsBy((name) => (input) => OPERATIONS[name](asked, input as never))
  }
  return { ...here(flags.workspace), in: here }
}

function operationsBy(ask: (name: Name) => (input: object) => Promise<unknown>): ContentOperations {
  return Object.fromEntries(
    (Object.keys(OPERATIONS) as Name[]).map((name) => [name, ask(name)]),
  ) as unknown as ContentOperations
}

/** What says to go past the workflows covering a page. */
const approvalHeaders = (flags: AskedFlags): Record<string, string> => ({
  ...(flags['without-approval'] ? { [WITHOUT_APPROVAL_HEADER]: 'true' } : {}),
  ...(flags.reason !== undefined
    ? { [WITHOUT_APPROVAL_REASON_HEADER]: encodeURIComponent(flags.reason) }
    : {}),
})

/** What a hosted site refused, thrown as the same operation throws it in a site's folder. */
async function thrownBy(command: BaseCommand, response: Response): Promise<never> {
  const problem = (await response
    .clone()
    .json()
    .catch(() => undefined)) as { code?: unknown } | undefined
  const declared = command.constructor as typeof BaseCommand
  if (problem?.code === 'needs-section')
    throw needsSection(
      namedCommand(declared, command.id),
      [declared.section ?? []].flat() as AppAlias[],
    )
  throw refusalIn(problem) ?? (await hostedRefusal(response))
}

async function hostedAt(
  command: BaseCommand,
  chosen: Parameters<typeof hostedWorkSite>[0],
  flags: AskedFlags & ProfileFlagValues,
): Promise<HostedContent & { at(workspace: string | undefined): ContentOperations }> {
  // Refused as they are in a site's folder, before anything is asked of the site.
  commandActor({
    skipApproval: flags['skip-approval'],
    withoutApproval: flags['without-approval'],
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
  })
  const site = await hostedWorkSite(chosen, flags)
  const headers = approvalHeaders(flags)

  async function send(asked: Asked): Promise<Response> {
    const once = async () => {
      try {
        const response = await site.call(asked.method, asked.path, asked.body, asked.headers)
        return isCutOff(response) ? undefined : response
      } catch (error) {
        if (isCutOff(error)) return undefined
        throw error
      }
    }
    let response = await once()
    if (!response && asked.again) {
      command.warning(
        `The connection to ${site.where()} closed before it answered, so it was asked again. This is its second answer.`,
      )
      response = await once()
    }
    if (response) return response
    const closed = `The connection to ${site.where()} closed before it answered.`
    if (asked.nothing) throw new CliError('timeout', `${closed} Nothing was changed.`)
    const key = asked.key === undefined ? '' : ` Its key is ${asked.key}.`
    throw new CliError('timeout', `${closed} The change may still be going in there.${key}`, {
      hint: asked.look
        ? `See whether it finished before trying again: crombolo ${asked.look}${sameSite(flags)}`
        : 'Look in its Library before trying again.',
    })
  }

  const needs = (capability: string) => {
    if (!site.offers(capability)) throw tooOld(site)
  }
  const needsLibraryEmptied = () => {
    if (site.offers('recycle-bin-empty-library')) return
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to empty the Library’s recycle bin, so nothing was deleted.',
      { hint: `Upgrade ${site.site}, or empty the others with --content and --media.` },
    )
  }
  const read = async <T>(answer: Response) =>
    answer.ok ? ((await answer.json()) as T) : await thrownBy(command, answer)

  const at = (workspace: string | undefined): ContentOperations => {
    const inIt = workspace !== undefined && workspace.trim().toLowerCase() !== 'main'
    async function ask(name: Name, input: object): Promise<unknown> {
      const route = ROUTES[name] as unknown as Route<object>
      needs(route.capability)
      const { culture, publish } = input as { culture?: string; publish?: boolean }
      // An older site publishes every language, whichever is named.
      if (SAVES_AS_NAMED.has(name) && publish && culture !== undefined)
        needs('content-one-language')
      if ((input as { kinds?: string[] }).kinds?.includes('library')) needsLibraryEmptied()
      if ((input as { permanently?: boolean }).permanently) needs('recycle-bin-permanently')
      const method = route.method ?? 'POST'
      const nothing =
        method === 'GET' ||
        name === 'planEmptyBin' ||
        name === 'plannedUpdate' ||
        (input as { dryRun?: boolean }).dryRun === true
      // A site from before 0.118.0 takes these in Main alone.
      if (inIt && WORKSPACE_LATER.has(route.capability)) needs('workspace-new')
      const place = await placeInBody(site, workspace, { nothing })
      const path = typeof route.path === 'string' ? route.path : route.path(input)
      const response = await send({
        method,
        path: method === 'POST' ? path : placed(path, place),
        ...(method === 'POST' ? { body: { ...input, ...place } } : {}),
        headers,
        nothing,
        again: nothing || route.again?.(input) === true,
        look: inIt ? `workspace status ${quoted(workspace)}` : route.look?.(input),
        key: (input as { key?: string }).key,
      })
      return read(response)
    }

    const all = operationsBy((name) => (input) => ask(name, input))
    /** With a key of its own, which it is asked for again by. */
    const keyed = <I extends object, T>(work: (input: I) => Promise<T>) => {
      return (input: I) => work({ key: crypto.randomUUID(), ...input })
    }
    return {
      ...all,
      copyContent: keyed(all.copyContent),
      addBlock: keyed(all.addBlock),
      addMenuItem: keyed(all.addMenuItem),
      newBlueprint: keyed(all.newBlueprint),
      // The key its path gives there, where nothing has it, as a page made in the site's folder has.
      async newContent(input) {
        if (input.dryRun) return all.newContent(input)
        const { key } = await all.newContent({ ...input, dryRun: true })
        return all.newContent({ ...input, key })
      },
    }
  }
  return { site, send, needs, read, at }
}

/** Refused before anything is asked of a site that has none of these routes. */
const tooOld = (site: WorkSite) =>
  new CliError('refused', 'This site needs a newer crombolo for this command.', {
    hint: `${site.site} has to be upgraded first.`,
  })
