/**
 * Which items a picker's lookups may name (story 1274): those outside a person's start folders
 * are answered as ones they may not open, and so are ones that aren't there.
 */
import { hasPathAccess } from '@crombolo/core'
import { type ChangeKind, startOf } from './authorization.ts'
import type { RequestContext } from './router.ts'

export const HIDDEN_PAGE = 'A page you may not open'
export const HIDDEN_ITEM = 'An item you may not open'

export type PickedKind = Exclude<ChangeKind, 'blueprint'>

const PICKED: Readonly<Record<string, readonly PickedKind[]>> = {
  'Umbraco.ContentPicker': ['document'],
  'Umbraco.DocumentPicker.Multiple': ['document'],
  'Umbraco.ElementPicker': ['element'],
  'Umbraco.MediaPicker3': ['media'],
  'Umbraco.MediaPicker.Single': ['media'],
  'Umbraco.MultiUrlPicker': ['document', 'media'],
  'Umbraco.UrlPicker.Single': ['document', 'media'],
  'Umbraco.RichText': ['document', 'media'],
}

interface PickerSettings {
  editorAlias: string
  values: ReadonlyArray<{ alias: string; value: unknown }>
}

const settingOf = ({ values }: PickerSettings, alias: string) =>
  values.find((one) => one.alias === alias)?.value

/** Whether a data type's picker shows the whole tree whatever a person's start folders. Pure. */
export function ignoresStart(dataType: PickerSettings): boolean {
  const setting = settingOf(dataType, 'ignoreUserStartNodes')
  return setting === true || setting === 'true' || setting === '1' || setting === 1
}

/** The kinds of item a data type's picker picks. Pure. */
export function kindsPicked(dataType: PickerSettings): readonly PickedKind[] {
  if (dataType.editorAlias !== 'Umbraco.MultiNodeTreePicker')
    return PICKED[dataType.editorAlias] ?? []
  const type = (settingOf(dataType, 'startNode') as { type?: string } | null | undefined)?.type
  if (type === 'member') return []
  return [type === 'media' ? 'media' : 'document']
}

/** The kinds these data types name to everybody, each by a picker that ignores start folders. Pure. */
export const kindsNamed = (dataTypes: readonly PickerSettings[]): ReadonlySet<PickedKind> =>
  new Set(dataTypes.filter(ignoresStart).flatMap(kindsPicked))

const TREES = { document: 'documents', media: 'media', element: 'elements' } as const

/** Splits the ids asked for into those that may be named and those that may not. */
export async function namedOf(
  ctx: RequestContext,
  kind: PickedKind,
  ids: readonly string[],
): Promise<{ named: string[]; closed: string[] }> {
  const { principal, nodes } = ctx
  const all = { named: [...ids], closed: [] }
  if (!principal || !nodes || ids.length === 0) return all
  const start = startOf(principal, kind)
  if (start.root || ctx.kindsNamed?.has(kind)) return all
  const lookup = (await nodes.inWorkspace?.(ctx.request, principal, ctx.operation)) ?? nodes
  const places = await lookup[TREES[kind]](ids)
  const { named = [], closed = [] } = Object.groupBy(ids, (id) => {
    const place = places.get(id.toLowerCase())
    return place && hasPathAccess(start, place.chain, place.trashed) ? 'named' : 'closed'
  })
  return { named, closed }
}
