/** What the release commands share (story 790): a release by its name, as lines, and what settles it. */
import { Args, Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import type { Io } from './site.ts'
import { siteFlags, whereField } from './site-flags.ts'
import { type WorkSite, workspaceNamed } from './work-site.ts'
import { itemShown, minute, shownValue } from './workspace-commands.ts'
import { goLiveWords, type ShownGoLive } from './workspace-requests.ts'

export interface ShownConflict {
  id: string
  kind: string
  key: string
  name: string
  field: string
  what?: string
  sides: Array<{
    workspace?: { key: string; name: string }
    owner: string
    value?: unknown
    hidden?: true
    mayTake: boolean
    again: boolean
  }>
}

export interface ShownRelease {
  key: string
  name: string
  state: string
  waiting: number
  says: string[]
  createdBy: { key: string; name: string }
  createdAt: string
  publishedAt: string | null
  publishedBy: { key: string; name: string } | null
  change: string | null
  goLive?: { at: string; by: { key: string; name: string }; reason: string | null }
  workspaces: Array<{
    key?: string
    name?: string
    owner: string
    changes: number
    state: string
    waitsFor: string[]
  }>
  conflicts: ShownConflict[]
}

/** Story 791: a release, or a workspace scheduled on its own, among what is coming up. */
export interface ComingUp {
  kind: 'release' | 'workspace'
  key?: string
  name?: string
  owner?: string
  state: string
  changes: number
  /** What a workspace does; none from a server before 0.118.0. */
  does?: string
  /** Story 1148: a change with no workspace. */
  changeOnly?: true
  workspaces?: Array<{
    key?: string
    name?: string
    owner: string
    changes: number
    changeOnly?: true
  }>
  goLive?: { at: string; by: { key: string; name: string }; reason: string | null }
}

export interface PublishedAlone {
  kind: 'release' | 'workspace'
  key?: string
  name?: string
  owner?: string
  publishedAt: string
  publishedBy: { key: string; name: string } | null
  changes: number
}

/** What is scheduled there, and the releases that are not yet, in the order the back office has them. */
export const comingUp = async (site: WorkSite): Promise<ComingUp[]> =>
  (await site.json<{ items: ComingUp[] }>('GET', 'releases/coming-up')).items

/** A workspace that may be someone else's, by whose it is. Pure. */
export const whose = (one: { name?: string; owner?: string; changeOnly?: true }): string =>
  one.name ?? `${one.owner}’s ${one.changeOnly ? 'change' : 'workspace'}`

/** When a workspace scheduled on its own goes live, or was asked to as it waits for approval. Pure. */
export const comingWords = (state: string, goLive: NonNullable<ComingUp['goLive']>): string =>
  state === 'for-approval'
    ? `waiting for approval, to go live ${minute(goLive.at)}`
    : goLiveWords({ ...goLive, state: state as ShownGoLive['state'] })

export interface OthersScheduled {
  owner: string
  changes: number
  goLive: ShownGoLive
  release?: { key: string; name: string }
}

/** The scheduled workspaces a person may not open, alone or in a release: whose, never which. Pure. */
export function othersScheduled(rows: readonly ComingUp[]): OthersScheduled[] {
  return rows.flatMap((row) => {
    if (
      !row.goLive ||
      row.state === 'for-approval' ||
      (row.kind === 'release' && row.state === 'not-published')
    )
      return []
    const goLive = { ...row.goLive, state: row.state as ShownGoLive['state'] }
    if (row.kind === 'workspace')
      return row.key || row.changeOnly
        ? []
        : [{ owner: row.owner ?? '', changes: row.changes, goLive }]
    const release = { key: row.key ?? '', name: row.name ?? '' }
    return (row.workspaces ?? []).flatMap(({ key, owner, changes, changeOnly }) =>
      key || changeOnly ? [] : [{ owner, changes, goLive, release }],
    )
  })
}

const { 'include-private': _, ...flags } = siteFlags
export const releaseFlags = flags

export const releaseArg = Args.string({
  required: true,
  description: 'the release, by its name or key',
})

export const takeFlag = Flags.string({
  summary:
    'settle each conflict this workspace is in with its value, or one with <conflict>=<workspace>; repeatable',
  multiple: true,
  helpValue: '<workspace>',
})

export const releaseFields = [
  whereField,
  {
    name: 'release',
    type: 'object',
    nullable: true,
    description:
      'key, name, state (empty, waiting, conflict, ready, scheduled, cannot-publish, not-published or published), says, what it waits for, goLive, workspaces and conflicts',
  },
] as const

export const conflictsField = {
  name: 'conflicts',
  type: 'array',
  items: { type: 'object' },
  description:
    'where two of its workspaces change one thing differently: id, name, what, and sides, each a workspace and its value; --take answers them',
} as const

/** Refused where the site knows no releases. */
export function needsReleases(site: WorkSite): void {
  if (!site.offers('releases'))
    throw new CliError('refused', 'This site needs a newer crombolo for releases.', {
      hint: `${site.site} has to be upgraded first.`,
    })
}

/**
 * A release by its name or key: an open one, else the last published of that name. `toManage`
 * refuses whoever may not rename, delete, publish or schedule one (story 856).
 */
export async function releaseNamed(
  site: WorkSite,
  name: string,
  { toManage = false } = {},
): Promise<ShownRelease> {
  needsReleases(site)
  const { items, published, mayMake } = await site.json<{
    items: ShownRelease[]
    published: ShownRelease[]
    mayMake?: boolean
  }>('GET', 'releases')
  if (toManage && mayMake === false)
    throw new CliError('auth', "This needs the Releases section, which your groups don't give you.")
  const wanted = name.trim().toLowerCase()
  const found =
    items.find((r) => r.key === wanted) ??
    items.find((r) => r.name.toLowerCase() === wanted) ??
    published.find((r) => r.key === wanted || r.name.toLowerCase() === wanted)
  if (found) return found
  throw new CliError('not_found', `There is no release "${name}" on ${site.where()}.`, {
    hint:
      items.length > 0
        ? `Open ones: ${items.map((r) => r.name).join(', ')}.`
        : '`crombolo release new <name>` makes one.',
  })
}

/** Workspaces named with commas between them; a name with a comma in it, whole, is one. */
export async function workspacesNamed(
  site: WorkSite,
  given: string,
): Promise<Array<{ key: string; name: string }>> {
  const names = given
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean)
  if (names.length === 0) throw new CliError('usage', 'Name the workspaces.')
  if (names.length > 1) {
    const whole = await workspaceNamed(site, given.trim(), { changes: true }).catch(() => undefined)
    if (whole) return [whole]
  }
  const out: Array<{ key: string; name: string }> = []
  for (const name of names) out.push(await workspaceNamed(site, name, { changes: true }))
  return out
}

