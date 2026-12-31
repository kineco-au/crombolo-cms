/**
 * Blueprints from the command line (story 358): a page's values saved as a starting point for
 * new pages of its type, through the blueprint port the back office's handlers use.
 */
import { type BlueprintPort, startOf } from '@crombolo/api-management/domain'
import { MAIN_MERGE_ONLY_WORDS, mayAt } from '@crombolo/content'
import {
  type ContentTypeAggregate,
  DocumentPermissions,
  hasPathAccess,
  normaliseUuid,
  ObjectTypes,
  type TreeItem,
} from '@crombolo/core'
import { followingState, looksLikeKey, NodeRepository } from '@crombolo/data'
import { createBlueprintPort } from '../adapters/blueprints.ts'
import { CommandRefusal } from '../command-refusal.ts'
import type { ContentAsked } from './asked.ts'
import { needSection } from './library.ts'
import { chosenKey, madeBefore, madeIn, makeOnce } from './made.ts'
import { findPage, type PageSite, withPages } from './pages.ts'
import { holdsSectionOf } from './reach.ts'

export interface BlueprintSite {
  site: PageSite
  port: BlueprintPort
  /** The port of the workspace asked for, opened if it was still to be; refused in Main. */
  written(): Promise<BlueprintPort>
}

export interface FoundBlueprint {
  key: string
  name: string
  contentTypeKey: string
  /** The folder it is in, by name, `Landing pages/Campaigns`; empty at the top. */
  folder: string
}

/** The site's database, its page operations and the blueprint port, for one command. */
export function withBlueprints<T>(
  asked: ContentAsked,
  work: (blueprints: BlueprintSite) => Promise<T>,
  options: { reading?: boolean } = {},
): Promise<T> {
  return withPages(
    asked,
    async (site) => {
      const nodeState = await followingState(site.db)
      const portIn = (workspace: number | undefined) =>
        createBlueprintPort(site.db, { nodeState, workspace })
      return work({
        site,
        port: portIn(site.workspace?.id),
        written: async () => {
          const workspace = await site.place.open()
          if (!workspace) throw new CommandRefusal('covered', MAIN_MERGE_ONLY_WORDS)
          return portIn(workspace.id)
        },
      })
    },
    options,
  )
}

const ALL = { skip: 0, take: 100_000 }

/** Every blueprint, in the order the Settings tree shows them, with the folder each is in. */
export async function allBlueprints(port: BlueprintPort): Promise<FoundBlueprint[]> {
  const found: FoundBlueprint[] = []
  const walk = async (items: TreeItem[], folder: string) => {
    for (const item of items) {
      if (item.isFolder) {
        const inside = folder ? `${folder}/${item.name}` : item.name
        await walk((await port.treeChildren(item.key, ALL)).items, inside)
      } else
        found.push({
          key: normaliseUuid(item.key),
          name: item.name,
          contentTypeKey: normaliseUuid(item.contentTypeKey ?? ''),
          folder,
        })
    }
  }
  await walk((await port.treeRoot(ALL)).items, '')
  return found
}

/**
 * The blueprint a key or a name gives: a name within `typeKey` when one is
 * given, else across every type. Refused, with their keys, when a name gives
 * more than one.
 */
export async function findBlueprint(
  port: BlueprintPort,
  ref: string,
  typeKey?: string,
): Promise<FoundBlueprint> {
  const all = await allBlueprints(port)
  if (looksLikeKey(ref)) {
    const byKey = all.find((b) => b.key === normaliseUuid(ref))
    if (byKey) return byKey
  }
  const named = typeKey
    ? (await port.forContentType(typeKey, ALL)).items.filter((b) => b.name === ref)
    : all.filter((b) => b.name === ref)
  const matches = named.flatMap((b) => all.filter((a) => a.key === normaliseUuid(b.key)))
  if (matches.length === 1) return matches[0] as FoundBlueprint
  if (matches.length === 0)
    throw new CommandRefusal(
      'not_found',
      `There is no blueprint called "${ref}".`,
      '`crombolo content blueprint list` lists them.',
    )
  throw new CommandRefusal(
    'refused',
    `${matches.length} blueprints are called "${ref}": name one by its key.`,
    undefined,
    { details: matches.map((b) => (b.folder ? `${b.key}  in ${b.folder}` : b.key)) },
  )
}

/** A page's place for a permission check: its ancestors' keys then its own, root first. */
async function chainOf(
  site: PageSite,
  key: string,
): Promise<{ chain: string[]; trashed: boolean }> {
  const nodes = new NodeRepository(site.db)
  const node = await nodes.byKey(key)
  if (!node) return { chain: [], trashed: false }
  const ids = node.path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)
  const byId = new Map((await nodes.byIds(ids)).map((row) => [row.id, row]))
  return {
    chain: ids.flatMap((id) => {
      const row = byId.get(id)
      return row && row.objectType === ObjectTypes.Document ? [row.key] : []
    }),
    trashed: node.trashed,
  }
}

/** The page type an alias or name gives; refused where there is none, or it is no page's. */
export async function pageTypeNamed(site: PageSite, named: string): Promise<ContentTypeAggregate> {
  const type = await site.lookup.typeOf('document', named)
  if (!type || type.isElement)
    throw new CommandRefusal(
      'not_found',
      `The site has no page type called "${named}".`,
      '`crombolo types list --kind content` lists them.',
    )
  return type
}

