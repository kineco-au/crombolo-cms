/**
 * What was below something a change deleted for good (story 931): which of it comes back when the
 * change is undone, and what is left and why. docs/changes.md, "What was below it".
 */
import type { Principal } from '@crombolo/api-management/domain'
import {
  type DocumentAggregate,
  mediaFiles,
  normaliseUuid,
  SYSTEM_MEDIA_TYPE_KEYS,
} from '@crombolo/core'
import {
  type ChangeItem,
  type Db,
  inChunks,
  NodeRepository,
  type NodeRow,
  REMOVED_BELOW,
  type RemovedTop,
  type RemovedWith,
} from '@crombolo/data'
import { mayOpenAmong } from './workspaces.ts'

/**
 * Why something the change deleted does not come back, or not as open as it was. `hostHeld` is a
 * hostname that does come back in Main, and that a workspace holds none of.
 */
export type Why =
  | 'again'
  | 'bin'
  | 'movedOut'
  | 'file'
  | 'under'
  | 'deleted'
  | 'unknown'
  | 'drafts'
  | 'rule'
  | 'ruleChanged'
  | 'unsure'
  | 'unsureFile'
  | 'host'
  | 'hostLanguage'
  | 'hostHeld'
  | 'folder'
  | 'folderStays'
  | 'outOfFolder'
  | 'binAlone'
  | 'binWith'
  | 'fromBin'
  | 'versions'
  | 'madeHere'
  | 'down'
  | 'nameBack'

export interface Left {
  key: string
  name: string
  why: Why
}

export const nameOfDocument = (doc: Pick<DocumentAggregate, 'variants' | 'key'>): string =>
  (doc.variants.find((v) => v.culture === null) ?? doc.variants[0])?.name ?? doc.key

const keyOfItem = (item: Pick<ChangeItem, 'path'>) =>
  normaliseUuid(item.path.slice(item.path.indexOf('/') + 1))

/** What a change keeps of what was below what it deleted, by key. */
export const belowIn = (items: readonly ChangeItem[]): Map<string, RemovedWith> =>
  new Map(
    items.flatMap((item) =>
      item.class === REMOVED_BELOW && item.before
        ? [[keyOfItem(item), JSON.parse(item.before) as RemovedWith] as const]
        : [],
    ),
  )

const parentOf = (was: Pick<DocumentAggregate, 'parentKey'>) =>
  was.parentKey ? normaliseUuid(was.parentKey) : null

/** Which of `tops` each of these is below, by key; absent where it is below none of them. */
export function topOfEach(
  below: ReadonlyMap<string, Pick<DocumentAggregate, 'parentKey'>>,
  tops: ReadonlySet<string>,
): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, was] of below) {
    const seen = new Set([key])
    let above = parentOf(was)
    while (above && !tops.has(above) && !seen.has(above)) {
      seen.add(above)
      const next = below.get(above)
      above = next ? parentOf(next) : null
    }
    if (above && tops.has(above)) out.set(key, above)
  }
  return out
}

/** How many are below each of those they are under, by its key. */
export function countsOf(tops: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>()
  for (const top of tops) out.set(top, (out.get(top) ?? 0) + 1)
  return out
}

/** Whether a site still has a file, by its address. */
export type HoldsFile = (src: string) => Promise<boolean>

const fileGone = async (was: DocumentAggregate, holds: HoldsFile): Promise<boolean> => {
  for (const { src } of mediaFiles(was.values)) if (!(await holds(src))) return true
  return false
}

/** A page or a media folder: what may have had others below it. */
const mayHoldOthers = (kind: string, was: DocumentAggregate) =>
  kind === 'document' ||
  (kind === 'media' && normaliseUuid(was.contentTypeKey) === SYSTEM_MEDIA_TYPE_KEYS.Folder)

/**
 * Of what the change deleted for good, `tops` and all that was below them: what comes back,
 * parents first, and what is left. One made again since is left where it is, and what was below
 * it comes back there.
 */
export async function whatComesBack(
  db: Db,
  principal: Principal,
  tops: ReadonlyArray<{ key: string; kind: string; was: RemovedTop }>,
  below: ReadonlyMap<string, RemovedWith>,
  /** The items the change says something of itself. */
  own: ReadonlySet<string>,
  holds: HoldsFile,
  /** What comes out of the recycle bin with it, by key (story 934). */
  out: ReadonlySet<string>,
): Promise<{ back: Array<{ key: string; was: RemovedWith }>; left: Left[] }> {
  const nodes = new Map<string, NodeRow>()
  const keys = [
    ...below.keys(),
    ...[...below.values()].flatMap((was) => parentOf(was) ?? []),
    ...tops.flatMap(({ was }) => was.inBin ?? []).map(normaliseUuid),
  ]
  for (const some of inChunks(new Set(keys)))
    for (const node of await new NodeRepository(db).byKeys(some))
      nodes.set(normaliseUuid(node.key), node)

  const left: Left[] = []
  const back: Array<{ key: string; was: RemovedWith }> = []
  /** Whether something may come back beneath each. */
  const holdsOthers = new Map<string, boolean>()
  for (const { key, kind, was } of tops) {
    const gone = kind === 'media' && (await fileGone(was, holds))
    holdsOthers.set(key, !gone)
    if (was.madeHere) {
      holdsOthers.set(key, false)
      left.push({ key, name: nameOfDocument(was), why: 'madeHere' })
    } else if (gone) left.push({ key, name: nameOfDocument(was), why: 'file' })
    else if (!was.below && mayHoldOthers(kind, was))
      left.push({ key, name: nameOfDocument(was), why: 'unknown' })
  }
  const settle = async (key: string): Promise<boolean> => {
    const known = holdsOthers.get(key)
    if (known !== undefined) return known
    const was = below.get(key)
    const node = nodes.get(key)
    if (!was) return node !== undefined && (!node.trashed || out.has(key))
    const leave = (why: Why, name = nameOfDocument(was)) => left.push({ key, name, why })
    // Set before what is above it is asked, so nothing kept in a circle is asked for ever.
    holdsOthers.set(key, false)
    const parent = parentOf(was)
    if (node) {
      leave(node.trashed ? 'bin' : 'again', node.text ?? undefined)
      holdsOthers.set(key, !node.trashed)
      return !node.trashed
    }
    if (was.madeHere) leave('madeHere')
    else if (parent !== null && !(await settle(parent))) leave('under')
    else if (was.kind === 'media' && (await fileGone(was, holds))) leave('file')
    else {
      back.push({ key, was })
      holdsOthers.set(key, true)
    }
    return holdsOthers.get(key) === true
  }
  for (const key of below.keys()) await settle(key)

  for (const key of new Set(tops.flatMap(({ was }) => (was.inBin ?? []).map(normaliseUuid)))) {
    const node = nodes.get(key)
    if (node?.trashed && node.parentId <= 0 && !own.has(key))
      left.push({ key, name: node.text ?? key, why: 'bin' })
  }
  // One that stands is named by where it is now, to whoever may open it there.
  const standing = left.filter(({ why }) => why === 'again' || why === 'bin')
  const open = await mayOpenAmong(
    db,
    principal,
    standing.map(({ key }) => key),
  )
  return {
    back,
    left: left.filter((one) => !standing.includes(one) || open.has(one.key)),
  }
}