/**
 * The value taken for each conflict: `<workspace>` for every one it is in, or
 * `<conflict>=<workspace>` for one.
 */
export function takesOf(
  given: readonly string[] | undefined,
  conflicts: readonly ShownConflict[],
): Record<string, string> {
  const out: Record<string, string> = {}
  const keyOf = (conflict: ShownConflict, name: string) =>
    conflict.sides.find(
      ({ workspace: w }) =>
        w && (w.key === name.toLowerCase() || w.name.toLowerCase() === name.toLowerCase()),
    )?.workspace?.key
  const one: Array<[ShownConflict, string]> = []
  for (const each of given ?? []) {
    const at = each.indexOf('=')
    const conflict = at > 0 ? conflicts.find((c) => c.id === each.slice(0, at)) : undefined
    if (conflict) {
      one.push([conflict, each.slice(at + 1)])
      continue
    }
    const mine = conflicts.flatMap((c) => {
      const key = keyOf(c, each)
      return key ? [[c, key] as const] : []
    })
    if (mine.length === 0)
      throw new CliError('usage', `"${each}" is in no conflict here.`, {
        hint: 'crombolo release show',
      })
    for (const [c, key] of mine) {
      if (out[c.id] && out[c.id] !== key)
        throw new CliError(
          'usage',
          `Both workspaces of ${itemShown(c)} are taken: answer it with ${c.id}=<workspace>.`,
        )
      out[c.id] = key
    }
  }
  for (const [conflict, name] of one) {
    const key = keyOf(conflict, name)
    if (!key) throw new CliError('usage', `"${name}" is not in ${conflict.id}.`)
    out[conflict.id] = key
  }
  return out
}

