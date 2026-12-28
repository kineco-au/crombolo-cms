/**
 * What uses a type, and how a refusal to delete it says so: one check for the back office, the
 * Management API and the command line (story 972). docs/schema-as-code.md, "Deleting a type".
 */
import type { Principal } from '@crombolo/api-management/domain'
import {
  type ContentTypeKind,
  ContentTypeRepository,
  type Db,
  itemsWithBlocksOf,
  type WorkspaceScope,
  workspaceTypesUsing,
} from '@crombolo/data'
import { type SchemaSet, type Use, usesOf } from '@crombolo/schema'
import { closedTo, namesJoined, openable } from './openable.ts'

type How = 'composed' | 'beneath' | 'offered' | 'picked' | 'made' | 'blocks'

export interface TypeUse {
  how: How
  name: string
  /** The item it is, where it is one. */
  item?: number
  /** The open workspace whose own definition it is. */
  workspace?: { id: number; name: string }
}

/** What a type is asked about by. `key` is missing where only the files have it. */
export interface TypeAsked {
  key: string | undefined
  alias: string
  kind: ContentTypeKind
}

const HOW: Partial<Record<Use['how'], How>> = {
  composition: 'composed',
  'allowed child': 'beneath',
  block: 'offered',
  'block settings': 'offered',
  'picker allows': 'picked',
}

/** Whether what names an alias is of the type's own kind: a media type and a page type may share one. */
const namesKind = (kind: ContentTypeKind, use: Use) =>
  use.byKind === 'data'
    ? kind === 'document' || (kind === 'media' && use.how === 'picker allows')
    : kind === 'document'
      ? use.byKind !== 'media' && use.byKind !== 'member'
      : use.byKind === kind

/** The definitions of a set that name a type, itself left out. */
function definitionsUsing(set: SchemaSet, { alias, kind }: TypeAsked): TypeUse[] {
  const lists = {
    data: set.dataTypes,
    media: set.mediaTypes ?? [],
    member: set.memberTypes ?? [],
  }
  const nameOf = (use: Use) => {
    const of = use.byKind in lists ? lists[use.byKind as keyof typeof lists] : set.contentTypes
    return of.find((one) => one.alias === use.by)?.name ?? use.by
  }
  return usesOf(set, alias).flatMap((use) => {
    const how = HOW[use.how]
    if (!how || !namesKind(kind, use) || (use.byKind !== 'data' && use.by === alias)) return []
    return [{ how, name: nameOf(use) }]
  })
}

/** The items made of a type, or with blocks of it: what retiring it keeps. */
export async function typeContent(
  db: Db,
  { key, kind }: TypeAsked,
  options: { workspace?: WorkspaceScope; leaving?: ReadonlySet<string> } = {},
): Promise<TypeUse[]> {
  if (!key) return []
  const { workspace, leaving = new Set() } = options
  const types = new ContentTypeRepository(db, { kind, ...(workspace ? { workspace } : {}) })
  const made = await types.itemsStaying(key, leaving)
  const blocks = kind === 'document' ? await itemsWithBlocksOf(db, key, workspace?.id) : []
  return [
    ...made.map(({ id, name }): TypeUse => ({ how: 'made', name, item: id })),
    ...blocks.map(({ id, name }): TypeUse => ({ how: 'blocks', name, item: id })),
  ]
}

/** Everything that uses a type: the definitions of `set`, open workspaces' own, and items. */
export async function typeUses(
  db: Db,
  type: TypeAsked,
  set: SchemaSet,
  options: { workspace?: WorkspaceScope; leaving?: ReadonlySet<string> } = {},
): Promise<TypeUse[]> {
  const elsewhere = type.key && !options.workspace ? await workspaceTypesUsing(db, type.key) : []
  return [
    ...definitionsUsing(set, type),
    ...elsewhere.map(
      ({ how, name, workspace }): TypeUse => ({ how: HOW[how] as How, name, workspace }),
    ),
    ...(await typeContent(db, type, options)),
  ]
}

const SAID: Record<How, readonly [one: string, more: string]> = {
  composed: ['is composed of it', 'are composed of it'],
  beneath: ['allows it beneath', 'allow it beneath'],
  offered: ['offers it as a block', 'offer it as a block'],
  picked: ['lets it be picked', 'let it be picked'],
  made: ['is made of it', 'are made of it'],
  blocks: ['has blocks of it', 'have blocks of it'],
}
const FEW = 5

/** What uses a type in words, a few by name and then a count; undefined where nothing does. Pure. */
export function usesSaid(uses: readonly TypeUse[], hidden = false): string | undefined {
  const said = (Object.keys(SAID) as How[]).flatMap((how) => {
    const names = [
      ...new Set(
        uses
          .filter((use) => use.how === how)
          .map(({ name, workspace }) =>
            workspace ? `"${name}" in the workspace "${workspace.name}"` : `"${name}"`,
          ),
      ),
    ]
    if (names.length === 0) return []
    const more = names.length - FEW
    const few = more > 0 ? [...names.slice(0, FEW), `${more} more`] : names
    return [`${namesJoined(few)} ${SAID[how][names.length === 1 ? 0 : 1]}`]
  })
  if (hidden) said.push('Something you may not open uses it')
  return said.length > 0 ? `${said.join('. ')}. Change or delete what uses it first.` : undefined
}

/** The same for this person: of what they may not open, only that something uses it. */
export async function usesTold(
  db: Db,
  person: Principal,
  uses: readonly TypeUse[],
  workspace?: number,
): Promise<string | undefined> {
  const items = uses.flatMap(({ item }) => (item === undefined ? [] : [{ id: item }]))
  const theirs = new Set((await openable(db, person, items, workspace)).map(({ id }) => id))
  const closed = await closedTo(
    db,
    person,
    uses.flatMap((use) => use.workspace?.id ?? []),
  )
  const told = uses.filter(
    (use) =>
      (use.item === undefined || theirs.has(use.item)) &&
      (use.workspace === undefined || !closed.has(use.workspace.id)),
  )
  return usesSaid(told, told.length < uses.length)
}
