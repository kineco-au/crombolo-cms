/**
 * Story 1119: what the event of a workspace's publish says of the change it made: the changes not
 * reported served that what it published uses, and who approved it. docs/webhooks.md.
 */
import type { PublishedChange } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  type ChangeApproval,
  ChangeRepository,
  type ContentKind,
  type Db,
  DocumentRepository,
  type ToldOfChange,
} from '@crombolo/data'
import { type NeededChange, neededBy, type ServedView, servedView } from './served-schema.ts'

/** A page, media item or Library item as a publish left it. */
export interface PublishedItem {
  contentTypeKey: string
  values: unknown
}

const TYPE_FILE = /^components\/content-types\/(?:.+\/)?[^/]+\.type\.ts$/
const TYPE_IMPORT = /from\s+['"][^'"]*?([^/'"]+)\.type\.ts['"]/g

/** The types a type's definition names, by alias. Pure. */
export const typesNamedIn = (text: string): string[] => [
  ...new Set([...text.matchAll(TYPE_IMPORT)].map(([, alias]) => alias as string)),
]

/** Each change once, with all it is needed for. Pure. */
function together(needs: readonly NeededChange[]): NeededChange[] {
  const out = new Map<string, NeededChange>()
  for (const { items, ...change } of needs) {
    const entry = out.get(change.key) ?? { ...change, items: [] }
    for (const item of items)
      if (!entry.items.some((i) => i.kind === item.kind && i.alias === item.alias))
        entry.items.push(item)
    out.set(change.key, entry)
  }
  return [...out.values()]
}

/** What the items and the type files a publish wrote need, but for the publish itself. Pure. */
export function neededByPublish(
  view: ServedView,
  published: { change: string; items: readonly PublishedItem[]; files: PublishedChange['files'] },
): NeededChange[] {
  const named = new Set(
    published.files.flatMap(({ path, after }) =>
      after !== null && TYPE_FILE.test(path) ? typesNamedIn(after) : [],
    ),
  )
  const types = [...view.pending.values()].flatMap(({ kind, alias, changes }) =>
    kind !== 'template' && named.has(alias)
      ? changes.map((change): NeededChange => ({ ...change, items: [{ kind, alias }] }))
      : [],
  )
  const own = normaliseUuid(published.change)
  return together([...published.items.flatMap((item) => neededBy(view, item)), ...types]).filter(
    ({ key }) => normaliseUuid(key) !== own,
  )
}

/** The last to approve it; undefined where nobody did. Pure. */
export const approverOf = (approvals: readonly ChangeApproval[] = []): ToldOfChange['approvedBy'] =>
  approvals.flatMap((a) => a.approvedBy).at(-1)

const GONE = new Set(['recycle', 'delete'])

/** Read on the publish's own transaction, once it has written all of it. */
export async function toldOfPublish(tx: Db, change: PublishedChange): Promise<ToldOfChange> {
  const view = await servedView(tx)
  const items: PublishedItem[] = []
  if (view && view.pending.size > 0)
    for (const { key, kind, action } of change.items) {
      if (GONE.has(action) || kind === 'element-folder') continue
      const item = await new DocumentRepository(tx, { kind: kind as ContentKind }).byKey(key)
      if (item && !item.isTrashed) items.push(item)
    }
  const approvedBy = approverOf((await new ChangeRepository(tx).byId(change.id))?.approvals)
  return {
    needs: view ? neededByPublish(view, { change: change.key, items, files: change.files }) : [],
    ...(approvedBy ? { approvedBy } : {}),
  }
}