/** Whether a blueprint is in one of the folders whoever asks works in. */
async function holdsBlueprint(asked: ContentAsked, port: BlueprintPort, key: string) {
  if (!asked.person) return true
  const above = (await port.treeAncestors(key)).map((item) => normaliseUuid(item.key))
  return hasPathAccess(startOf(asked.person, 'blueprint'), [...above, key], false)
}

export interface BlueprintListed {
  key: string
  name: string
  /** Its type's alias. */
  type: string
  folder: string
}

/** `content blueprint list`: every blueprint, or those of one type. */
export const listBlueprints = (
  asked: ContentAsked,
  input: { type?: string },
): Promise<{ items: BlueprintListed[] }> =>
  withBlueprints(asked, (blueprints) => listed(asked, input, blueprints), { reading: true })

async function listed(
  asked: ContentAsked,
  input: { type?: string },
  { site, port }: BlueprintSite,
): Promise<{ items: BlueprintListed[] }> {
  let wanted: Set<string> | undefined
  if (input.type !== undefined) {
    const type = await pageTypeNamed(site, input.type)
    wanted = new Set(
      (await port.forContentType(type.key, ALL)).items.map((b) => normaliseUuid(b.key)),
    )
  }
  const aliases = new Map<string, string>()
  const items: BlueprintListed[] = []
  // Who makes pages may start one from any, as the back office offers them.
  const makesPages = holdsSectionOf(asked.person, false)
  for (const b of await allBlueprints(port)) {
    if (wanted && !wanted.has(b.key)) continue
    if (!makesPages && !(await holdsBlueprint(asked, port, b.key))) continue
    if (!aliases.has(b.contentTypeKey))
      aliases.set(
        b.contentTypeKey,
        (await site.lookup.typeByKey('document', b.contentTypeKey))?.alias ?? '',
      )
    items.push({
      key: b.key,
      name: b.name,
      type: aliases.get(b.contentTypeKey) ?? '',
      folder: b.folder,
    })
  }
  return { items }
}

export interface BlueprintMade {
  key: string
  name: string
  type: string
  /** The page's path. */
  from: string
  workspace: string | null
  /** Made by an earlier request with the same key. */
  again?: true
}

/** `content blueprint new`: a page's values saved as a blueprint of its type. */
export async function newBlueprint(
  asked: ContentAsked,
  input: { key?: string; name: string; from: string },
): Promise<BlueprintMade> {
  const name = input.name.trim()
  if (!name) throw new CommandRefusal('usage', 'Give the blueprint a name.')
  needSection(asked.person, false)
  return withBlueprints(asked, async ({ site, port, written }) => {
    const page = await findPage(site, input.from)
    if (asked.person) {
      const { chain, trashed } = await chainOf(site, page.doc.key)
      if (!mayAt(asked.person, [DocumentPermissions.Create], chain, trashed))
        throw new CommandRefusal('refused', 'You may not make a blueprint from this page.')
    }
    const { alias: type } = page.type
    const answer = { name, type, from: page.path, workspace: site.place.name }
    const key = input.key === undefined ? undefined : chosenKey(input.key)
    const taken = (await port.forContentType(page.type.key, ALL)).items
    const before = async (): Promise<BlueprintMade | undefined> => {
      if (key === undefined) return undefined
      const making = {
        objectType: ObjectTypes.DocumentBlueprint,
        contentTypeKey: page.type.key,
        parentKey: null,
        workspace: madeIn(site.place),
      }
      return (await madeBefore(site.db, asked.person, key, making))
        ? { key, ...answer, again: true }
        : undefined
    }
    if (taken.some((b) => b.name === name && normaliseUuid(b.key) !== key))
      throw new CommandRefusal(
        'refused',
        `Nothing was made: "${page.type.name}" already has a blueprint called "${name}".`,
        `\`crombolo content blueprint remove "${name}" --type ${page.type.alias}\` frees the name.`,
      )
    return makeOnce(before, async () => {
      const made = await (await written()).fromDocument(
        page.doc.key,
        { key: key ?? crypto.randomUUID(), name, parentKey: null },
        asked.principal,
      )
      if (!made.ok) throw new CommandRefusal('refused', `Nothing was made: ${made.reason}`)
      return { key: made.key, ...answer }
    })
  })
}

/** Refused where a blueprint is in none of the folders whoever asks works in. */
async function needBlueprint(asked: ContentAsked, port: BlueprintPort, key: string) {
  if (!(await holdsBlueprint(asked, port, key)))
    throw new CommandRefusal('refused', 'You may not remove this blueprint.')
}

/** The blueprint `content blueprint remove` names, to be asked about before it goes. */
export const blueprintNamed = (
  asked: ContentAsked,
  input: { name: string; type?: string },
): Promise<{ key: string; name: string }> =>
  withBlueprints(asked, async ({ site, port }) => {
    const type = input.type === undefined ? undefined : await pageTypeNamed(site, input.type)
    const { key, name } = await findBlueprint(port, input.name, type?.key)
    await needBlueprint(asked, port, key)
    return { key, name }
  })

/** `content blueprint remove`: one deleted for good; `named` is what it was asked for by. */
export const removeBlueprint = (
  asked: ContentAsked,
  input: { key: string; named: string },
): Promise<{ workspace: string | null }> =>
  withBlueprints(asked, async ({ site, port, written }) => {
    await needBlueprint(asked, port, normaliseUuid(input.key))
    if (!(await (await written()).remove(input.key)))
      throw new CommandRefusal('not_found', `There is no blueprint called "${input.named}".`)
    return { workspace: site.place.name }
  })
