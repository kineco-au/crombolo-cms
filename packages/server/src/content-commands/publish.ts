/**
 * Pages taken live, and back off again. A publish can be refused per page, for an unpublished
 * page above it or an empty mandatory value, so the whole selection is checked before any of it
 * is written: half a published branch is a state nobody asked for (story 170).
 */
import type { Principal } from '@crombolo/api-management/domain'
import { MADE_IN_WORKSPACE, type Refusal, SCHEDULE_THE_WORKSPACE } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import { type Db, type DocumentRepository, describeRefFailure, type NodeRow } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { type ContentAsked, inWorkspace, placeOf } from './asked.ts'
import { libraryHint, needSection, refersToLibrary } from './library.ts'
import { bringBackElement, publishElement } from './library-items.ts'
import { kindOf, languageHint } from './pages.ts'
import { reachOf, resolveWithin } from './reach.ts'

export interface PublishContent {
  /** A page's path or key, or a Library element's. */
  ref: string
  /** False to take it down. */
  publishing: boolean
  /** The pages below it too. */
  descendants: boolean
  /** Only these languages; all of them for none. */
  cultures: readonly string[]
  /** When it happens, in place of now. */
  at?: string
  /** When the opposite does. */
  until?: string
  dryRun?: boolean
}

/** Why publishing a page in a workspace changed nothing: it goes live with it as it is. */
export type Standing = 'live' | 'made'

/** How a page or Library element stands in a workspace; undefined for one that is down. */
export async function standingOf(
  repository: DocumentRepository,
  key: string,
  cultures: readonly string[] | null,
): Promise<Standing | undefined> {
  const stands = await repository.workspaceLiveness(key)
  if (!stands) return undefined
  const wanted = cultures?.map((c) => c.toLowerCase())
  const asked = stands.cultures.filter((c) => !wanted || wanted.includes(c.culture.toLowerCase()))
  if (stands.cultures.length === 0 ? !stands.live : asked.some((c) => !c.live)) return undefined
  return stands.made ? 'made' : 'live'
}

export interface Published {
  /** Whether it is a Library element. */
  library: boolean
  pages: Array<{
    key: string
    name: string
    changed: boolean
    /** Published in a workspace and as it was: why. */
    standing?: Standing
  }>
  /** A Library element's path; a page's as it was named. */
  path: string
  scheduled: boolean
  publishAt: string | null
  unpublishAt: string | null
  cultures: string[]
  workspace: string | null
}

const when = (value: string | undefined, what: string): Date | null => {
  if (value === undefined) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime()))
    throw new CommandRefusal(
      'usage',
      `${what} "${value}" is not a date I can read.`,
      'Try 2026-10-01T09:00.',
    )
  return date
}

/** `at` is when the command's own action happens and `until` when its opposite does. */
export function scheduleTimes(
  publishing: boolean,
  input: { at?: string; until?: string },
): { publishTime: Date | null; unpublishTime: Date | null } {
  const at = when(input.at, '--at')
  const until = when(input.until, '--until')
  return publishing
    ? { publishTime: at, unpublishTime: until }
    : { publishTime: until, unpublishTime: at }
}

/** Story 788: a page's own time asked in a workspace, refused before one is opened for it. */
function refuseTimesThere(asked: ContentAsked, input: { at?: string; until?: string }): void {
  if ((input.at === undefined && input.until === undefined) || !inWorkspace(asked)) return
  throw new CommandRefusal(
    'refused',
    SCHEDULE_THE_WORKSPACE,
    '`crombolo workspace publish <name> --at <time>` schedules it.',
  )
}

/** The page named, in the workspace. */
async function pageNamed(
  db: Db,
  person: Principal | undefined,
  ref: string,
  workspace?: number,
): Promise<NodeRow> {
  const resolved = await resolveWithin(db, person, [ObjectTypes.Document], ref, workspace)
  if (!resolved.ok)
    throw new CommandRefusal(
      'not_found',
      describeRefFailure(ref, resolved),
      await libraryHint(db, person, ref),
    )
  return resolved.node
}

const nameOf = (node: NodeRow) => node.text ?? node.key

/**
 * `content publish` and `content unpublish`: a page, and the branch below it with `descendants`,
 * or a Library element. A schedule refused part-way tells what was scheduled before.
 */
