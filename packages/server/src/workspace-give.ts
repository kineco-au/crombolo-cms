/**
 * Story 790: a conflict between two workspaces in a release settled by giving one's value to the
 * other, which holds it from then on as an edit of its own. On the caller's transaction, under the
 * schema's, media's and content's locks. docs/workspaces.md, "Releases".
 */
import type { ScheduledConflict } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  keepFromBin,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import type { WorkspaceSchema } from './workspace-schema.ts'

const keyOfNode = async (tx: Db, id: number): Promise<string | null> => {
  const row = await tx.q
    .selectFrom('node')
    .select('unique_id')
    .where('id', '=', id)
    .executeTakeFirst()
  return row ? normaliseUuid(String(row.unique_id)) : null
}

/** Writes `from`'s value of the conflict into `to`; false where it can't be. */
export async function giveValue(
  tx: Db,
  options: { repository?: DocumentRepositoryOptions; schema?: WorkspaceSchema },
  from: Workspace,
  to: Workspace,
  conflict: Pick<ScheduledConflict, 'kind' | 'key' | 'field'>,
): Promise<boolean> {
  const { kind, key, field } = conflict
  if (kind === 'file')
    return (
      (await options.schema?.takeFrom(
        tx,
        { id: from.id, key: from.key },
        { id: to.id, key: to.key },
        key,
      )) ?? false
    )
  const docs = new DocumentRepository(tx, options.repository).ofKind(kind)
  const [theirs, own] = [docs.inWorkspace(from.id), docs.inWorkspace(to.id)]
  const workspaces = new WorkspaceRepository(tx)
  const node = await docs.inWorkspace(undefined).nodes.byKey(key)
  if (!node) return false

  if (field === '@access') {
    const access = await theirs.workspaceAccess(key)
    return access !== undefined && (await own.setWorkspaceAccess(key, access))
  }
  const pending = (await workspaces.pending(from.id)).filter((p) => p.nodeId === node.id)
  if (field === '@place') {
    const target = pending.find((p) => p.kind === 'move')?.targetParentId
    if (target === undefined || target === null) return false
    return (await own.move(key, target > 0 ? await keyOfNode(tx, target) : null)) === 'moved'
  }
  if (field === '@deleted') {
    const going = pending.find((p) => p.kind === 'trash' || p.kind === 'delete')
    await workspaces.takeOut(to.id, node.id)
    if (!going) {
      await keepFromBin(tx, { id: node.id })
      return true
    }
    await workspaces.dropPage(to.id, node.id)
    await workspaces.dropSchedule(to.id, node.id)
    return going.kind === 'trash' ? own.binAtMerge(key) : own.delete(key, { accessChecked: true })
  }
  if (field === '@published') {
    const [there, here] = [await theirs.workspaceLiveness(key), await own.workspaceLiveness(key)]
    if (!there || !here) return false
    if (there.cultures.length === 0) {
      if (there.live) await own.bringBack(key, null, { beneathUnpublished: true })
      else await own.unpublish(key, null)
      return true
    }
    const differing = there.cultures.filter(
      (c) => here.cultures.find((o) => o.culture === c.culture)?.live !== c.live,
    )
    const up = differing.filter((c) => c.live).map((c) => c.culture)
    const down = differing.filter((c) => !c.live).map((c) => c.culture)
    if (up.length > 0) await own.bringBack(key, up, { beneathUnpublished: true })
    if (down.length > 0) await own.unpublish(key, down)
    return true
  }

  const [picked, page] = [await theirs.byKey(key), await own.byKey(key)]
  if (!picked || !page) return false
  const named = field === '@name' || field.startsWith('@name:')
  const culture = field.startsWith('@name:') ? field.slice(6) : null
  if (field.startsWith('@') && !named) return false
  const isValue = (v: (typeof picked.values)[number]) =>
    `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}${v.environment ? `|${v.environment}` : ''}` ===
    field
  const variantOf = (all: typeof picked.variants) => all.find((v) => v.culture === culture)
  await own.update(
    {
      key,
      contentTypeKey: page.contentTypeKey,
      parentKey: page.parentKey,
      values: named
        ? page.values
        : [...page.values.filter((v) => !isValue(v)), ...picked.values.filter(isValue)],
      variants: page.variants.map((v) => ({
        culture: v.culture,
        segment: v.segment,
        name:
          named && v.culture === culture ? (variantOf(picked.variants)?.name ?? v.name) : v.name,
      })),
      keepRetired: true,
      keepNames: true,
    },
    { answer: false },
  )
  return true
}
