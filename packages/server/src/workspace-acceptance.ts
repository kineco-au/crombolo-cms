/**
 * Story 842: what publishing a workspace loses, removes or renames, and whether each has been
 * accepted: by its sender as it was sent, or by an approver's mark. docs/workflows.md, "What must
 * be accepted".
 */
import {
  draftAgreement,
  IN_RECYCLE_BIN,
  KEEP_IT_THERE,
  type LossCounts,
  lossAccepted,
  lossVersion,
  lossWithin,
  type MergePlan,
  namesDraft,
  SHARED_DRAFT,
} from '@crombolo/content'
import { CHANGE_CLASSES, normaliseUuid } from '@crombolo/core'
import type { AffectedItems, WorkspaceMark } from '@crombolo/data'
import { titleOf } from './workspace-losses.ts'

/** Something publishing a workspace asks to be accepted. */
export interface Loss extends Partial<AffectedItems> {
  id: string
  kind: string
  /** In a few words, "Subtitle removed from Article". */
  title: string
  /** What goes with it, "12 pages lose their subtitle, 2 edited", or "No pages". */
  loses?: string
  /** Story 1244: how many entries answer the field, or were sent with the type; not weighed as it is accepted. */
  entries?: number
  /** What puts it back as Main has it: every change to its file, or to its page. */
  undo?: { path?: string; page?: string; name: string }
  /** What accepting it as it is now is sent as: its id alone accepts it whatever goes with it. */
  accept?: string
  /** The sentence the command line and a refusal say it in. */
  says: string
}

/** A loss as the server weighs it. */
export interface WeighedLoss extends Loss {
  /** What `version` ends with, where more goes than is counted. */
  seen?: string
  /** What `version` ends with too, where what goes was moved since (story 1302). */
  place?: string
  /** What accepting it accepts: its counts, or the draft it publishes; '' for its name alone. */
  version: string
  /** The page it deletes, which the approval of that page's workflow decides. */
  deletes?: string
}

/** The `kind` an approver's mark of a loss is kept under, beside the items' own. */
export const LOSS_MARK = 'loss'

/** "12 pages, 1 media item"; empty for none. */
const countWords = ({ pages, media, members, libraryItems }: LossCounts): string =>
  (
    [
      [pages, 'page', 'pages'],
      [media, 'media item', 'media items'],
      [members, 'member', 'members'],
      [libraryItems, 'Library item', 'Library items'],
    ] as const
  )
    .flatMap(([n, one, many]) => (n ? [`${n} ${n === 1 ? one : many}`] : []))
    .join(', ')

/** The key a mark of it is kept under, within the column's length. */
export const lossKey = (id: string): string =>
  id.length <= 255
    ? id
    : `${id.slice(0, 200)}#${new Bun.CryptoHasher('sha1').update(id).digest('hex')}`

export const countsOf = (
  item: Partial<AffectedItems> & { seen?: string; place?: string },
): LossCounts | undefined =>
  item.pages === undefined
    ? undefined
    : {
        pages: item.pages,
        media: item.media ?? 0,
        members: item.members ?? 0,
        libraryItems: item.libraryItems ?? 0,
        ...(item.seen ? { seen: item.seen } : {}),
        ...(item.place ? { place: item.place } : {}),
      }

/** The kinds of loss that are a page's, beside those of the definitions and files. */
const OF_PAGES: ReadonlySet<string> = new Set([
  SHARED_DRAFT,
  'unpublished-since',
  'gone',
  IN_RECYCLE_BIN,
])

const OF_ITEM: Partial<Record<string, (name: string) => string>> = {
  'page-deleted': (name) => `${name} deleted`,
  [IN_RECYCLE_BIN]: (name) => `${name} is in the recycle bin`,
}

/** Story 913: "12 pages go with it"; nothing where none do. Story 926: so do newer drafts. */
function goingWords(counts: LossCounts, also?: string): { loses?: string } {
  const { loses } = alongWords(counts)
  return also ? { loses: loses ? `${loses}. ${also}` : also } : loses ? { loses } : {}
}

function alongWords(counts: LossCounts): { loses?: string } {
  const said = countWords(counts)
  if (said === '') return counts.seen ? { loses: 'Changes not published go with it' } : {}
  const one = counts.pages + counts.media + counts.libraryItems === 1
  return {
    loses: `${said} ${one ? 'goes' : 'go'} with it${counts.seen ? ', and changes not published' : ''}`,
  }
}

export const withoutAccept = (says: string) =>
  says.replace(/ Accept "[^"]*"(?: or "[^"]*")? to .*$/s, '')

