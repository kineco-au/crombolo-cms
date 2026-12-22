/**
 * Planning a workspace's merge into Main (story 380). Pure: from each page as
 * it began, as the workspace has it and as Main has it now, and from what
 * waits for the merge, it says what the merge takes, publishes and does, what
 * conflicts, and what must be accepted by name before it goes ahead.
 */
import { threeWay } from '@crombolo/core'
import {
  type MergeField,
  mergeBlockLanguages,
  type WorkspacePageMerge,
  type WorkspacePending,
} from '@crombolo/data'

/** A field both the workspace and Main changed, differently. */
export interface MergeConflict {
  key: string
  name: string
  field: string
  base: unknown
  mine: unknown
  theirs: unknown
}

/**
 * Story 730: what the workspace and its copy on another site both changed, differently:
 * settled in the workspace before it merges. A file has no `field`.
 */
export interface LinkedMergeConflict {
  /** The other site, as a person reads it. */
  site: string
  kind: 'page' | 'file'
  /** The page's key, or the file's path. */
  key: string
  name: string
  field?: string
  base: unknown
  mine: unknown
  theirs: unknown
}

/** Something the merge will do that Main did not expect, named so it can be accepted. */
export interface MergeFinding {
  id: string
  key: string | null
  name: string
  says: string
  /** Named, but not accepted: it stands in the way until the workspace settles it. */
  blocking?: boolean
}

/** One page's part of the merge. */
export interface PageMergePlan {
  page: WorkspacePageMerge
  name: string
  /** The fields the workspace's version is taken for. */
  take: MergeField[]
  /** Publish or unpublish in Main, with the languages; null for an invariant page. */
  publish: { cultures: string[] | null } | null
  unpublish: { cultures: string[] | null } | null
}

/** What waits for the merge, and whether it can go. */
export interface PendingMergePlan {
  pending: WorkspacePending
  /** Why it cannot go as it is; it is answered by moving it again or dropping it. */
  conflict?: string
}

export interface MergePlan {
  pages: PageMergePlan[]
  pending: PendingMergePlan[]
  conflicts: MergeConflict[]
  /** Story 730: conflicts with its copy on another site; absent where it is linked to none. */
  linked?: LinkedMergeConflict[]
  findings: MergeFinding[]
}

/** A page's name: its own, or for a page in languages its name in the first (story 475). */
const nameOf = (page: WorkspacePageMerge): string => {
  const name =
    page.fields.find((f) => f.field === '@name') ??
    page.fields.find((f) => f.field.startsWith('@name:') && (f.mine || f.theirs))
  return String(name?.mine || name?.theirs || page.key)
}

/**
 * Two changes to one field that a merge keeps both of: blocks every language shares, each
 * side having changed other languages (story 585). Undefined where a person settles it.
 */
export const mergedField = (
  culture: string | null,
  base: unknown,
  mine: unknown,
  theirs: unknown,
): unknown => (culture === null ? mergeBlockLanguages(base, mine, theirs) : undefined)

/** A page made in the workspace takes every field; a changed one, field by field, three ways. */
function planPage(stored: WorkspacePageMerge, conflicts: MergeConflict[]): PageMergePlan {
  const name = nameOf(stored)
  const page = { ...stored, fields: [...stored.fields] }
  const take: MergeField[] = []
  for (const [at, field] of stored.fields.entries()) {
    if (page.made) {
      take.push(field)
      continue
    }
    // Main is the site the change comes into; the workspace is what comes in.
    const outcome = threeWay(field.theirs, field.mine, { value: field.base })
    if (outcome === 'take') take.push(field)
    else if (outcome === 'ask') {
      const both = field.value
        ? mergedField(field.value.culture, field.base, field.mine, field.theirs)
        : undefined
      if (both !== undefined) {
        const merged = { ...field, mine: both }
        page.fields[at] = merged
        take.push(merged)
        continue
      }
      conflicts.push({
        key: page.key,
        name,
        field: field.field,
        base: field.base,
        mine: field.mine,
        theirs: field.theirs,
      })
    }
  }

  // Published state: what the workspace did to it is what the merge does.
  const varies = page.cultures.length > 0
  let publish: PageMergePlan['publish'] = null
  let unpublish: PageMergePlan['unpublish'] = null
  if (varies) {
    const on = page.cultures.filter((c) => c.here).map((c) => c.iso)
    const off = page.cultures.filter((c) => !c.mine && c.base === true).map((c) => c.iso)
    if (on.length > 0) publish = { cultures: on }
    if (off.length > 0) unpublish = { cultures: off }
  } else if (page.published.here) publish = { cultures: null }
  else if (!page.published.mine && page.published.base === true && page.published.theirs)
    unpublish = { cultures: null }
  return { page, name, take, publish, unpublish }
}