export async function publishContent(
  asked: ContentAsked,
  input: PublishContent,
): Promise<Published> {
  const { publishing, cultures } = input
  refuseTimesThere(asked, input)
  if (await refersToLibrary(asked, input.ref)) return publishElement(asked, input)
  needSection(asked.person, false)
  if (input.dryRun && !inWorkspace(asked))
    throw new CommandRefusal('usage', 'What publishing a page would do is asked of publishing.')
  const { publishTime, unpublishTime } = scheduleTimes(publishing, input)
  const actor = asked.actor()
  return asked.withSite(async (site) => {
    const { db } = site
    const place = await placeOf(site, asked)
    const { workspace } = place
    const page = await pageNamed(db, asked.person, input.ref, workspace?.id)
    const operations = await place.documents()
    // Parents before children, which is the order publishing has to happen in.
    const { nodes } = operations.repository
    const below = input.descendants
      ? await nodes.descendants(page, [ObjectTypes.Document], workspace?.id)
      : []
    const targets = [page, ...(await nodes.namedIn(below, workspace?.id))]
    const pages: Published['pages'] = []
    const answer: Published = {
      library: false,
      pages,
      path: input.ref,
      scheduled: publishTime !== null || unpublishTime !== null,
      publishAt: publishTime?.toISOString() ?? null,
      unpublishAt: unpublishTime?.toISOString() ?? null,
      cultures: [...cultures],
      workspace: place.name,
    }
    const refused = (result: Refusal & { blocked?: Array<{ key: string; reasons: string[] }> }) => {
      const named = (key: string) => targets.find((node) => node.key === key)?.text ?? key
      return new CommandRefusal(
        result.kind === 'needsApproval' ? 'approval' : kindOf(result.kind),
        result.reason,
        languageHint(result),
        {
          ...(result.blocked
            ? {
                details: result.blocked.map(
                  (entry) => `${named(entry.key)}  ${entry.reasons.join('; ')}`,
                ),
              }
            : {}),
          ...(answer.scheduled ? { done: answer } : {}),
        },
      )
    }
    if (answer.scheduled) {
      // A schedule is about the future, so today's blockers are not the question: the
      // background job checks them when the time comes.
      const entries = (cultures.length > 0 ? cultures : [null]).map((culture) => ({
        culture,
        publishTime,
        unpublishTime,
      }))
      // Asked of every page first, so that a page below does not refuse it half done.
      const keys = targets.map((node) => node.key)
      const barred = await operations.languagesRefused(actor, keys, 'publish', null, entries)
      if (barred) throw refused(barred)
      for (const node of targets) {
        const result = await operations.schedule(actor, node.key, entries)
        if (!result.ok) throw refused(result)
        pages.push({ key: node.key, name: nameOf(node), changed: true })
      }
      return answer
    }
    const languages = cultures.length > 0 ? [...cultures] : null
    const tried = input.dryRun ? (await place.tried()).documents : operations
    // One still to be opened holds nothing, so is read as a workspace with no row of its own.
    const held =
      place.name === null ? undefined : operations.repository.inWorkspace(workspace?.id ?? 0)
    if (held && publishing) {
      const lacking = await held.cultureLacking(cultures)
      if (lacking) throw new CommandRefusal('refused', lacking.message)
      for (const node of targets) {
        const standing = await standingOf(held, node.key, languages)
        const back = standing ? undefined : await tried.bringBack(actor, node.key, languages)
        // Tried beneath one that is down, it is refused only because that one was not brought back.
        if (back && !back.ok && !(input.dryRun && node !== page)) throw refused(back)
        pages.push({
          key: node.key,
          name: nameOf(node),
          changed: !standing,
          ...(standing ? { standing } : {}),
        })
      }
      return answer
    }
    if (held && input.dryRun)
      for (const node of targets)
        if ((await held.workspaceLiveness(node.key))?.made)
          throw new CommandRefusal('refused', MADE_IN_WORKSPACE)
    const result = await tried.publishMany(
      actor,
      targets.map((node) => node.key),
      languages,
      publishing ? 'publish' : 'unpublish',
    )
    if (!result.ok) throw refused(result)
    const changed = new Set(result.changed ?? targets.map((node) => node.key))
    for (const node of targets)
      pages.push({ key: node.key, name: nameOf(node), changed: changed.has(node.key) })
    return answer
  })
}

export interface BroughtBack {
  library: boolean
  key: string
  name: string
  path: string
  cultures: string[]
  workspace: string | null
}

/** `content bring-back` (story 793): one taken down, set to go live with its workspace again. */
export async function bringBack(
  asked: ContentAsked,
  input: { ref: string; cultures: readonly string[] },
): Promise<BroughtBack> {
  if (await refersToLibrary(asked, input.ref)) return bringBackElement(asked, input)
  needSection(asked.person, false)
  return asked.withSite(async (site) => {
    const place = await placeOf(site, asked)
    const { workspace } = place
    const page = await pageNamed(site.db, asked.person, input.ref, workspace?.id)
    const operations = await place.documents()
    const cultures = input.cultures.length > 0 ? [...input.cultures] : null
    const back = await operations.bringBack(asked.actor(), page.key, cultures)
    if (!back.ok) throw new CommandRefusal(kindOf(back.kind), back.reason, languageHint(back))
    return {
      library: false,
      key: page.key,
      name: nameOf(page),
      path: input.ref,
      cultures: [...input.cultures],
      workspace: place.name,
    }
  })
}

export interface UnscheduleContent {
  ref: string
  /** The pages below it too. */
  descendants: boolean
  /** Only these languages; all of them for none. */
  cultures: readonly string[]
  /** Only this one of the two times. */
  only?: 'publish' | 'unpublish'
  dryRun?: boolean
}

interface PageTimes {
  culture: string | null
  publishAt: string | null
  unpublishAt: string | null
}

