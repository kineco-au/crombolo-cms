/**
 * Planning a workspace's merge into Main (story 380). Pure: from each page as
 * it began, as the workspace has it and as Main has it now, and from what
 * waits for the merge, it says what the merge takes, publishes and does, what
 * conflicts, and what must be accepted by name before it goes ahead.
 */
import { normaliseUuid, SystemNodes, sameValue, threeWay } from '@crombolo/core'
import {
  type MergeField,
  mergeBlockLanguages,
  type PageUsing,
  type PutUp,
  type ScheduledAnswer,
  type WorkspacePageMerge,
  type WorkspacePending,
} from '@crombolo/data'
import type { Tells } from './blockers-told.ts'
import { type MovedTo, movedTitle, movedWords } from './deleted-after-a-move.ts'
import type { ItemInUse } from './folder-in-use.ts'
import { valueHash } from './scheduled-clash.ts'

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
  /** What `says` tells that not everybody may be told (`findingsTold`, `blockersTold`). */
  tells?: Tells
  /** Named, but not accepted: it stands in the way until the workspace settles it. */
  blocking?: boolean
  /** Story 913: how many items go with it, by kind: what is accepted, and asked again once there are more. */
  counts?: LossCounts
  /** Story 816: the pages `says` does not name, for whoever may open them (`findingsFor`). */
  using?: readonly PageUsing[]
  /** Story 1273: the same of what keeps a Library folder (`folderUsesTold`). */
  inUse?: readonly ItemInUse[]
  /** Story 1302: the same where it names what the item was moved to (`movesTold`). */
  movedTo?: { key: string; says: string; title: string }
  /** In a few words, where its kind alone doesn't say it. */
  title?: string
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
  /** Story 793: changed and not live, so it stays down. */
  stays: { cultures: string[] | null } | null
}

/** How a plan is made, where it is not a whole workspace's. */
export interface MergePlanOptions {
  /**
   * Story 793: only what was published there goes live, the rest saved as a draft: a workspace
   * the publishing request opened for one page and merges at once.
   */
  asPublished?: boolean
  /** Story 913: how many items go with each it deletes, by its node. */
  goesWith?: ReadonlyMap<number, number>
  /** Story 926: a mark of the newer drafts in Main that go for good with each it deletes, by its node. */
  draftsLost?: ReadonlyMap<number, string>
  /** Story 1119: those an undo gives back what was live of, whose draft in Main stays a version. */
  draftsLeft?: ReadonlySet<string>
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
  /** Story 1027: what a publish does that nobody is asked to accept, said before it. */
  notes?: MergeNote[]
}

