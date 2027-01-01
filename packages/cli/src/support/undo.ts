/**
 * Undoing a change from the command line (story 353): a page's history, its
 * versions rolled back and kept, and the recycle bin, on this site's database or,
 * with --profile, on a hosted site through the remote protocol. Both go through
 * the operations the back office uses.
 */
import type { MadeChange, Refusal } from '@crombolo/content'
import type { RestoreNote, RollbackPlan } from '@crombolo/core'
import { type Db, DocumentRepository, looksLikeKey, type NameTaken } from '@crombolo/data'
import {
  type BinItem,
  type BinKind,
  binKindsOf,
  binMatches,
  binTold,
  bootstrapDatabase,
  type Compared,
  compareVersions,
  type HistoryEntry,
  type HistoryMerge,
  type HistoryShow,
  type HistoryVersion,
  type ItemHistory,
  itemHistory,
  LIBRARY_RECYCLE_BIN,
  type Opens,
  opensInBin,
  type PageVersion,
  pageVersion,
  placeGone,
  refuseWhereLocked,
  siteDocumentOperations,
  siteElementOperations,
  siteMediaOperations,
  wentWith,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { type HostedSite, hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { RemoteError } from '../remote/client.ts'
import { approvalHint, commandActor, signedInPerson } from './acting.ts'
import { laterPlace } from './hosted-workspace.ts'
import { refusalWords, workspaceForPages, workspaceUnopened } from './in-workspace.ts'
import { inLibrary, isLibraryTop, resolveLibrary } from './library.ts'
import { historyNow } from './names-before.ts'
import { connectSite, needEnvironment } from './remote.ts'
import type { Io } from './site.ts'
import { siteConfig } from './site.ts'
import { resolveItem, resolvePlace, TOP } from './tree.ts'

export type { BinItem, Compared, HistoryEntry, HistoryVersion, ItemHistory, PageVersion }

/** A site from before 0.108.0 names no workspaces. */
type History = Omit<ItemHistory, 'workspaces'> & { workspaces?: HistoryMerge[] }

/** Story 592: what a rollback brings back: everything, languages, or chosen properties. */
export interface RollbackScope {
  cultures?: string[]
  properties?: Array<{ alias: string; culture: string | null }>
}

/** The place an item is restored to: null for the top level. */
export type Place = { key: string; name: string } | null

/** What restoring came to: done, or a large media branch still being restored. */
export interface Restored {
  queued?: string
}

export interface UndoSite {
  /** Story 691: the workspace it works in, named by `--workspace`; undefined for Main. */
  workspace?: { name: string }
  /** Refused on this folder's site where its content is locked; a hosted one refuses by itself. */
  mayChange(): void
  history(page: string, show?: HistoryShow): Promise<History>
  version(id: string, diff: boolean): Promise<PageVersion>
  compare(
    page: History['page'],
    from: string,
    to: string | undefined,
    show: HistoryShow,
  ): Promise<Compared>
  /** What a rollback would do (story 599); undefined from a site too old to say. */
  plan(page: History['page'], id: string, scope: RollbackScope): Promise<RollbackPlan | undefined>
  rollback(
    page: History['page'],
    id: string,
    options: { publish: boolean; skipApproval: boolean } & RollbackScope,
  ): Promise<Renamed>
  keep(id: string, keep: boolean): Promise<void>
  /** What is in them, and how many more whoever asks may not open. */
  bin(kinds: readonly BinKind[], olderThanDays?: number): Promise<Binned>
  /** Story 1150: refuses one that went to the bin with something else, naming that. */
  refuseWentWith(key: string, kinds: readonly BinKind[]): Promise<void>
  place(kind: BinKind, ref: string): Promise<Place>
  restore(io: Io, item: BinItem, to: Place | undefined): Promise<PutBack>
}

interface Binned {
  items: BinItem[]
  hidden: number
}

/** Story 739: a page put back beside one of its name: what it is called now, and why. */
export interface Renamed {
  name?: string
  warnings?: string[]
}

/** The change a restore made, where the site says one. */
interface PutBack extends Renamed {
  change?: MadeChange
}

const renamed = (done: { named?: NameTaken[]; warnings?: string[] }): Renamed =>
  done.named?.[0] ? { name: done.named[0].name, warnings: done.warnings } : {}

/** What each part needs of a hosted site, in the words its refusal uses. */
const CAPABILITIES = {
  'content-history': 'see and roll back the history of pages',
  'recycle-bin': 'restore from its recycle bin',
} as const

const NOT_PUBLISHED = 'It was rolled back to a draft, and not published:'

function refusal(result: Refusal & { blocked?: Array<{ key: string; reasons: string[] }> }) {
  return new CliError(
    result.kind === 'notFound' ? 'not_found' : 'refused',
    result.kind === 'needsApproval' ? approvalHint(result.reason) : refusalWords(result),
    result.blocked ? { details: result.blocked.flatMap((b) => b.reasons) } : undefined,
  )
}

/**
 * Story 691: the workspace `--workspace` names, for history and rollback: read where only
 * reading, opened where a rollback names one there is none of.
 */
export interface UndoWorkspace {
  named: string
  reading: boolean
  dryRun?: boolean
}

/** Of the recycle bins asked for, those whoever is signed in may see; refused with none. */
function binsSeen(kinds: readonly BinKind[]): BinKind[] {
  const person = signedInPerson()
  const seen = kinds.filter((kind) => !person || binKindsOf(person).includes(kind))
  if (seen.length === 0)
    throw new CliError(
      'refused',
      `You may not see the ${kinds.length === 1 ? `${kinds[0]} ` : ''}recycle bin here`,
    )
  return seen
}

/** What whoever is signed in may open; everything with nobody. */
function opensHere(db: Db): Opens | undefined {
  const person = signedInPerson()
  return person && ((nodes) => opensInBin(db, person, nodes))
}

/** Runs `work` on the site chosen: this one, a folder profile's, or a hosted one. */
export async function withUndo<T>(
  flags: ProfileFlagValues,
  needs: keyof typeof CAPABILITIES,
  work: (site: UndoSite) => Promise<T>,
  inWorkspace?: UndoWorkspace,
): Promise<T> {
  const hosted = hostedOrHere(flags)
  if (hosted) return work(await hostedUndo(hosted, needs, inWorkspace))
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const workspace = inWorkspace
      ? inWorkspace.dryRun
        ? (await workspaceUnopened(db, config, inWorkspace.named)).workspace
        : await workspaceForPages(db, config, inWorkspace.named, { reading: inWorkspace.reading })
      : undefined
    const scoped = workspace ? { workspace } : {}
    return await work({
      mayChange: () => refuseWhereLocked(config),
      workspace: workspace ? { name: workspace.name } : undefined,
      async history(ref, show = 'all') {
        // Story 592: a Library item, named library:/…, has a history as a page has.
        const node = (await inLibrary(db, ref, workspace?.id))
          ? await resolveLibrary(db, ref, workspace?.id)
          : await resolveItem(db, 'content', ref, workspace?.id)
        const found = node
          ? await itemHistory(db, node.key, { show, workspace: workspace?.id })
          : undefined
        if (!found) throw new CliError('not_found', `"${ref}" is not a page or a Library item.`)
        return found
      },
      async compare(page, from, to, show) {
        const found = await compareVersions(db, page.key, from, to, show, workspace?.id)
        if (!found)
          throw new CliError(
            'not_found',
            `"${page.name}" has no version ${from}${to ? ` or ${to}` : ''}.`,
          )
        return found
      },
      async version(id, diff) {
        const shown = await pageVersion(db, id, { diff, workspace: workspace?.id })
        if (!shown) throw new CliError('not_found', `There is no version ${id}.`)
        return shown
      },
      async plan(page, id, scope) {
        const actor = commandActor()
        const planned =
          page.kind === 'element'
            ? await (await siteElementOperations(db, config, scoped)).rollbackPlan(actor, id, scope)
            : await (await siteDocumentOperations(db, config, scoped)).operations.rollbackPlan(
                actor,
                id,
                scope,
              )
        if (!planned.ok) throw refusal(planned)
        return planned.plan
      },
      async rollback(page, id, options) {
        const actor = commandActor({ skipApproval: options.skipApproval })
        const scope = {
          ...(options.cultures ? { cultures: options.cultures } : {}),
          ...(options.properties ? { properties: options.properties } : {}),
        }
        if (page.kind === 'element') {
          const elements = await siteElementOperations(db, config, scoped)
          const rolled = await elements.rollback(actor, id, scope)
          if (!rolled.ok) throw refusal(rolled)
          if (!options.publish) return {}
          const published = await elements.publish(actor, page.key, null)
          if (!published.ok)
            throw refusal({ ...published, reason: `${NOT_PUBLISHED} ${published.reason}` })
          return {}
        }
        const { operations } = await siteDocumentOperations(db, config, scoped)
        const rolled = await operations.rollback(actor, id, { overwrite: true }, scope)
        if (!rolled.ok) throw refusal(rolled)
        if (!options.publish) return renamed(rolled)
        const published = await operations.publishMany(actor, [page.key], null, 'publish')
        if (!published.ok)
          throw refusal({ ...published, reason: `${NOT_PUBLISHED} ${published.reason}` })
        return renamed(rolled)
      },
      async keep(id, keep) {
        if (
          !(await new DocumentRepository(db, { workspace: workspace?.id }).setPreventCleanup(
            id,
            keep,
          ))
        )
          throw new CliError('not_found', `There is no version ${id}.`)
      },
      bin: (kinds, olderThanDays) =>
        binTold(db, {
          opens: opensHere(db),
          kinds: binsSeen(kinds),
          ...(olderThanDays !== undefined ? { olderThanDays } : {}),
          recycleBinDays: config.recycleBinDays,
        }),
      async refuseWentWith(key, kinds) {
        const nested = await wentWith(db, key, binsSeen(kinds), opensHere(db))
        if (nested) throw new CliError('refused', nested.says)
      },
      async place(kind, ref) {
        const node =
          kind !== 'library'
            ? await resolvePlace(db, kind, ref)
            : ref.trim() === TOP
              ? null
              : await resolveLibrary(db, ref)
        return node ? { key: node.key, name: node.text ?? node.key } : null
      },
      async restore(_io, item, to) {
        const actor = commandActor()
        const target = to === undefined ? undefined : (to?.key ?? null)
        const done =
          item.kind === 'media'
            ? await (await siteMediaOperations(db, config)).restore(actor, item.key, target)
            : item.kind === 'library'
              ? await (await siteElementOperations(db, config))[
                  item.folder ? 'restoreFolder' : 'restore'
                ](actor, item.key, target)
              : await (await siteDocumentOperations(db, config)).operations.restore(
                  actor,
                  item.key,
                  target,
                )
        if (!done.ok) throw refusal(done)
        return { name: done.named?.[0]?.name, warnings: done.warnings, change: done.change }
      },
    })
  } finally {
    await db.close()
  }
}

const POLL_MS = 2_000

async function hostedUndo(
  site: HostedSite,
  needs: keyof typeof CAPABILITIES,
  inWorkspace?: UndoWorkspace,
): Promise<UndoSite> {
  const { discovery, client: connected, environment } = await connectSite(site)
  if (!discovery.capabilities?.includes(needs))
    throw new CliError(
      'refused',
      `This site needs a newer crombolo to ${CAPABILITIES[needs]} from the command line.`,
      { hint: `${discovery.name} has to be upgraded first.` },
    )
  const env = `environments/${needEnvironment(environment, discovery)}`
  let place: Record<string, string> = {}
  const client = {
    json: <T>(path: string, init: RequestInit = {}) =>
      connected.json<T>(path, {
        ...init,
        headers: { ...(init.headers as Record<string, string> | undefined), ...place },
      }),
  }
  const send = async <T>(path: string, method: string, body?: unknown): Promise<T> => {
    try {
      return await client.json<T>(`${env}/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      })
    } catch (error) {
      if (error instanceof RemoteError && error.problem.code === 'needs-approval')
        throw new CliError('refused', approvalHint(error.problem.title))
      if (error instanceof RemoteError && error.problem.hint)
        throw new CliError('refused', error.problem.title, { hint: error.problem.hint })
      throw error
    }
  }
  place = await laterPlace(discovery, send, inWorkspace?.named, inWorkspace)
  const isMain = inWorkspace?.named.trim().toLowerCase() === 'main'
  const byKey = (ref: string, what: string) => {
    if (!looksLikeKey(ref.trim()))
      throw new CliError('usage', `On a hosted site, name ${what} by its uuid.`, {
        hint: '`crombolo content find --profile <name>` gives each page’s.',
      })
    return ref.trim().toLowerCase()
  }
  return {
    mayChange() {},
    workspace: inWorkspace && !isMain ? { name: inWorkspace.named } : undefined,
    history: async (ref, show = 'all') =>
      historyNow(
        await client.json<History>(
          `${env}/content/${byKey(ref, 'the page')}/history${show === 'all' ? '' : `?show=${encodeURIComponent(show)}`}`,
        ),
      ),
    compare: (page, from, to, show) =>
      client.json<Compared>(
        `${env}/content/${page.key}/compare?${new URLSearchParams({
          from,
          ...(to ? { to } : {}),
          ...(show === 'all' ? {} : { show }),
        })}`,
      ),
    version: (id, diff) =>
      client.json<PageVersion>(`${env}/content/versions/${id}${diff ? '?diff=true' : ''}`),
    async plan(_page, id, scope) {
      try {
        return await send<RollbackPlan>(`content/versions/${id}/plan`, 'POST', scope)
      } catch (error) {
        // The version was just listed, so a site that does not know the address is an older one.
        if (error instanceof RemoteError && error.problem.status === 404) return undefined
        throw error
      }
    },
    async rollback(_page, id, options) {
      const { page, warnings } = await send<{ page?: { name: string }; warnings?: string[] }>(
        `content/versions/${id}/rollback`,
        'POST',
        options,
      )
      return warnings ? { name: page?.name, warnings } : {}
    },
    async keep(id, keep) {
      await send(`content/versions/${id}/keep`, 'PUT', { keep })
    },
    async bin(kinds, olderThanDays) {
      const items = async (kind?: BinKind): Promise<Binned> => {
        const query = new URLSearchParams()
        if (kind) query.set('kind', kind)
        if (olderThanDays !== undefined) query.set('olderThan', String(olderThanDays))
        const asked = query.size > 0 ? `?${query}` : ''
        const { items, hidden = 0 } = await client.json<{ items: BinItem[]; hidden?: number }>(
          `${env}/recycle-bin${asked}`,
        )
        // A site on an earlier release doesn't say either.
        return { items: items.map((item) => ({ ...item, goesAt: item.goesAt ?? null })), hidden }
      }
      const library = discovery.capabilities?.includes(LIBRARY_RECYCLE_BIN)
      if (kinds.length === 1) {
        if (kinds[0] === 'library' && !library)
          throw new CliError(
            'refused',
            'This site needs a newer crombolo to show the Library’s recycle bin from the command line.',
            { hint: `${discovery.name} has to be upgraded first.` },
          )
        return items(kinds[0])
      }
      if (!library) return items()
      // Each asked apart: a person may see one and not the other.
      const read = await Promise.allSettled([items(), items('library')])
      const seen = read.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []))
      const failed = read.find(
        (one) =>
          one.status === 'rejected' &&
          !(one.reason instanceof RemoteError && one.reason.problem.status === 403),
      )
      if (failed?.status === 'rejected') throw failed.reason
      if (seen.length === 0 && read[0]?.status === 'rejected') throw read[0].reason
      return {
        items: seen.flatMap(({ items }) => items),
        hidden: seen.reduce((sum, { hidden }) => sum + hidden, 0),
      }
    },
    async refuseWentWith(key) {
      // Nothing that is listed is asked for here, so nothing is restored by it.
      await send(`recycle-bin/${key}/restore`, 'POST', {}).catch((error: unknown) => {
        if (!(error instanceof RemoteError && error.problem.status === 404)) throw error
      })
    },
    async place(kind, ref) {
      if (ref.trim() === TOP || (kind === 'library' && isLibraryTop(ref))) return null
      const key = byKey(ref, 'the place')
      return { key, name: key }
    },
    async restore(io, item, to) {
      const answer = await send<{
        queued?: string
        item?: { name: string }
        warnings?: string[]
        change?: MadeChange
      }>(`recycle-bin/${item.key}/restore`, 'POST', {
        ...(to !== undefined ? { target: to?.key ?? null } : {}),
      })
      if (!answer.queued)
        return { name: answer.item?.name, warnings: answer.warnings, change: answer.change }
      io.say(`  restoring ${item.name}: a large branch, restored in the background`)
      for (;;) {
        await Bun.sleep(POLL_MS)
        const job = await client.json<{ state: string; error: string | null }>(
          `${env}/recycle-bin/jobs/${answer.queued}`,
        )
        if (job.state === 'succeeded') return {}
        if (job.state === 'failed')
          throw new CliError('refused', `${item.name} could not be restored: ${job.error ?? ''}`)
      }
    },
  }
}

const VERSION_NAMES = ['latest-published', 'previous'] as const

/** The version a key, `latest-published` or `previous` names, among a page's. */
export function pickVersion(history: History, ref: string): HistoryEntry {
  const { versions } = history
  const wanted = ref.trim().toLowerCase()
  let found: HistoryEntry | undefined
  if (wanted === 'latest-published')
    found = versions.find((v) => v.live) ?? versions.find((v) => v.kind === 'publish')
  else if (wanted === 'previous') {
    const draft = versions.findIndex((v) => v.draft)
    found = versions[(draft < 0 ? 0 : draft) + 1]
  } else found = versions.find((v) => v.id === wanted)
  if (found) return found
  throw new CliError(
    'not_found',
    VERSION_NAMES.includes(wanted as never)
      ? `"${history.page.name}" has no ${wanted === 'previous' ? 'version before its draft' : 'published version'}.`
      : `"${history.page.name}" has no version ${ref}.`,
    { hint: '`crombolo content history <page>` lists its versions.' },
  )
}

/** The one item in the bin a name, path or key means. */
export function pickBinItem(items: readonly BinItem[], ref: string): BinItem {
  const matches = binMatches(items, ref)
  if (matches.length === 1) return matches[0] as BinItem
  if (matches.length === 0)
    throw new CliError('not_found', `"${ref}" is not in the recycle bin.`, {
      hint: '`crombolo recycle-bin list` lists what is.',
    })
  throw new CliError('usage', `More than one item in the recycle bin is "${ref}".`, {
    hint: 'Name one by its key.',
    details: matches.map((m) => `${m.key}  ${m.kind}  ${m.name}, from ${m.from.path ?? '?'}`),
  })
}

/** What an item in the bin would come back without, and what to do about it (story 1041). */
export function lacksSaid({ lacks }: BinItem): string[] {
  const named = (names: readonly string[]) => names.map((name) => `"${name}"`).join(', ')
  const { types = [], uses = [] } = lacks ?? {}
  return [
    ...(types.length > 0
      ? [
          `its type was removed: ${named(types)}. Revert the change that removed it, then restore this`,
        ]
      : []),
    ...(uses.length > 0
      ? [`it uses what is in the recycle bin too: ${named(uses)}. Restore that as well`]
      : []),
  ]
}

/** An item that cannot go back where it was, refused, naming --to. */
export function refuseGonePlace(item: BinItem): void {
  const gone = placeGone(item)
  if (gone)
    throw new CliError('refused', `${gone} Nothing was restored.`, {
      hint: `Give it another place with --to: a ${item.kind === 'content' ? 'page' : 'folder'}, or ${TOP} for the top level.`,
    })
}

/** "goes in 12 days", for people; nothing where it doesn't go by itself. */
export function goesSaid({ goesAt }: Pick<BinItem, 'goesAt'>, now = Date.now()): string {
  if (!goesAt) return ''
  const days = Math.ceil((new Date(goesAt).getTime() - now) / 86_400_000)
  return days < 1 ? 'goes today' : `goes in ${days} ${days === 1 ? 'day' : 'days'}`
}

/** "3 hours ago", for people; `-o json` gives the date itself. */
export function ago(date: string | null, now = Date.now()): string {
  if (!date) return 'at a time not recorded'
  const seconds = Math.max(0, Math.round((now - new Date(date).getTime()) / 1000))
  const steps: Array<[number, string]> = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30, 'day'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ]
  let value = seconds
  for (const [size, unit] of steps) {
    if (value < size)
      return value <= 1 && unit === 'second'
        ? 'just now'
        : `${value} ${unit}${value === 1 ? '' : 's'} ago`
    value = Math.floor(value / size)
  }
  return 'long ago'
}

const DONE: Record<string, string> = {
  save: 'Saved',
  publish: 'Published',
  rollback: 'Rolled back',
  migrate: 'Upgraded',
}

/** "Saved by Ana, 3 hours ago". */
export function describeVersion(version: HistoryEntry, now = Date.now()): string {
  const who = version.by ? version.by.name : 'the command line or the site'
  return `${DONE[version.kind] ?? 'Saved'} by ${who}, ${ago(version.date, now)}`
}

/** "published from Spring campaign by Jonas, sent by Priya". */
export const saidMerge = (merge: HistoryMerge): string =>
  `published from ${merge.name} by ${merge.by?.name ?? 'the site'}${merge.sentBy ? `, sent by ${merge.sentBy.name}` : ''}`

/** ": French: Title, Body · All languages: Hero", grouped by language; nothing when none. */
export function saidChanges(
  changes: ReadonlyArray<{ name: string; culture: string | null }>,
  varies: boolean,
): string {
  if (changes.length === 0) return ''
  if (!varies) return `\n${' '.repeat(11)}${changes.map((c) => c.name).join(', ')}`
  const groups = new Map<string, string[]>()
  for (const c of changes) {
    const label = c.culture ?? 'All languages'
    groups.set(label, [...(groups.get(label) ?? []), c.name])
  }
  return `\n${' '.repeat(11)}${[...groups].map(([label, names]) => `${label}: ${names.join(', ')}`).join(' · ')}`
}

/** What a rollback does beyond bringing values back, a line for each kind (story 599). */
export function saidPlan(plan: RollbackPlan): string[] {
  const named = (list: readonly RestoreNote[]) =>
    list.map((e) => `${e.name}${e.culture ? ` (${e.culture})` : ''}`).join(', ')
  const left = (reason: RollbackPlan['notRestored'][number]['reason']) =>
    plan.notRestored.filter((e) => e.reason === reason)
  const lines: Array<[string, readonly RestoreNote[]]> = [
    ['emptied, as it was then', plan.emptied],
    ['replaced with the text all languages shared then', plan.replaced],
    ['kept, as it was added later', plan.kept],
    ['kept, as the old value cannot be used now', left('stored-differently')],
    ['not brought back, as all languages now share one value', left('shared-now')],
    ['not brought back, as the site no longer has it', left('file-gone')],
  ]
  return [
    ...lines
      .filter(([, list]) => list.length > 0)
      .map(([label, list]) => `${label}: ${named(list)}`),
    ...plan.refused.map(
      (e) => `needs fixing before the next save: ${named([e])}: ${e.problems.join(' ')}`,
    ),
  ]
}