export interface Unscheduled {
  /** The pages that had a time to clear. */
  pages: Array<{ key: string; name: string; cleared: PageTimes[] }>
  /** Story 865: asked in a workspace, the pages with a time in Main alone, left as it is. */
  scheduledInMain: Array<{ key: string; name: string; scheduled: PageTimes[] }>
  changed: boolean
  workspace: string | null
}

/**
 * `content unschedule` (story 591): a page's times cleared, through the same gate a schedule
 * passes. A time not asked about is left. One refused part-way tells what was cleared before.
 */
export async function unscheduleContent(
  asked: ContentAsked,
  input: UnscheduleContent,
): Promise<Unscheduled> {
  needSection(asked.person, false)
  const actor = asked.actor()
  return asked.withSite(async (site) => {
    const place = await placeOf(site, asked)
    const { workspace } = place
    const page = await pageNamed(site.db, asked.person, input.ref, workspace?.id)
    const operations = await place.documents()
    const lacking = await operations.repository.cultureLacking(input.cultures)
    if (lacking) throw new CommandRefusal('refused', lacking.message)
    const { nodes } = operations.repository
    const below = input.descendants
      ? await nodes.descendants(page, [ObjectTypes.Document], workspace?.id)
      : []
    const named = new Set(input.cultures.map((c) => c.toLowerCase()))
    const clearPublish = input.only !== 'unpublish'
    const clearUnpublish = input.only !== 'publish'
    const main = place.name === null ? undefined : (await site.documents()).repository
    // One still to be opened reads as Main does, and has no times of its own.
    const unopened = main !== undefined && workspace === undefined
    const timesOf = (entries: Awaited<ReturnType<typeof operations.repository.scheduleEntries>>) =>
      entries
        .filter((entry) => named.size === 0 || named.has((entry.culture ?? '').toLowerCase()))
        .map((entry) => ({
          culture: entry.culture,
          publishAt: clearPublish ? entry.publishTime : null,
          unpublishAt: clearUnpublish ? entry.unpublishTime : null,
        }))
        .filter((entry) => entry.publishAt !== null || entry.unpublishAt !== null)
    const answer: Unscheduled = {
      pages: [],
      scheduledInMain: [],
      changed: false,
      workspace: place.name,
    }
    const reach = reachOf(site.db, asked.person, workspace?.id)
    const timed = []
    let hidden = 0
    for (const node of [page, ...(await nodes.namedIn(below, workspace?.id))]) {
      const all = unopened ? [] : await operations.repository.scheduleEntries(node.key)
      const entries = all.filter(
        (entry) => named.size === 0 || named.has((entry.culture ?? '').toLowerCase()),
      )
      const cleared = timesOf(all)
      if (cleared.length > 0 && !(await reach.holds(node))) {
        hidden += 1
        continue
      }
      if (cleared.length > 0) {
        timed.push({ node, entries, cleared })
        continue
      }
      const scheduled = main ? timesOf(await main.scheduleEntries(node.key)) : []
      if (scheduled.length > 0 && (await reach.holds(node)))
        answer.scheduledInMain.push({ key: node.key, name: nameOf(node), scheduled })
    }
    if (hidden > 0)
      throw new CommandRefusal(
        'refused',
        `Nothing was changed: there ${hidden === 1 ? 'is' : 'are'} ${hidden} ${hidden === 1 ? 'page' : 'pages'} below it that you may not open, with times set.`,
        'Take them off the pages you may open, one at a time.',
      )
    // Asked of every page first, so that a page below does not refuse it half done.
    for (const { node, entries } of timed) {
      const ask = (of: Parameters<typeof operations.languagesRefused>[4]) =>
        operations.languagesRefused(actor, [node.key], 'publish', null, of)
      const barred = await ask(
        entries.map((e) => ({ ...e, publishTime: null, unpublishTime: null })),
      )
      if (!barred) continue
      const said = named.size === 0 ? ((await ask([])) ?? barred) : barred
      throw new CommandRefusal(
        kindOf(said.kind),
        `${nameOf(node)}: ${said.reason}`,
        languageHint(said),
      )
    }
    for (const { node, entries, cleared } of timed) {
      if (!input.dryRun) {
        const kept = (time: string | null | undefined, clear: boolean) =>
          !clear && time ? new Date(time) : null
        const result = await operations.schedule(
          actor,
          node.key,
          entries.map((entry) => ({
            culture: entry.culture,
            publishTime: kept(entry.publishTime, clearPublish),
            unpublishTime: kept(entry.unpublishTime, clearUnpublish),
          })),
        )
        if (!result.ok) {
          const approval = result.kind === 'needsApproval'
          throw new CommandRefusal(
            approval ? 'approval' : kindOf(result.kind),
            approval ? result.reason : `${nameOf(node)}: ${result.reason}`,
            languageHint(result),
            { done: answer },
          )
        }
        answer.changed = true
      }
      answer.pages.push({ key: node.key, name: nameOf(node), cleared })
    }
    return answer
  })
}