const NAMED = 3
const listed = (names: readonly string[]): string => {
  const said = names.slice(0, NAMED).map((name) => `"${name}"`)
  const more = names.length - said.length
  if (more > 0) return `${said.join(', ')} and ${more} more`
  return said.length < 2 ? (said[0] ?? '') : `${said.slice(0, -1).join(', ')} and ${said.at(-1)}`
}

const LEFT_SAID: ReadonlyArray<[Why, (names: string) => string]> = [
  ['again', (names) => `Left as it is, as it has been made again: ${names}.`],
  ['bin', (names) => `Left in the recycle bin: ${names}.`],
  [
    'movedOut',
    (names) => `Left where it is, as it has been moved out of the recycle bin since: ${names}.`,
  ],
  [
    'down',
    (names) => `Not live again, as it is in the recycle bin: ${names}. Publish it once it is out.`,
  ],
  ['nameBack', (names) => `Has the name it had before: ${names}.`],
  ['madeHere', (names) => `Not back, as this change made it too: ${names}.`],
  ['file', (names) => `Not back, as its file was deleted for good: ${names}.`],
  ['under', (names) => `Not back, as what it was below isn’t back: ${names}.`],
  ['deleted', (names) => `Not back, as it has been deleted for good since: ${names}.`],
  [
    'unknown',
    (names) =>
      `Anything that was below ${names} doesn’t come back: this was deleted before changes kept that.`,
  ],
  [
    'drafts',
    (names) =>
      `Anything live below ${names} comes back as a draft: this was deleted before changes kept that.`,
  ],
  [
    'binAlone',
    (names) => `Back in the recycle bin by itself, not in what it was in there: ${names}.`,
  ],
  ['folderStays', (names) => `Left as it is, as something else is in it now: ${names}.`],
  ['outOfFolder', (names) => `To the recycle bin by itself, without what it is in: ${names}.`],
  ['ruleChanged', (names) => `Left as it is, as it has been changed since: who may see ${names}.`],
  ['rule', (names) => `Back as a draft, as who could see it can’t be put back: ${names}.`],
  [
    'unsure',
    (names) =>
      `Back as a draft, as this was deleted before changes kept who may see a page: ${names}.`,
  ],
  [
    'unsureFile',
    (names) =>
      `Back, but closed to visitors, as this was deleted before changes kept who may see a file: ${names}.`,
  ],
]
const HOSTS_SAID: typeof LEFT_SAID = [
  ['host', (names) => `Hostnames another page has now, so not put back: ${names}.`],
  ['hostLanguage', (names) => `Hostnames whose language is gone, so not put back: ${names}.`],
]

/** What an undo in Main, or in a workspace, leaves, and why, in a sentence each. Pure. */
export function leftSaid(left: readonly Left[], inWorkspace: boolean): string[] {
  const named = (...whys: Why[]) =>
    left.flatMap(({ why, name }) => (whys.includes(why) ? [name] : []))
  const said = [...LEFT_SAID, ...(inWorkspace ? [] : HOSTS_SAID)].flatMap(([why, says]) => {
    const names = named(why)
    return names.length > 0 ? [says(listed(names))] : []
  })
  if (inWorkspace) {
    const fromBin = named('fromBin')
    if (fromBin.length > 0)
      said.push(`Not back in the recycle bin, as that is done in Main only: ${listed(fromBin)}.`)
    const versions = named('versions')
    if (versions.length > 0)
      said.push(
        `Back without its earlier versions, as a workspace holds none: ${listed(versions)}.`,
      )
    const alone = named('binWith')
    if (alone.length > 0)
      said.push(
        `Left where it is in the recycle bin, as it is moved there in Main only: ${listed(alone)}.`,
      )
    const folders = named('folder')
    if (folders.length > 0)
      said.push(`These folders stay, as folders are changed in Main only: ${listed(folders)}.`)
    const hosts = named('host', 'hostLanguage', 'hostHeld')
    return hosts.length === 0
      ? said
      : [...said, `A workspace holds no hostnames, so these are not put back: ${listed(hosts)}.`]
  }
  return said
}
