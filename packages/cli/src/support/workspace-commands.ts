/**
 * What the workspace commands share (story 386): `--profile` and `--env` naming a
 * hosted site's environment, the site to act on, and the line each prints first,
 * saying where it acts. Nothing asks a question: every command takes flags.
 */

import { saidOnce } from '@crombolo/core'
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import { problemOf } from '../remote/client.ts'
import { LOCKED_CODE, SCHEDULED_CHANGE, SCHEDULED_HINT } from './accept.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'

/** `--settle all=mine`: every conflict there is. */
const EVERY = 'all'

const RESOLVE_HINT =
  'Resolve each first: `crombolo workspace conflicts` lists them, and `crombolo workspace resolve` answers one.'

/** A minute as a person reads it, in UTC. Pure. */
export const minute = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`

export {
  orEnvironment,
  siteFlags,
  whereField,
  workspaceArg,
  workspaceOrEnvironmentArg,
} from './site-flags.ts'

/** Opens the site, says where it acts, runs `work`, and closes the site whatever happens. */
export async function onSite<T>(
  io: Io,
  flags: ProfileFlagValues & { 'include-private'?: boolean },
  workspace: string | undefined,
  work: (site: WorkSite, chosen: { key: string; name: string } | undefined) => Promise<T>,
  /** Finds a workspace no open one is, before it is refused as not there (story 730). */
  otherwise?: (
    site: WorkSite,
    workspace: string,
  ) => Promise<{ key: string; name: string } | undefined>,
  /** Whether it runs the site's code, and so stops at a broken route, action or middleware file. */
  { runsCode = false } = {},
): Promise<T & { where: string }> {
  // Loaded as the command runs, so declaring one loads no site package.
  const { workSite, workspaceNamed } = await import('./work-site.ts')
  const opened = await workSite(flags, { besideBroken: !runsCode })
  opened.tellsTo?.(io)
  const site = flags['include-private'] ? includingPrivate(opened) : opened
  try {
    const chosen = workspace
      ? await workspaceNamed(site, workspace).catch(async (error: unknown) => {
          const found = await otherwise?.(site, workspace)
          if (!found) throw error
          return found
        })
      : undefined
    // Story 447: Main is named as the site itself is.
    const where = site.where(chosen?.key === 'main' ? undefined : chosen?.name)
    io.say(`  ${where}`)
    const result = await work(site, chosen)
    return { where, ...result }
  } finally {
    await site.close()
  }
}

/**
 * Story 401: every workspace route asked to include private ones, and every workspace listed,
 * so one they are not in is found by its name and read.
 */
export function includingPrivate(site: WorkSite): WorkSite {
  const marked = (path: string) => {
    if (!path.startsWith('workspaces')) return path
    const [route, query] = path.split('?') as [string, string | undefined]
    const params = new URLSearchParams(query)
    if (route === 'workspaces') params.set('all', 'true')
    else params.set('includePrivate', 'true')
    return `${route}?${params}`
  }
  return {
    ...site,
    call: (method, path, body, headers) => site.call(method, marked(path), body, headers),
    json: (method, path, body) => site.json(method, marked(path), body),
  }
}

/** Story 645: the action modules a change holds, with their actions. */
export type ChangedActions = Array<{ path: string; change: string; actions: string[] }>

/** Says each action module a change holds, before its other files (stories 645, 723). */
export function sayActions(io: Io, actions: ChangedActions | undefined): void {
  for (const a of actions ?? [])
    io.say(`  action  ${a.change.padEnd(7)} ${a.path}  ${a.actions.join(', ')}`)
}

/** Story 769: an address publishing adds, takes away or changes. */
export type ChangedRoutes = Array<{
  address: string
  change: string
  methods: string[]
  callers: string
  was?: { methods: string[]; callers: string }
  off: string[]
  says: string[]
  files: string[]
  accept?: string
}>

const ROUTE_WORDS: Record<string, string> = { removed: 'taken away' }

/** Says each address a change adds, takes away or changes, before anything else of it. */
export function sayRoutes(io: Io, routes: ChangedRoutes | undefined): void {
  const answered = (r: { methods: string[]; callers: string }) =>
    `${r.methods.join(', ')}, ${r.callers.charAt(0).toLowerCase()}${r.callers.slice(1)}`
  for (const r of routes ?? []) {
    const was = r.was ? `, was ${answered(r.was)}` : ''
    io.say(
      `  route   ${(ROUTE_WORDS[r.change] ?? r.change).padEnd(10)} ${r.address}  ${answered(r)}${was}`,
    )
    for (const says of r.says) io.say(`    ${r.address} ${says}.`)
    if (r.accept) io.say(`    Nothing will answer ${r.address}.`)
    for (const file of r.files) io.say(`    ${file} may still call it.`)
  }
}

/** What a change does to the site's middleware, as the server says it (story 771). */
export type ChangedMiddleware = Array<{
  name: string
  change: 'added' | 'removed' | 'changed' | 'order'
  stage: string
  says: string
  badges: string[]
}>

const BADGE_SAYS: Record<string, string> = {
  'Runs on every page': 'runs on every page',
  'Not run': 'is not run',
  'Stays off': 'is off on the live site, and stays off once it is published',
}

/** Says each middleware a change adds, takes away or changes, and a stage's new order. */
export function sayMiddleware(io: Io, middleware: ChangedMiddleware | undefined): void {
  for (const m of middleware ?? []) {
    const word = m.change === 'order' ? 'order' : (ROUTE_WORDS[m.change] ?? m.change)
    io.say(`  middleware  ${word.padEnd(10)} ${m.change === 'order' ? '' : `${m.name}  `}${m.says}`)
    for (const badge of m.badges) io.say(`    ${m.name} ${BADGE_SAYS[badge] ?? badge}.`)
  }
}

/** Story 793: what publishing makes live, takes down and leaves down. */
export interface Goes {
  goesLive: GoesPage[]
  comesDown: GoesPage[]
  staysDown: GoesPage[]
}
interface GoesPage {
  key: string
  name: string
  /** The languages, for a page that varies by language. */
  cultures?: string[]
}

const goesPage = {
  type: 'object',
  fields: [
    { name: 'key', type: 'string' },
    { name: 'name', type: 'string' },
    { name: 'cultures', type: 'array', items: { type: 'string' } },
  ],
} as const

export const goesFields = [
  {
    name: 'goesLive',
    type: 'array',
    items: goesPage,
    description: 'the pages it makes live (story 793)',
  },
  { name: 'comesDown', type: 'array', items: goesPage, description: 'the pages it takes down' },
  {
    name: 'staysDown',
    type: 'array',
    items: goesPage,
    description: 'the pages it changes that stay down',
  },
] as const

const GOES: Array<[keyof Goes, string]> = [
  ['goesLive', 'goes live'],
  ['comesDown', 'comes down'],
  ['staysDown', 'stays down'],
]

/** Says each page publishing makes live, takes down or leaves down, a line for each that has any. */
export function sayGoes(io: Io, goes: Goes): void {
  for (const [which, word] of GOES)
    if (goes[which].length > 0)
      io.say(
        `  ${word.padEnd(10)}  ${goes[which].map((p) => `${p.name}${p.cultures ? ` (${p.cultures.join(', ')})` : ''}`).join(', ')}`,
      )
}

interface PublishedAnswer {
  key: string
  name: string
  published: boolean
  unpublished: boolean
  down?: boolean
  languages?: { published?: string[]; unpublished?: string[]; down?: string[] }
}

function goesOf(pages: readonly PublishedAnswer[]): Goes {
  const of = (
    which: (m: PublishedAnswer) => boolean | undefined,
    languages?: keyof NonNullable<PublishedAnswer['languages']>,
  ) =>
    pages.filter(which).map((m): GoesPage => {
      const cultures = languages && m.languages?.[languages]
      return { key: m.key, name: m.name, ...(cultures ? { cultures } : {}) }
    })
  return {
    goesLive: of((m) => m.published, 'published'),
    comesDown: of((m) => m.unpublished, 'unpublished'),
    staysDown: of((m) => m.down, 'down'),
  }
}

const NOTHING_GOES: Goes = goesOf([])

type Languages = { cultures: string[] | null } | null
/** A page of a workspace's plan, as the site answers it. */
export interface PlannedPage {
  key: string
  name: string
  publish: Languages
  unpublish: Languages
  stays?: Languages
}

/** What publishing by a plan makes live, takes down and leaves down. */
export function goesOfPlan(pages: readonly PlannedPage[]): Goes {
  const of = (which: 'publish' | 'unpublish' | 'stays') =>
    pages.flatMap((p): GoesPage[] => {
      const languages = p[which]
      if (!languages) return []
      const { cultures } = languages
      return [{ key: p.key, name: p.name, ...(cultures ? { cultures } : {}) }]
    })
  return {
    goesLive: of('publish'),
    comesDown: of('unpublish'),
    staysDown: of('stays'),
  }
}

/** Something a publish asks to be accepted, and how many items it takes something from (story 832). */
export interface ToAccept {
  id: string
  kind: string
  says: string
  /** Story 842: what goes in a few words, and what goes with it. */
  title?: string
  loses?: string
  /** What accepts it as it is now, and is asked again once more goes with it. */
  accept?: string
  /** What the workspace itself does to those items, by kind. */
  does?: Record<string, Record<string, number>>
  pages?: number
  livePages?: number
  media?: number
  members?: number
  libraryItems?: number
  liveLibraryItems?: number
  /** Story 1244: the form entries with an answer to the field, or sent with the type. */
  entries?: number
}

const counted = (name: string, description: string) =>
  ({ name, type: 'integer', optional: true, description }) as const

export const toAcceptField = {
  name: 'toAccept',
  type: 'array',
  items: {
    type: 'object',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'kind', type: 'string' },
      { name: 'says', type: 'string' },
      {
        name: 'title',
        type: 'string',
        optional: true,
        description: 'what goes, in a few words (story 842)',
      },
      {
        name: 'loses',
        type: 'string',
        optional: true,
        description:
          'how many pages lose it, and what the workspace does to them; how many items go with one deleted',
      },
      {
        name: 'accept',
        type: 'string',
        optional: true,
        description: 'what accepts it as it is now, asked again once more goes with it',
      },
      {
        name: 'does',
        type: 'object',
        optional: true,
        description:
          'of those items, by kind, how many it makes, edits, deletes, moves or takes down',
      },
      {
        name: 'losing',
        type: 'object',
        optional: true,
        description:
          'the pages: total, hidden (those you may not open), and items, each with key, name, where, does and was',
      },
      counted('pages', 'the pages it affects; absent, as each number is, where not counted'),
      counted('livePages', 'how many of them are live'),
      counted('media', 'the media items it affects'),
      counted('members', 'the members it affects'),
      counted('libraryItems', 'the Library items it affects'),
      counted('liveLibraryItems', 'how many of them are live'),
      counted(
        'entries',
        "the form entries with an answer to the field, or sent with the form's type",
      ),
    ],
  },
  description: 'each thing to accept as it is published (story 832), by its id or kind',
} as const

export interface AcceptPlan {
  /** All of it as it is asked, in few words; absent from an older site. */
  toAccept?: ToAccept[]
  findings?: Array<{ id: string; says: string }>
  files?: { items?: Array<Omit<ToAccept, 'accept'> & { accept: boolean }> }
}

/** What a plan asks to be accepted: of its pages, then of the site's types and files. */
export function toAcceptOf(plan: AcceptPlan): ToAccept[] {
  const asked = (id: string) => plan.toAccept?.find((one) => one.id === id)
  return [
    ...(plan.findings ?? []).map(({ id, says }) => ({
      ...asked(id),
      id,
      kind: id.split(':')[0] as string,
      says,
    })),
    ...(plan.files?.items ?? [])
      .filter((item) => item.accept)
      .map((item) => ({
        id: item.id,
        kind: item.kind,
        says: item.says,
        ...(asked(item.id)?.accept ? { accept: asked(item.id)?.accept } : {}),
        ...(item.title === undefined ? {} : { title: item.title }),
        ...(item.loses === undefined ? {} : { loses: item.loses }),
        ...(item.entries === undefined ? {} : { entries: item.entries }),
        ...(item.does === undefined ? {} : { does: item.does }),
        ...(item.pages === undefined
          ? {}
          : {
              pages: item.pages,
              livePages: item.livePages,
              media: item.media,
              members: item.members,
              libraryItems: item.libraryItems,
              liveLibraryItems: item.liveLibraryItems,
            }),
      })),
  ]
}

/** One workspace's plan as `goesOfPlan` reads it; nothing where the site gives none. */
async function plannedGoes(site: WorkSite, key: string): Promise<Goes> {
  const plan = await site
    .json<{ pages?: PlannedPage[] }>('GET', `workspaces/${key}/publish`)
    .catch(() => undefined)
  return goesOfPlan(plan?.pages ?? [])
}

/** A conflict with a workspace scheduled before one being scheduled (story 789). */
export interface ScheduledConflictShown {
  id: string
  name: string
  what?: string
  with: { at: string; by: string; workspace?: { key: string; name: string } }
  mine?: unknown
  /** Absent for a workspace they may not open. */
  theirs?: unknown
  /** An item they may not open: neither value is given. */
  hidden?: true
}

/** Those of a refusal's conflicts that are with a scheduled workspace: one with Main is among its blockers. */
const withScheduled = (conflicts: unknown): ScheduledConflictShown[] =>
  Array.isArray(conflicts) ? conflicts.filter((c) => c?.with) : []

/** What a scheduled workspace changes that this is in the way of (story 789). */
export interface InTheWayShown {
  at: string
  by: string
  workspace?: { key: string; name: string }
  items: Array<{ kind: string; key: string; name: string; field?: string; what?: string }>
}

export const scheduledFields = [
  {
    name: 'inTheWay',
    type: 'array',
    items: { type: 'object' },
    description:
      'each scheduled workspace it is in the way of (story 789): at, by, workspace where you may open it, and items; --accept scheduled goes ahead',
  },
  {
    name: 'scheduledConflicts',
    type: 'array',
    items: { type: 'object' },
    description:
      'with --at: each conflict with one scheduled before it (story 789): id, name, what, with, mine and theirs; --settle answers each',
  },
] as const

export const shownValue = (value: unknown): string =>
  value === undefined || value === null || value === ''
    ? '(empty)'
    : typeof value === 'string'
      ? value
      : JSON.stringify(value)

export const itemShown = (item: { name: string; what?: string }) =>
  item.what ? `${item.name}: ${item.what}` : item.name

/** Says each scheduled workspace it is in the way of, and each conflict with one, a line for each. */
export function sayScheduled(
  io: Io,
  inTheWay: readonly InTheWayShown[],
  conflicts: readonly ScheduledConflictShown[],
): void {
  for (const c of inTheWay)
    io.say(
      `  ${c.workspace?.name ?? c.by} changes these ${minute(c.at)}: ${[...new Set(c.items.map(itemShown))].join(', ')}`,
    )
  if (inTheWay.length > 0) io.say(`  ${SCHEDULED_HINT}`)
  for (const c of conflicts) {
    const who = c.with.workspace?.name ?? c.with.by
    io.say(`  conflict  ${itemShown(c)}  ${c.id}`)
    if (c.hidden) {
      io.say(`    You may not see "${c.name}".  (${who}, ${minute(c.with.at)})`)
      continue
    }
    io.say(`    mine    ${shownValue(c.mine)}`)
    io.say(
      `    theirs  ${'theirs' in c ? shownValue(c.theirs) : ''}  (${who}, ${minute(c.with.at)})`,
    )
  }
}

/** `--settle <conflict>=mine|theirs`, or `all=mine|theirs`, as the site is asked. */
export function settlesOf(given: readonly string[] | undefined): Map<string, 'mine' | 'theirs'> {
  return new Map(
    (given ?? []).map((each) => {
      const at = each.lastIndexOf('=')
      const take = each.slice(at + 1)
      if (at < 1 || (take !== 'mine' && take !== 'theirs'))
        throw new CliError('usage', `"${each}" is not <conflict>=mine or <conflict>=theirs.`)
      return [each.slice(0, at), take]
    }),
  )
}

export interface Published extends Goes {
  inTheWay?: InTheWayShown[]
  scheduledConflicts?: ScheduledConflictShown[]
  published: boolean
  blockers: string[]
  changeId: string | null
  /** Why nothing was published, where something stood in the way. */
  outcome?: 'conflicts_found' | 'lossy_unaccepted'
  /** Story 788: when it goes live, with a time. */
  goesLiveAt?: string | null
  /** Whether nothing changed: a dry run, or a refusal. */
  changedNothing: boolean
  /** Story 739: the names Main gained since, each with the one its page has instead. */
  warnings?: string[]
  /** Story 782: the workspace held nothing Main did not have already. */
  nothingToDo?: true
}

/** Publishes workspaces, or only says what it would without `yes`; says each line. */
export async function publishWorkspaces(
  io: Io,
  site: WorkSite,
  keys: string[],
  flags: {
    'dry-run'?: boolean
    yes?: boolean
    'accept-lossy'?: string[]
    settle?: string[]
    /** Story 1117: when the pages it puts up are unpublished again; null for never. */
    until?: Date | null | undefined
    /** Story 1138: now, though it was requested for a time. */
    now?: boolean
  },
  /** Story 788: scheduled for then, rather than published now. */
  at?: Date,
  /** Story 790: the release they are in, published in place of them. */
  release?: string,
): Promise<Published> {
  const rehearse = flags['dry-run'] || !flags.yes
  const goesLiveAt = at?.toISOString() ?? null
  const body = {
    accept: flags['accept-lossy'] ?? [],
    rehearse,
    ...(release ? {} : { workspaces: keys }),
    ...(goesLiveAt || flags.now ? { at: goesLiveAt } : {}),
    ...(flags.until === undefined ? {} : { until: flags.until?.toISOString() ?? null }),
  }
  // One published on its approvals answers with its request, not with the pages.
  const planned =
    keys.length === 1 && !release ? await plannedGoes(site, keys[0] as string) : NOTHING_GOES
  const send = (answers?: Record<string, string>) =>
    site.call(
      'POST',
      release
        ? `releases/${release}/publish`
        : keys.length === 1
          ? `workspaces/${keys[0]}/publish`
          : 'workspaces/publish',
      answers ? { ...body, answers } : body,
    )
  const settles = settlesOf(flags.settle)
  const every = settles.get(EVERY)
  settles.delete(EVERY)
  let response = await send(settles.size > 0 ? Object.fromEntries(settles) : undefined)
  if (every && response.status === 409) {
    const asked = (await response
      .clone()
      .json()
      .catch(() => ({}))) as { conflicts?: unknown }
    const scheduled = withScheduled(asked.conflicts)
    if (scheduled.length > 0)
      response = await send(
        Object.fromEntries([...scheduled.map((c) => [c.id, every]), ...settles]),
      )
  }
  const answer = (await response.json().catch(() => ({}))) as {
    items?: string[]
    blockers?: string[]
    code?: string
    title?: string
    detail?: string
    message?: string
    changeId?: string
    warnings?: string[]
    nothingToDo?: boolean
    published?: PublishedAnswer[]
    scheduled?: InTheWayShown[]
    conflicts?: unknown[]
    linked?: unknown[]
    reopened?: boolean | string[]
  }
  if (response.status === 400)
    throw new CliError('usage', answer.message ?? answer.title ?? 'The site refused it.')
  if (answer.code === LOCKED_CODE)
    throw new CliError('refused', saidOnce(answer.title, answer.detail))
  if (!response.ok) {
    const inTheWay = Array.isArray(answer.scheduled) ? answer.scheduled : []
    const scheduledConflicts = withScheduled(answer.conflicts)
    const toResolve =
      !release &&
      (answer.conflicts?.length ?? 0) - scheduledConflicts.length + (answer.linked?.length ?? 0) > 0
    const blockers = answer.items ??
      answer.blockers ?? [answer.message ?? answer.title ?? `refused (${response.status})`]
    const said = answer.message ?? answer.title
    if (scheduledConflicts.length > 0 || (release && said && !blockers.includes(said)))
      io.say(`  ${answer.message ?? answer.title}`)
    if (toResolve || inTheWay.length + scheduledConflicts.length === 0)
      for (const b of blockers) io.say(`  ${b}`)
    if (toResolve) io.say(`  ${RESOLVE_HINT}`)
    sayScheduled(io, inTheWay, scheduledConflicts)
    return {
      published: false,
      blockers,
      changeId: null,
      outcome: blockers.some((b) => /accept/i.test(b)) ? 'lossy_unaccepted' : 'conflicts_found',
      goesLiveAt: null,
      changedNothing: true,
      ...NOTHING_GOES,
      inTheWay,
      scheduledConflicts,
    }
  }
  const warnings = answer.warnings ?? []
  const goes = answer.published ? goesOf(answer.published) : planned
  sayGoes(io, goes)
  const nothing = answer.nothingToDo ? { nothingToDo: true as const } : {}
  if (rehearse) {
    io.say(
      answer.nothingToDo
        ? '  it would change nothing in Main'
        : goesLiveAt
          ? `  it would go live ${minute(goesLiveAt)}${flags.yes ? '' : ': --yes schedules it'}`
          : `  it would be published${flags.yes ? '' : ': --yes publishes it'}`,
    )
    for (const warning of warnings) io.say(`  ${warning}`)
    return {
      published: false,
      blockers: [],
      changeId: null,
      goesLiveAt,
      changedNothing: true,
      warnings,
      ...goes,
      ...nothing,
    }
  }
  if (goesLiveAt) {
    io.say(
      answer.reopened
        ? '  settled: send it for approval again'
        : `  goes live ${minute(goesLiveAt)}`,
    )
    for (const warning of warnings) io.say(`  ${warning}`)
    return {
      published: false,
      blockers: [],
      changeId: null,
      goesLiveAt: answer.reopened ? null : goesLiveAt,
      changedNothing: false,
      warnings,
      ...goes,
      ...nothing,
    }
  }
  io.say(answer.nothingToDo ? '  published: it changed nothing in Main' : '  published')
  for (const warning of warnings) io.say(`  ${warning}`)
  return {
    published: true,
    blockers: [],
    changeId: answer.changeId ?? null,
    goesLiveAt: null,
    changedNothing: false,
    warnings,
    ...goes,
    ...nothing,
  }
}

/**
 * Story 672: an administrator publishes a workspace without the approval of the workflows not
 * yet approved, saying why; or, without `yes`, only says what it would. Says each line.
 */
export async function publishWithoutApproval(
  io: Io,
  site: WorkSite,
  key: string,
  flags: {
    'dry-run'?: boolean
    yes?: boolean
    'accept-lossy'?: string[]
    reason: string
    until?: Date | null | undefined
  },
): Promise<Published> {
  const rehearse = flags['dry-run'] || !flags.yes
  const goes = await plannedGoes(site, key)
  const response = await site.call('POST', `workspaces/${key}/without-approval`, {
    reason: flags.reason,
    accept: flags['accept-lossy'] ?? [],
    rehearse,
    ...(flags.until === undefined ? {} : { until: flags.until?.toISOString() ?? null }),
  })
  if (!response.ok) {
    const problem = await problemOf(response)
    if (response.status === 400) throw new CliError('usage', problem.message)
    if ([SCHEDULED_CHANGE, LOCKED_CODE].includes(problem.problem.code)) throw problem
    const blockers = (problem.problem.items ?? []).map(String)
    if (blockers.length === 0)
      throw new CliError(
        response.status === 404 ? 'not_found' : response.status === 409 ? 'conflict' : 'refused',
        problem.message,
      )
    io.say(`  ${problem.message}`)
    for (const b of blockers) io.say(`  ${b}`)
    return {
      published: false,
      blockers,
      changeId: null,
      outcome: blockers.some((b) => /accept/i.test(b)) ? 'lossy_unaccepted' : 'conflicts_found',
      changedNothing: true,
      ...NOTHING_GOES,
    }
  }
  sayGoes(io, goes)
  const answer = (await response.json()) as {
    workflows?: string[]
    request?: { changeKey: string | null } | null
    warnings?: string[]
  }
  const without = (answer.workflows ?? []).map((w) => `"${w}"`).join(', ')
  if (rehearse) {
    io.say(
      `  it would be published without the approval of ${without}${flags.yes ? '' : ': --yes publishes it'}`,
    )
    return { published: false, blockers: [], changeId: null, changedNothing: true, ...goes }
  }
  io.say(`  published without ${without ? `the approval of ${without}` : 'approval'}`)
  for (const warning of answer.warnings ?? []) io.say(`  ${warning}`)
  return {
    published: true,
    blockers: [],
    changeId: answer.request?.changeKey ?? null,
    changedNothing: false,
    warnings: answer.warnings ?? [],
    ...goes,
  }
}