/** Everything a workspace's publish asks to be accepted; what refuses it outright is not among it. */
export function lossesOf(
  plan: MergePlan,
  items: ReadonlyArray<
    Partial<AffectedItems> & {
      id: string
      kind: string
      accept: boolean
      says: string
      title?: string
      loses?: string
      entries?: number
      seen?: string
      file?: { path: string; name: string }
    }
  >,
): WeighedLoss[] {
  const out: WeighedLoss[] = []
  const conflicted = new Set(plan.conflicts.map((c) => normaliseUuid(c.key)))
  for (const item of items) {
    if (!item.accept) continue
    const counts = countsOf(item)
    out.push({
      id: item.id,
      kind: item.kind,
      title: titleOf(item),
      says: item.says,
      ...(item.loses === undefined ? {} : { loses: item.loses }),
      ...(item.entries === undefined ? {} : { entries: item.entries }),
      ...(item.file ? { undo: item.file } : {}),
      ...(counts
        ? {
            ...counts,
            livePages: item.livePages ?? 0,
            liveLibraryItems: item.liveLibraryItems ?? 0,
            ...(item.does ? { does: item.does } : {}),
          }
        : {}),
      version: counts ? lossVersion(counts) : '',
    })
  }
  for (const f of plan.findings) {
    if (f.blocking) continue
    const kind = f.id.split(':')[0] as string
    const says = withoutAccept(f.says)
    const page = f.key === null ? undefined : normaliseUuid(f.key)
    // Settled first, a draft of Main's is taken or replaced by that.
    if (kind === SHARED_DRAFT && page && conflicted.has(page)) continue
    const draft =
      kind === SHARED_DRAFT && page
        ? plan.pages.find((p) => normaliseUuid(p.page.key) === page)?.page.sharedHead
        : undefined
    out.push({
      id: f.id,
      kind,
      title: f.title ?? OF_ITEM[kind]?.(f.name) ?? titleOf({ says }),
      says,
      ...(page ? { undo: { page, name: f.name } } : {}),
      ...(f.counts
        ? { ...f.counts, ...goingWords(f.counts, f.counts.place ? KEEP_IT_THERE : undefined) }
        : {}),
      version: f.counts
        ? lossVersion(f.counts)
        : draft === undefined || draft === null
          ? ''
          : String(draft),
      ...(kind === 'page-deleted' && page ? { deletes: page } : {}),
    })
  }
  return out
}

/** A loss as it is answered, without what only the server weighs. */
export const shownLoss = ({
  version,
  deletes: _deletes,
  seen: _seen,
  place: _place,
  ...loss
}: WeighedLoss): Loss => ({
  ...loss,
  accept: agreementTo(loss, version),
})

/** What accepting a loss at a version is kept as; what a publish asked with it accepts. */
export const agreementTo = (loss: Pick<WeighedLoss, 'id' | 'kind'>, version: string): string =>
  version === ''
    ? loss.id
    : loss.kind === SHARED_DRAFT
      ? draftAgreement(loss.id.slice(SHARED_DRAFT.length + 1), Number(version))
      : `${loss.id}@${version}`

/** Whether what was accepted at a version still covers a loss as it is now. */
const covers = (loss: WeighedLoss, version: string) =>
  lossWithin(loss.version, version) ?? loss.version === version

/** Whether a loss is among what was accepted with the workspace, by its sender or as it was approved. */
export function acceptedWith(loss: WeighedLoss, accepted: readonly string[]): boolean {
  if (loss.kind === SHARED_DRAFT) {
    const named = accepted.filter((a) => namesDraft(a) && a.startsWith(`${loss.id}@`))
    if (named.length > 0) return named.includes(agreementTo(loss, loss.version))
  }
  return lossAccepted({ ...loss, counts: countsOf(loss) }, accepted)
}

/**
 * What is accepted, as a request or a time keeps it: each loss as it is now, so that it covers no
 * more than was seen, and nothing by a kind that would take in one found later.
 */
export function agreedNow(losses: readonly WeighedLoss[], accepted: readonly string[]): string[] {
  const kindOf = (a: string) => a.split(':')[0] as string
  const isLoss = (a: string) => kindOf(a) in CHANGE_CLASSES || OF_PAGES.has(kindOf(a))
  return [
    ...new Set([
      ...accepted.filter((a) => !isLoss(a)),
      ...losses
        .filter((loss) => acceptedWith(loss, accepted))
        .map((loss) => agreementTo(loss, loss.version)),
    ]),
  ]
}

/** Whoever accepted or rejected a loss, and when. */
export interface LossMark {
  by: { key: string; name: string }
  at: string
  note: string | null
}