export function sayConflicts(io: Io, conflicts: readonly ShownConflict[]): void {
  for (const c of conflicts) {
    io.say(`  conflict  ${itemShown(c)}  ${c.id}`)
    for (const side of c.sides)
      io.say(
        `    ${side.workspace?.name ?? `${side.owner}’s workspace`}  ${side.hidden ? `You may not see "${c.name}".` : 'value' in side ? shownValue(side.value) : ''}`.trimEnd(),
      )
  }
}

const MEMBER: Record<string, string> = {
  approved: 'approved',
  'no-approval': 'no approval needed',
  'needs-approval': 'needs approval',
  'sent-back': 'sent back',
}

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Where a release stands, in words. Pure. */
export function releaseWords(release: ShownRelease): string {
  const { goLive } = release
  if (release.state === 'published')
    return `published ${release.publishedAt ? minute(release.publishedAt) : ''}${release.publishedBy ? ` by ${release.publishedBy.name}` : ''}`
  if (goLive && release.state === 'not-published')
    return `not published ${minute(goLive.at)}: ${goLive.reason}`
  if (goLive)
    return `goes live ${minute(goLive.at)}, scheduled by ${goLive.by.name}${goLive.reason ? `; can’t be published: ${goLive.reason}` : ''}`
  if (release.state === 'empty') return 'no workspaces'
  if (release.state === 'waiting') return `waiting for ${counted(release.waiting, 'workspace')}`
  if (release.state === 'conflict')
    return release.conflicts.length > 0
      ? counted(release.conflicts.length, 'conflict')
      : release.says.join('; ')
  return 'ready'
}

/** A release, each workspace in it with where it stands, and each conflict between them. */
export function sayRelease(io: Io, release: ShownRelease): void {
  io.say(`  ${release.name}  ${releaseWords(release)}`)
  for (const one of release.workspaces) {
    const state =
      one.state === 'waiting'
        ? `waiting for ${one.waitsFor.join(', ') || 'approval'}`
        : (MEMBER[one.state] ?? one.state)
    io.say(
      release.state === 'published'
        ? `    ${one.name ?? `${one.owner}’s workspace`}`
        : `    ${one.name ?? `${one.owner}’s workspace`}  ${counted(one.changes, 'change')}  ${state}`,
    )
  }
  sayConflicts(io, release.conflicts)
}

/** Calls a release's route; a refusal fails with the site's words, each thing in its way its details. */
export async function releaseCall<T>(
  site: WorkSite,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await site.call(method, path, body)
  if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T
  const problem = await problemOf(response)
  if (problem.problem.code === 'ScheduledChange') throw problem
  const items = (problem.problem.items ?? []).map(String)
  throw new CliError(
    response.status === 400
      ? 'usage'
      : response.status === 401 || response.status === 403
        ? 'auth'
        : response.status === 404
          ? 'not_found'
          : response.status === 409
            ? 'conflict'
            : 'refused',
    problem.message,
    items.length > 0 ? { details: items } : {},
  )
}

export interface Looked {
  conflicts: ShownConflict[]
  times: Array<{ workspace: { key: string; name: string }; at: string }>
}

/** The times that would go as these are put in a release, said; refused without `yes`. */
export function dropsTimes(io: Io, looked: Looked, flags: { yes?: boolean; 'dry-run'?: boolean }) {
  if (looked.times.length === 0) return
  if (!flags.yes && !flags['dry-run'])
    throw new CliError(
      'confirmation_required',
      `${looked.times.map((t) => `"${t.workspace.name}" goes live ${minute(t.at)}`).join(', ')}: --yes takes that time off.`,
    )
  for (const time of looked.times)
    io.say(
      `  ${time.workspace.name}  ${flags['dry-run'] ? 'would not go' : 'does not go'} live ${minute(time.at)}`,
    )
}