/** A pending move, reorder or delete, against where Main has the page now. */
function planPending(
  pending: WorkspacePending,
  shared: ReadonlyMap<number, { parentId: number; head: number | null }>,
): PendingMergePlan {
  if (pending.kind === 'gone') return { pending }
  if (pending.kind === 'orphaned')
    return {
      pending,
      conflict: `Its parent was deleted in Main: move "${pending.name}" somewhere in the workspace first.`,
    }
  const now = shared.get(pending.nodeId)
  if (!now) return { pending, conflict: `"${pending.name}" is no longer in Main.` }
  if (
    pending.kind === 'move' &&
    pending.baseParentId !== null &&
    now.parentId !== pending.baseParentId
  )
    return { pending, conflict: `"${pending.name}" was moved in Main since.` }
  if (
    (pending.kind === 'trash' || pending.kind === 'delete') &&
    pending.baseEventId !== null &&
    now.head !== pending.baseEventId
  )
    return { pending, conflict: `"${pending.name}" was changed in Main since.` }
  return { pending }
}

/**
 * The merge's plan. `shared` is where each pending page is in Main now: its
 * parent and its latest event.
 */
export function planWorkspaceMerge(
  pages: readonly WorkspacePageMerge[],
  pending: readonly WorkspacePending[],
  shared: ReadonlyMap<number, { parentId: number; head: number | null }>,
): MergePlan {
  const conflicts: MergeConflict[] = []
  const findings: MergeFinding[] = []
  // Pages a workspace made go in before the pages beneath them.
  const ordered = [...pages].sort((a, b) => a.level - b.level)
  const planned = ordered.map((page) => planPage(page, conflicts))
  for (const plan of planned) {
    const { page } = plan
    if (plan.publish && page.published.sharedEdited)
      findings.push({
        id: `publishes-shared-draft:${page.key}`,
        key: page.key,
        name: plan.name,
        says: `Publishing "${plan.name}" also publishes changes made to it in Main that were not published.`,
      })
    if (plan.publish && page.published.base === true && !page.published.theirs)
      findings.push({
        id: `unpublished-since:${page.key}`,
        key: page.key,
        name: plan.name,
        says: `"${plan.name}" was unpublished in Main since; the merge publishes it again.`,
      })
    else
      for (const c of page.cultures)
        if (c.here && c.base === true && !c.theirs)
          findings.push({
            id: `unpublished-since:${page.key}:${c.iso}`,
            key: page.key,
            name: plan.name,
            says: `"${plan.name}" was unpublished in ${c.iso} in Main since; the merge publishes it again.`,
          })
  }
  const pendingPlans = pending.map((p) => planPending(p, shared))
  // Story 382: a page deleted is accepted by name, or every one at once by kind.
  for (const p of pendingPlans)
    if ((p.pending.kind === 'delete' || p.pending.kind === 'trash') && !p.conflict)
      findings.push({
        id: `page-deleted:${p.pending.key ?? p.pending.nodeId}`,
        key: p.pending.key,
        name: p.pending.name,
        says: `"${p.pending.name}" is ${p.pending.kind === 'trash' ? 'moved to the recycle bin' : 'deleted'}. Accept "page-deleted" to go ahead.`,
      })
  for (const p of pendingPlans)
    if (p.pending.kind === 'gone')
      findings.push({
        id: `gone:${p.pending.nodeId}`,
        key: null,
        name: p.pending.name,
        says: `"${p.pending.name}" was deleted in Main; the workspace's changes to it are not merged.`,
      })
  return { pages: planned, pending: pendingPlans, conflicts, findings }
}

/** A field as a person reads it: `its name`, `its template`, `who may see it`, or the property, with its language. */
export function fieldWords(field: string): string {
  if (field === '@name') return 'its name'
  if (field === '@template') return 'its template'
  if (field === '@access') return 'who may see it'
  if (field === '@published') return 'whether it is published'
  if (field === '@place') return 'where it is'
  if (field === '@deleted') return 'whether it is deleted'
  if (field.startsWith('@name:')) return `its name in ${field.slice(6)}`
  const [alias, culture, segment] = field.split('|')
  const where = [culture, segment].filter(Boolean).join(', ')
  return where ? `${alias} (${where})` : String(alias)
}

/** Whether a plan can go: no conflict, nothing pending that cannot, no blocking finding, and every other accepted. */
export function mergeBlockers(plan: MergePlan, accepted: readonly string[]): string[] {
  const reasons = [
    ...plan.conflicts.map(
      (c) => `"${c.name}": ${fieldWords(c.field)} was changed in both the workspace and Main.`,
    ),
    ...(plan.linked ?? []).map((c) =>
      c.field === undefined
        ? `${c.name} was changed in both the workspace and its copy on ${c.site}.`
        : `"${c.name}": ${fieldWords(c.field)} was changed in both the workspace and its copy on ${c.site}.`,
    ),
    ...plan.pending.flatMap((p) => (p.conflict ? [p.conflict] : [])),
    ...plan.findings
      .filter(
        (f) =>
          f.blocking ||
          (!accepted.includes(f.id) && !accepted.includes(f.id.split(':')[0] as string)),
      )
      .map((f) => f.says),
  ]
  return reasons
}