/** A loss as a request shows it to one person. */
export interface LossShown extends Loss {
  /** Who accepted it as it is now, their own mark first; null while nobody has. */
  accepted: LossMark | null
  /** Who rejected it, unless it takes less than it did then. */
  rejected: LossMark | null
  /** The mark standing at a stage this person decides. */
  mine: 'accepted' | 'rejected' | null
  /** Accepted when it took less: what it was, "12 pages". */
  was: string | null
}

const wasWords = (version: string): string => {
  const [pages = 0, media = 0, members = 0, libraryItems = 0] =
    version.match(/\d+/g)?.map(Number) ?? []
  return countWords({ pages, media, members, libraryItems }) || 'No pages'
}

/** Marks and what was sent, read as each loss's state. */
export function lossStates(
  losses: readonly WeighedLoss[],
  held: {
    marks: readonly WorkspaceMark[]
    accepted: readonly string[]
    /** Whoever sent it, for what they accepted as they did. */
    sent: { by: { key: string; name: string }; at: string }
    person(key: string): { key: string; name: string }
    /** Whether a mark is at a stage the reader decides. */
    mine?(mark: WorkspaceMark): boolean
  },
): LossShown[] {
  return losses.map((now) => {
    const loss = shownLoss(now)
    const marks = held.marks
      .filter((m) => m.itemKind === LOSS_MARK && m.itemKey === lossKey(loss.id))
      .sort((a, b) => b.markedAt.getTime() - a.markedAt.getTime())
    const said = (m: WorkspaceMark): LossMark => ({
      by: held.person(m.markedBy),
      at: m.markedAt.toISOString(),
      note: m.note,
    })
    const accepts = marks.filter((m) => m.mark === 'accepted')
    const accepting = accepts.filter((m) => covers(now, m.version))
    // One that takes less than was rejected is not what was rejected.
    const rejecting = marks.filter(
      (m) => m.mark === 'rejected' && covers({ ...now, version: m.version }, now.version),
    )
    const own = (some: readonly WorkspaceMark[]) => some.find((m) => held.mine?.(m) === true)
    const bySender = acceptedWith(now, held.accepted) ? { ...held.sent, note: null } : null
    const accepted = own(accepting) ?? accepting[0]
    const outgrown = accepted || bySender ? undefined : accepts[0]?.version
    const sentAs = held.accepted.find((a) => a.startsWith(`${loss.id}@p`))
    const was = accepted || bySender ? undefined : (outgrown ?? sentAs?.slice(loss.id.length + 1))
    const rejected = own(rejecting) ?? rejecting[0]
    return {
      ...loss,
      accepted: accepted ? said(accepted) : bySender,
      rejected: rejected ? said(rejected) : null,
      mine: own(rejecting) ? 'rejected' : own(accepting) ? 'accepted' : null,
      was: was?.startsWith('p') ? wasWords(was) : null,
    }
  })
}

/** Everything accepted of a request, to keep with it as it is approved: its sender's, and the marks. */
export function agreedByAll(
  losses: readonly WeighedLoss[],
  accepted: readonly string[],
  marks: readonly WorkspaceMark[],
  /** What is deleted under a workflow asked, which its approval accepts. */
  deleted: ReadonlySet<string>,
  /** The request approved: its approvals say how much was to go with each. */
  request?: number,
): string[] {
  const decides = (loss: WeighedLoss) => loss.deletes !== undefined && deleted.has(loss.deletes)
  /** Story 925: a deletion at the counts it was approved at. */
  const approvals = (loss: WeighedLoss) =>
    marks.filter(
      (m) =>
        m.itemKind === LOSS_MARK &&
        m.mark === 'accepted' &&
        m.itemKey === lossKey(loss.id) &&
        m.requestId === request,
    )
  const marked = losses.flatMap((loss) =>
    marks
      .filter(
        (m) =>
          m.itemKind === LOSS_MARK &&
          m.mark === 'accepted' &&
          m.itemKey === lossKey(loss.id) &&
          !decides(loss) &&
          covers(loss, m.version),
      )
      .map((m) => agreementTo(loss, m.version)),
  )
  const approved = losses.filter((l) => decides(l) && approvals(l).length > 0)
  // One approved before its counts were kept is agreed to as it is now.
  const decided = losses
    .filter(decides)
    .flatMap((l) =>
      approved.includes(l)
        ? approvals(l).map((m) => agreementTo(l, m.version))
        : [agreementTo(l, l.version)],
    )
  const bySender = (a: string) => approved.some((l) => a === l.id || a.startsWith(`${l.id}@`))
  // A draft agreed to again since it was sent is agreed to as it is now.
  const again = (a: string) =>
    namesDraft(a) && marked.some((m) => namesDraft(m) && m.split('@')[0] === a.split('@')[0])
  return [...new Set([...accepted.filter((a) => !again(a) && !bySender(a)), ...marked, ...decided])]
}