/** Something a publish says it does, about what is in an item, or at the top level. */
export interface MergeNote {
  key: string | null
  name: string
  says: string
  /**
   * Of a Library folder (story 1302): what is said where its place is known, and where it isn't
   * itself, and whether the publish deletes it.
   */
  folder?: { in: string | null; named: string; unnamed: string; goes: boolean }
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

/**
 * Whether a page is in the bin once the merge is done, by its own delete, that of one above
 * it, or as Main has it; a move of its own or of one between them takes it out.
 */
const goingBy = (pending: readonly WorkspacePending[]) => {
  const kinds = new Map<number, Set<WorkspacePending['kind']>>()
  for (const p of pending) kinds.set(p.nodeId, (kinds.get(p.nodeId) ?? new Set()).add(p.kind))
  return (page: WorkspacePageMerge): boolean => {
    for (const id of [page.nodeId, ...(page.above ?? [])]) {
      const kind = kinds.get(id)
      if (kind?.has('trash') || kind?.has('delete')) return true
      if (kind?.has('move')) return false
    }
    return page.trashed === true
  }
}

/** A page made in the workspace takes every field; a changed one, field by field, three ways. */
function planPage(
  stored: WorkspacePageMerge,
  conflicts: MergeConflict[],
  options: MergePlanOptions & { going?: boolean },
): PageMergePlan {
  const name = nameOf(stored)
  const asked = new Set<string>()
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
      asked.add(field.field)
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

  return { page, name, take, ...liveness(page, take, asked, options) }
}

const cultureOf = (field: MergeField): string | null =>
  field.value ? field.value.culture : field.field.startsWith('@name:') ? field.field.slice(6) : null

/**
 * Story 793: what a merge makes live, takes down and leaves down, each language by itself.
 * docs/workspaces.md, "What goes live".
 */
function liveness(
  page: WorkspacePageMerge,
  take: readonly MergeField[],
  asked: ReadonlySet<string>,
  options: MergePlanOptions & { going?: boolean },
): Pick<PageMergePlan, 'publish' | 'unpublish' | 'stays'> {
  const pages = page.kind === 'document' || page.kind === 'element'
  const whole = pages && !options.asPublished && !options.going
  const taken = new Set(take.map((f) => f.field))
  // Story 899: a language of Main's published before a shared value that is live in another.
  const behind = [...page.cultures, ...(page.liveElsewhere ?? [])].some((c) => c.behind)
  const changed = page.fields.filter(
    (f) =>
      f.field !== '@access' &&
      (taken.has(f.field) ||
        asked.has(f.field) ||
        // Main holds the same change unpublished: the workspace's makes it live.
        ((page.published.sharedEdited || (behind && cultureOf(f) === null)) &&
          !sameValue(f.mine ?? null, f.base ?? null) &&
          sameValue(f.mine ?? null, f.theirs ?? null))),
  )
  if (page.cultures.length === 0) {
    const one = { cultures: null }
    const none = { publish: null, unpublish: null, stays: null }
    const { base, mine, theirs, here } = page.published
    if (here) return { ...none, publish: one }
    if (!mine && base === true) return theirs ? { ...none, unpublish: one } : none
    if (!whole || (!page.made && changed.length === 0)) return none
    return (page.made ? base === null : theirs)
      ? { ...none, publish: one }
      : { ...none, stays: one }
  }

  const everywhere = changed.some((f) => cultureOf(f) === null)
  const down = (c: WorkspacePageMerge['cultures'][number]) => !c.mine && c.base === true
  // Its type varies by language here alone: Main has the page in none, live as its first language.
  const varied =
    page.published.theirs &&
    page.fields.every((f) => !f.field.startsWith('@name:') || f.theirs === null)
  const theirs = (c: WorkspacePageMerge['cultures'][number]) =>
    c.theirs || (varied && c.base === true)
  const pageLive = page.made
    ? page.published.base === null
    : page.cultures.some((c) => c.here || (theirs(c) && !down(c)))
  const on: string[] = []
  const off: string[] = []
  const stays: string[] = []
  for (const c of page.cultures) {
    if (c.here) on.push(c.iso)
    else if (down(c)) {
      if (theirs(c)) off.push(c.iso)
    } else if (
      whole &&
      (page.made ||
        everywhere ||
        changed.some((f) => cultureOf(f)?.toLowerCase() === c.iso.toLowerCase()))
    ) {
      const added =
        c.base === null &&
        (page.made || page.fields.some((f) => f.field === `@name:${c.iso}` && f.theirs === null))
      if (added ? pageLive : theirs(c)) on.push(c.iso)
      else stays.push(c.iso)
    }
  }
  if (whole && everywhere) for (const { iso } of page.liveElsewhere ?? []) on.push(iso)
  const some = (cultures: string[]) => (cultures.length > 0 ? { cultures } : null)
  return { publish: some(on), unpublish: some(off), stays: some(stays) }
}

/** Where Main has an item a workspace moves, sorts or removes, and its latest event. */
export interface InMain {
  parentId: number
  head: number | null
  /** In the recycle bin, which the workspace doesn't take it out of. */
  binned?: boolean
  /** Story 1302: where it was moved to since the workspace deleted it; absent where it was not. */
  movedTo?: MovedTo
}

/** Story 1021: what became of what an item made in a workspace was in. */
const lostPlace = ({ targetParentId }: WorkspacePending) =>
  targetParentId === null
    ? 'Its parent was deleted in Main'
    : targetParentId === SystemNodes.Root
      ? 'Its parent is not in the workspace'
      : 'Its parent is in the recycle bin in Main'

/** A pending move, reorder or delete, against where Main has the page now. */
function planPending(
  pending: WorkspacePending,
  shared: ReadonlyMap<number, InMain>,
): PendingMergePlan {
  if (pending.kind === 'gone') return { pending }
  if (pending.kind === 'orphaned')
    return {
      pending,
      conflict: `${lostPlace(pending)}: move "${pending.name}" somewhere in the workspace first. Move it to the top level to keep it there.`,
    }
  const now = shared.get(pending.nodeId)
  if (!now) return { pending, conflict: `"${pending.name}" is no longer in Main.` }
  if (now.binned) return { pending, conflict: `"${pending.name}" is in the recycle bin in Main.` }
  if (
    pending.kind === 'move' &&
    pending.baseParentId !== null &&
    now.parentId !== pending.baseParentId &&
    now.parentId !== pending.targetParentId
  )
    return {
      pending,
      // Begun where it leads: both made it, in two places (`settleTwins`).
      conflict:
        pending.baseParentId === pending.targetParentId
          ? `"${pending.name}" is in one place here and in another in Main. Move it to where it should be.`
          : `"${pending.name}" was moved in Main since.`,
    }
  if (
    (pending.kind === 'trash' || pending.kind === 'delete') &&
    pending.baseEventId !== null &&
    now.head !== pending.baseEventId
  )
    return { pending, conflict: `"${pending.name}" was changed in Main since.` }
  return { pending }
}

/**
 * Story 817: whether Main has a draft of a page in the languages a merge publishes of it. A
 * draft in another language is left as it is.
 */
const draftPublished = (page: WorkspacePageMerge, cultures: readonly string[] | null) =>
  cultures === null || page.cultures.length === 0
    ? page.published.sharedEdited
    : [...page.cultures, ...(page.liveElsewhere ?? [])].some(
        (c) =>
          (c.sharedEdited ?? page.published.sharedEdited) &&
          cultures.some((iso) => iso.toLowerCase() === c.iso.toLowerCase()),
      )

const BELOW = {
  document: ['pages', 'page', 'pages'],
  media: ['media', 'media item', 'media items'],
  element: ['libraryItems', 'Library item', 'Library items'],
} as const

/** What stands for a place in an agreement, which names nothing. */
const placeSeen = (to: MovedTo): string =>
  new Bun.CryptoHasher('sha1')
    .update(to?.key ?? 'top')
    .digest('hex')
    .slice(0, 12)

/** Story 913: a deletion in words, with how many items go with it. */
function deletedWith(
  { name, kind, objectKind }: WorkspacePending,
  below: number,
  drafts?: string,
  movedTo?: MovedTo,
): Pick<MergeFinding, 'says' | 'counts' | 'movedTo' | 'title'> {
  const [counts, one, many] = BELOW[objectKind as keyof typeof BELOW] ?? BELOW.document
  const does = kind === 'trash' ? 'moved to the recycle bin' : 'deleted'
  const these = below === 1 ? `the ${one} below it` : `the ${below} ${many} below it`
  const along = below === 0 ? '' : `, with ${these}`
  const and = below === 0 ? '' : ` and ${these}`
  const rest = `${drafts ? ' Changes made in Main that were not published go with it.' : ''} Accept "page-deleted" to go ahead.`
  const moved = movedTo !== undefined
  return {
    says: `${moved ? movedWords({ name, kind }, and, movedTo === null ? null : undefined) : `"${name}" is ${does}${along}.`}${rest}`,
    ...(moved ? { title: movedTitle(name, movedTo === null ? null : undefined) } : {}),
    ...(movedTo
      ? {
          movedTo: {
            key: movedTo.key,
            title: movedTitle(name, movedTo),
            says: `${movedWords({ name, kind }, and, movedTo)}${rest}`,
          },
        }
      : {}),
    counts: {
      pages: 0,
      media: 0,
      members: 0,
      libraryItems: 0,
      [counts]: below,
      ...(drafts ? { seen: drafts } : {}),
      ...(moved ? { place: placeSeen(movedTo) } : {}),
    },
  }
}

/** Accepting that changes to an item in Main's recycle bin are kept with it there. */
export const IN_RECYCLE_BIN = 'in-recycle-bin'

/** Story 913: what the workspace changed that Main has since put in its recycle bin, and that stays there. */
export function changedInBin(
  plan: Pick<MergePlan, 'pages' | 'pending' | 'conflicts'>,
): MergeFinding[] {
  const stays = goingBy(plan.pending.map((p) => p.pending).filter((p) => p.kind === 'move'))
  const goes = goingBy(
    plan.pending.map((p) => p.pending).filter((p) => p.kind === 'trash' || p.kind === 'delete'),
  )
  return plan.pages.flatMap(({ page, name, take }) =>
    page.trashed &&
    !page.made &&
    stays(page) &&
    !goes({ ...page, trashed: false }) &&
    (take.length > 0 || page.madeInBoth || plan.conflicts.some((c) => c.key === page.key))
      ? [
          {
            id: `${IN_RECYCLE_BIN}:${page.key}`,
            key: page.key,
            name,
            says: `"${name}" is in the recycle bin in Main; the workspace's changes to it are kept there. Accept "${IN_RECYCLE_BIN}" to go ahead.`,
          },
        ]
      : [],
  )
}

/**
 * The merge's plan. `shared` is where each pending page is in Main now: its
 * parent and its latest event.
 */
export function planWorkspaceMerge(
  pages: readonly WorkspacePageMerge[],
  pending: readonly WorkspacePending[],
  shared: ReadonlyMap<number, InMain>,
  options: MergePlanOptions = {},
): MergePlan {
  const conflicts: MergeConflict[] = []
  const findings: MergeFinding[] = []
  // Pages a workspace made go in before the pages beneath them.
  const ordered = [...pages].sort((a, b) => a.level - b.level)
  const goes = goingBy(pending)
  const planned = ordered.map((page) =>
    planPage(page, conflicts, { ...options, going: goes(page) }),
  )
  for (const plan of planned) {
    const { page } = plan
    if (page.idInUse)
      findings.push({
        id: `id-in-use:${page.key}`,
        key: page.key,
        name: plan.name,
        says: `"${plan.name}" can't be published, because its id is already in use by something else in Main. Make it again, and delete this one.`,
        blocking: true,
      })
    const draftLeft = options.draftsLeft?.has(page.key) && page.sharedHead === page.baseEvent
    if (plan.publish && !draftLeft && draftPublished(page, plan.publish.cultures))
      findings.push({
        id: `${SHARED_DRAFT}:${page.key}`,
        key: page.key,
        name: plan.name,
        says: `Publishing "${plan.name}" also publishes changes made to it in Main that were not published.`,
      })
    if (plan.publish && page.published.base === true && !page.published.theirs)
      findings.push({
        id: `unpublished-since:${page.key}`,
        key: page.key,
        name: plan.name,
        says: `"${plan.name}" was unpublished in Main since; publishing the workspace publishes it again.`,
      })
    else
      for (const c of page.cultures)
        if (c.here && c.base === true && !c.theirs)
          findings.push({
            id: `unpublished-since:${page.key}:${c.iso}`,
            key: page.key,
            name: plan.name,
            says: `"${plan.name}" was unpublished in ${c.iso} in Main since; publishing the workspace publishes it again.`,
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
        ...deletedWith(
          p.pending,
          options.goesWith?.get(p.pending.nodeId) ?? 0,
          options.draftsLost?.get(p.pending.nodeId),
          shared.get(p.pending.nodeId)?.movedTo,
        ),
      })
  for (const p of pendingPlans)
    if (p.pending.kind === 'gone')
      findings.push({
        id: `gone:${p.pending.nodeId}`,
        key: null,
        name: p.pending.name,
        says: `"${p.pending.name}" was deleted in Main; the workspace's changes to it are not published.`,
      })
  return { pages: planned, pending: pendingPlans, conflicts, findings }
}

/** Story 789: what was settled with another scheduled workspace, for one item's field. */
export type SettledFor = (key: string, field: string) => ScheduledAnswer | undefined

export const settledBy = (answers: readonly ScheduledAnswer[]): SettledFor => {
  const held = new Map(answers.map((a) => [`${normaliseUuid(a.key)}|${a.field}`, a]))
  return (key, field) => held.get(`${normaliseUuid(key)}|${field}`)
}

/**
 * Story 789: a page as its answers have it live, before its merge is planned: kept live over
 * another's taking it down, or left live where the other keeps it. Pure.
 */
export function livenessSettled(page: WorkspacePageMerge, settled: SettledFor): WorkspacePageMerge {
  const live = settled(page.key, '@published') ?? settled(page.key, '@deleted')
  if (!live) return page
  if (live.take === 'theirs')
    return {
      ...page,
      published: { ...page.published, mine: page.published.mine || page.published.theirs },
      cultures: page.cultures.map((c) => ({ ...c, mine: c.mine || c.theirs })),
    }
  return {
    ...page,
    published: {
      ...page.published,
      theirs: page.published.theirs || page.published.base === true,
    },
    cultures: page.cultures.map((c) => ({ ...c, theirs: c.theirs || c.base === true })),
  }
}

/**
 * Story 789: a plan with the conflicts settled as it was scheduled taken out: its own value goes
 * over the other's, or the field is left alone. An answer stands while Main has the value it was
 * given for. Pure.
 */
export function settlePlan(
  plan: MergePlan,
  settled: SettledFor,
  shared: ReadonlyMap<number, { parentId: number }>,
): MergePlan {
  const conflicts = plan.conflicts.filter((c) => {
    const answer = settled(c.key, c.field)
    if (!answer || answer.theirs !== valueHash(c.theirs)) return true
    const page = plan.pages.find((p) => p.page.key === c.key)
    const field = page?.page.fields.find((f) => f.field === c.field)
    if (answer.take === 'mine' && page && field) page.take.push(field)
    return false
  })
  const pages = plan.pages.filter(
    ({ page }) => page.made || settled(page.key, '@deleted')?.take !== 'theirs',
  )
  const pending = plan.pending.flatMap((each) => {
    const { key, kind, nodeId } = each.pending
    if (key === null) return [each]
    const answer = settled(key, kind === 'move' ? '@place' : '@deleted')
    if (!answer) return [each]
    if (answer.take === 'theirs') return []
    const stands = kind !== 'move' || answer.theirs === valueHash(shared.get(nodeId)?.parentId)
    return [stands ? { pending: each.pending } : each]
  })
  return { ...plan, pages, pending, conflicts }
}

/**
 * Story 1117: the pages publishing puts up: not live before it, and live after. Library items too
 * where `items`, as for a change made of the times one had (story 1122). Pure.
 */
export function putUpBy(plan: Pick<MergePlan, 'pages'>, items = false): PutUp[] {
  return plan.pages.flatMap(({ page, name, publish }) => {
    if (!publish || (page.kind !== 'document' && !(items && page.kind === 'element'))) return []
    const wasDown = page.made || page.trashed === true
    const liveIn = wasDown ? [] : page.cultures.flatMap((c) => (c.theirs ? [c.iso] : []))
    // Live in Main as a page of no language, it is up already in each it has now.
    if (!wasDown && page.published.theirs && liveIn.length === 0 && !page.liveElsewhere?.length)
      return []
    const cultures = publish.cultures?.filter((iso) => !liveIn.includes(iso)) ?? null
    return cultures === null || cultures.length > 0 ? [{ key: page.key, name, cultures }] : []
  })
}

/** Story 1117: a plan that takes these of its pages down and does nothing else. Pure. */
export function takingDown(plan: MergePlan, pages: readonly PutUp[]): MergePlan {
  const down = new Map(pages.map((p) => [p.key, p]))
  return {
    pages: plan.pages.flatMap((each) => {
      const own = down.get(each.page.key)
      return own
        ? [
            {
              ...each,
              page: { ...each.page, made: false },
              take: [],
              publish: null,
              unpublish: { cultures: own.cultures },
              stays: null,
            },
          ]
        : []
    }),
    pending: [],
    conflicts: [],
    findings: [],
  }
}

/** A field as a person reads it: `its name`, `its template`, `who may see it`, or the property, with its language. */
export function fieldWords(field: string): string {
  if (field === '@name') return 'its name'
  if (field === '@template') return 'its template'
  if (field === '@access') return 'who may see it'
  if (field === '@published') return 'whether it is published'
  if (field === '@place') return 'where it is'
  if (field === '@order') return 'the order of the pages below it'
  if (field === '@deleted') return 'whether it is deleted'
  if (field.startsWith('@name:')) return `its name in ${field.slice(6)}`
  if (field.startsWith('@live:')) return `whether it is published in ${field.slice(6)}`
  const [alias, culture, segment] = field.split('|')
  const where = [culture, segment].filter(Boolean).join(', ')
  return where ? `${alias} (${where})` : String(alias)
}

/** How many items a loss takes something from, by kind. */
export interface LossCounts {
  pages: number
  media: number
  members: number
  libraryItems: number
  /** Stands for all that goes, where more than these goes: it holds only while that is the same. */
  seen?: string
  /** Story 1302: stands for where what goes was moved to, as `seen` does for the rest. */
  place?: string
}

/** Story 842: what an agreement to a loss was to: "p12.m0.u0.l0", and what stands for it all. Pure. */
export const lossVersion = (n: LossCounts): string =>
  `p${n.pages}.m${n.media}.u${n.members}.l${n.libraryItems}${n.seen || n.place ? `.s${n.seen ?? ''}${n.place ?? ''}` : ''}`

const VERSION = /^p(\d+)\.m(\d+)\.u(\d+)\.l(\d+)(?:\.s([0-9a-f]+))?$/

const countsIn = (version: string): number[] | undefined =>
  VERSION.exec(version)?.slice(1, 5).map(Number)

const seenIn = (version: string): string | undefined => VERSION.exec(version)?.[5]

/** Whether no more is lost of any kind now than at a version agreed to; undefined where either is not counted. Pure. */
export function lossWithin(now: string, agreed: string): boolean | undefined {
  const [a, b] = [countsIn(now), countsIn(agreed)]
  if (!a || !b) return undefined
  const seen = seenIn(now)
  return seen ? seen === seenIn(agreed) : a.every((n, at) => n <= (b[at] as number))
}

/**
 * Story 842: whether a loss was accepted: by its id or kind, whatever it takes, or as it was
 * counted then (`<id>@p12.m0.u0.l0`), while it takes no more. Pure.
 */
export function lossAccepted(
  loss: { id: string; kind: string; counts?: LossCounts | undefined },
  accepted: readonly string[],
): boolean {
  if (accepted.includes(loss.id) || accepted.includes(loss.kind)) return true
  const agreed = accepted.flatMap((a) =>
    a.startsWith(`${loss.id}@`) && countsIn(a.slice(loss.id.length + 1))
      ? [a.slice(loss.id.length + 1)]
      : [],
  )
  if (agreed.length === 0) return false
  const { counts } = loss
  return counts === undefined || agreed.some((a) => lossWithin(lossVersion(counts), a))
}

/** Main's unpublished changes to a page that publishing a workspace publishes too. */
export const SHARED_DRAFT = 'publishes-shared-draft'

/** Story 817: an agreement to publish Main's draft of a page as it was, at its latest event. Pure. */
export const draftAgreement = (key: string, event: number | null): string =>
  `${SHARED_DRAFT}:${normaliseUuid(key)}@${event ?? ''}`

const agreementsTo = (key: string, accepted: readonly string[]) => {
  const named = `${SHARED_DRAFT}:${normaliseUuid(key)}@`
  return accepted.filter((a) => a.startsWith(named))
}

/** Story 817: whether an agreement names the draft it was for. Pure. */
export const namesDraft = (accepted: string): boolean =>
  accepted.startsWith(`${SHARED_DRAFT}:`) && accepted.includes('@')

/** Whether a finding was accepted, by its id or its kind; a draft of Main's only as it was agreed to. */
export function acceptedIn(plan: MergePlan, f: MergeFinding, accepted: readonly string[]): boolean {
  if (f.key !== null && f.id.startsWith(`${SHARED_DRAFT}:`)) {
    const named = agreementsTo(f.key, accepted)
    const page = plan.pages.find((p) => normaliseUuid(p.page.key) === normaliseUuid(f.key ?? ''))
    if (named.length > 0)
      return named.includes(draftAgreement(f.key, page?.page.sharedHead ?? null))
  }
  return lossAccepted({ id: f.id, kind: f.id.split(':')[0] as string, counts: f.counts }, accepted)
}

/**
 * Story 817: what is accepted, as a time keeps it: each draft of Main's agreed to by the draft
 * it is now, so an edit to it after is not. Pure.
 */
export function draftsNamed(plan: MergePlan, accepted: readonly string[]): string[] {
  const named = plan.findings.flatMap((f) => {
    if (f.key === null || !f.id.startsWith(`${SHARED_DRAFT}:`) || !acceptedIn(plan, f, accepted))
      return []
    const page = plan.pages.find((p) => normaliseUuid(p.page.key) === normaliseUuid(f.key ?? ''))
    return [draftAgreement(f.key, page?.page.sharedHead ?? null)]
  })
  return [
    ...new Set([
      ...accepted.filter((a) => a !== SHARED_DRAFT && !a.startsWith(`${SHARED_DRAFT}:`)),
      ...named,
    ]),
  ]
}

/** Story 817: what was accepted, with what is accepted now: a draft agreed to again is agreed to as it is. Pure. */
export const acceptedAgain = (kept: readonly string[], asked: readonly string[]): string[] => [
  ...new Set([
    ...kept.filter(
      (a) => !namesDraft(a) || !asked.some((b) => b === SHARED_DRAFT || a.startsWith(`${b}@`)),
    ),
    ...asked,
  ]),
]

/**
 * Story 817: agreements with the draft of a page as it was at `event` where none names one yet,
 * one made before they did included; undefined where nothing changes. Pure.
 */
export function draftPinned(
  accepted: readonly string[],
  key: string,
  event: number | null,
): string[] | undefined {
  if (agreementsTo(key, accepted).length > 0) return undefined
  return [...accepted, draftAgreement(key, event)]
}

/** Story 817: an agreement to a draft moved on to `now`, where it was to the draft at `was`. Pure. */
export function draftMoved(
  accepted: readonly string[],
  key: string,
  was: number | null,
  now: number | null,
): string[] | undefined {
  const named = agreementsTo(key, accepted)
  if (named.length === 0) {
    const plain = `${SHARED_DRAFT}:${normaliseUuid(key)}`
    const agreed = accepted.some(
      (a) => a === SHARED_DRAFT || (!namesDraft(a) && normaliseUuid(a) === plain),
    )
    return agreed ? draftPinned(accepted, key, now) : undefined
  }
  if (!named.includes(draftAgreement(key, was))) return undefined
  return [...accepted.filter((a) => !named.includes(a)), draftAgreement(key, now)]
}

/** What stands in a plan's way, and the item it is about, where it is about one. */
export interface MergeBlocker {
  says: string
  key: string | null
  nodeId?: number
  tells?: Tells
}

/** What stands in a plan's way: conflicts, what is pending and cannot go, blocking findings, and every other not accepted. */
export function mergeBlockersOf(plan: MergePlan, accepted: readonly string[]): MergeBlocker[] {
  return [
    ...plan.conflicts.map((c) => ({
      key: c.key,
      says: `"${c.name}": ${fieldWords(c.field)} was changed in both the workspace and Main.`,
    })),
    ...(plan.linked ?? []).map((c) => ({
      key: c.kind === 'page' ? c.key : null,
      says:
        c.field === undefined
          ? `${c.name} was changed in both the workspace and its copy on ${c.site}.`
          : `"${c.name}": ${fieldWords(c.field)} was changed in both the workspace and its copy on ${c.site}.`,
    })),
    ...plan.pending.flatMap(({ pending, conflict }) =>
      conflict ? [{ key: pending.key, nodeId: pending.nodeId, says: conflict }] : [],
    ),
    ...plan.findings
      .filter((f) => f.blocking || !acceptedIn(plan, f, accepted))
      .map((f) => ({
        key: f.key,
        says: f.says,
        ...(f.tells ? { tells: f.tells } : {}),
        ...(f.id.startsWith('gone:') ? { nodeId: Number(f.id.slice('gone:'.length)) } : {}),
      })),
  ]
}

/** What stands in a plan's way, in words; none where it can go. */
export const mergeBlockers = (plan: MergePlan, accepted: readonly string[]): string[] =>
  mergeBlockersOf(plan, accepted).map((b) => b.says)
