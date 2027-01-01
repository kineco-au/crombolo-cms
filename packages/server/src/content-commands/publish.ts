/**
 * Pages taken live, and back off again. A publish can be refused per page, for an unpublished
 * page above it or an empty mandatory value, so the whole selection is checked before any of it
 * is written: half a published branch is a state nobody asked for (story 170).
 */
import type { Principal } from '@crombolo/api-management/domain'
import { MADE_IN_WORKSPACE, PAGE_HAS_NO_TIME, type Refusal } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import { type Db, type DocumentRepository, describeRefFailure, type NodeRow } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { HIDDEN_PAGE } from '../openable.ts'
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
  /** A time asked of it by an earlier command line, which is refused (story 1122). */
  at?: string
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
  cultures: string[]
  workspace: string | null
}

const noTime = () =>
  new CommandRefusal(
    'refused',
    PAGE_HAS_NO_TIME,
    '`crombolo workspace publish <name> --at <time>` schedules it, and `crombolo workspace unschedule <name>` takes the time off.',
  )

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
 * or a Library element.
 */
export async function publishContent(
  asked: ContentAsked,
  input: PublishContent,
): Promise<Published> {
  const { publishing, cultures } = input
  if (input.at !== undefined || input.until !== undefined) throw noTime()
  if (await refersToLibrary(asked, input.ref)) return publishElement(asked, input)
  needSection(asked.person, false)
  if (input.dryRun && !inWorkspace(asked))
    throw new CommandRefusal('usage', 'What publishing a page would do is asked of publishing.')
  const actor = asked.actor()
  return asked.withSite(async (site) => {
    const { db } = site
    const place = await placeOf(site, asked)
    const { workspace } = place
    const page = await pageNamed(db, asked.person, input.ref, workspace?.id)
    const operations = await place.documents()
    // One still to be opened holds nothing, so is read as a workspace with no row of its own.
    const held =
      place.name === null ? undefined : operations.repository.inWorkspace(workspace?.id ?? 0)
    const { nodes } = operations.repository
    // Parents before children, which is the order publishing has to happen in.
    const below = input.descendants
      ? await (held ?? operations.repository).branchHere(page.key)
      : []
    const targets = [page, ...(await nodes.namedIn(below, workspace?.id))]
    const open = await reachOf(db, asked.person, workspace?.id).among(targets)
    const told = (node: NodeRow) => (open.has(node.id) ? nameOf(node) : HIDDEN_PAGE)
    const pages: Published['pages'] = []
    const answer: Published = {
      library: false,
      pages,
      path: input.ref,
      cultures: [...cultures],
      workspace: place.name,
    }
    const refused = (result: Refusal & { blocked?: Array<{ key: string; reasons: string[] }> }) => {
      const named = (key: string) => {
        const node = targets.find((each) => each.key === key)
        return node ? told(node) : key
      }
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
        },
      )
    }
    const languages = cultures.length > 0 ? [...cultures] : null
    const tried = input.dryRun ? (await place.tried()).documents : operations
    if (held && publishing) {
      const lacking = await held.cultureLacking(cultures)
      if (lacking) throw new CommandRefusal('refused', lacking.message)
      // Those that stay as they are too, as the answer names them.
      const barred = await tried.bringBackRefusal(
        actor,
        targets.map((node) => node.key),
        languages,
      )
      if (barred) throw refused(barred)
      const stands = new Map<string, Standing | undefined>()
      for (const node of targets) stands.set(node.key, await standingOf(held, node.key, languages))
      const down = targets.filter((node) => !stands.get(node.key)).map((node) => node.key)
      const back = down.length > 0 ? await tried.bringBackMany(actor, down, languages) : undefined
      if (back && !back.ok) throw refused(back)
      for (const node of targets) {
        const standing = stands.get(node.key)
        pages.push({
          key: node.key,
          name: told(node),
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
      pages.push({ key: node.key, name: told(node), changed: changed.has(node.key) })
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

/** `content unschedule`, as a command line before 0.118.0 still asks it. */
export async function unscheduleContent(): Promise<never> {
  throw noTime()
}
