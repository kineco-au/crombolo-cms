/**
 * What another site published that this one lacks, taken here in the order it was made there, and
 * published with `--publish`: `workspace pull --from` (story 386), `workspace open --from` (story 732).
 */
import { CHANGES_PUBLISHED } from '@crombolo/transfer'
import { sendPublicFiles } from './change-public-files.ts'
import type { Io } from './site.ts'
import { jsonOf, type WorkSite } from './work-site.ts'
import { publishWorkspaces } from './workspace-commands.ts'

/** A change the other site holds and this one does not. */
export interface ComingChange {
  id: string
  key: string
  kind: string
  name: string | null
}

/** A change taken that is not published here yet; `workspace` is null where it is somebody else's. */
export interface WaitingHere {
  key: string
  name: string | null
  workspace: string | null
  /** It has been worked in here since it was taken, so it is published by itself. */
  opened?: true
}

export interface Brought {
  /** The keys of those brought, each in Main here now. */
  applied: string[]
  /** Those taken that wait here to be published. */
  waiting: WaitingHere[]
  /** Those not taken, the first of them following what waits. */
  behind: Array<{ key: string; name: string | null }>
  /** The workspace here holding the change that met a conflict; nothing after it is brought. */
  workspace: string | null
  conflicts: Array<{ says: string }>
  /** Whether one was not taken, over a conflict or a refusal. */
  stopped: boolean
  /** What failed on the way, for the caller to throw. */
  error?: unknown
}

/** A change undone there that this site still holds. */
export interface UndoneThere {
  key: string
  name: string | null
  /** Its id here, to revert it by; null where it came with a copy of the whole site. */
  here: string | null
}

export interface Lacked {
  /** What stands there and is not here, oldest first. */
  changes: ComingChange[]
  undoneThere: UndoneThere[]
  /** What is said of each that is here and was undone here, so isn't brought again (story 1119). */
  undoneHere: string[]
  /** Those of `changes` taken already, with the workspace each waits in. */
  waiting: ReadonlyMap<string, Pick<WaitingHere, 'workspace' | 'opened'>>
  /** The site has more changes than it lists, and this one may lack some of those. */
  older: boolean
}

/** How many changes a site lists at once, the newest. */
export const LISTED = 500

const BROUGHT = new Set(['published-workspace', 'edit', 'approval'])
/** A run of a whole site or a bundle, which isn't undone for one change in it. */
const WHOLE = new Set(['replace', 'bundle'])

/** The changes made there that this site lacks, but for those undone there (story 1170). */
export async function changesLacked(here: WorkSite, there: WorkSite): Promise<Lacked> {
  const { items, total } = await there.json<{
    items: Array<ComingChange & { status?: string }>
    total?: number
  }>('GET', `changes?skip=0&take=${LISTED}`)
  const candidates = items.filter((c) => BROUGHT.has(c.kind)).reverse()
  // A site on an earlier release says nothing of those undone.
  const {
    held,
    undone: undoneHere = [],
    waiting = [],
  } = await here.json<{
    held: string[]
    waiting?: Array<Pick<WaitingHere, 'key' | 'workspace' | 'opened'>>
    undone?: Array<{ key: string; says: string }>
  }>('GET', `changes/held?keys=${candidates.map((c) => c.key).join(',')}`)
  const undone = candidates.filter((c) => c.status === 'reverted')
  const standing = candidates.filter((c) => c.status !== 'reverted')
  const undoneThere: UndoneThere[] = []
  const undoneToo = new Set(undoneHere.map(({ key }) => key))
  for (const { key, name } of undone.filter((c) => held.includes(c.key) && !undoneToo.has(c.key))) {
    const answered = await here.call('GET', `changes/${key}`)
    const mine = answered.ok
      ? ((await answered.json()) as { id: string; kind: string; status?: string })
      : undefined
    if (mine?.status !== 'reverted')
      undoneThere.push({ key, name, here: mine && !WHOLE.has(mine.kind) ? mine.id : null })
  }
  return {
    changes: standing.filter((c) => !held.includes(c.key)),
    undoneThere,
    undoneHere: undoneHere
      .filter(({ key }) => standing.some((c) => c.key === key))
      .map(({ says }) => says),
    waiting: new Map(waiting.map(({ key, ...waits }) => [key, waits])),
    older: (total ?? 0) > LISTED && !(standing[0] && held.includes(standing[0].key)),
  }
}

const whereArgs = (at: { profile?: string; env?: string }) =>
  [at.profile && ` --profile ${at.profile}`, at.env && ` --env ${at.env}`].filter(Boolean).join('')

/** `from` names the other site; `at` is this one, where it is reached by a profile. */
export function sayLacked(
  io: Pick<Io, 'say'>,
  { changes, undoneThere, undoneHere, waiting, older }: Lacked,
  from: string,
  at: { profile?: string; env?: string } = {},
): void {
  const where = whereArgs(at)
  for (const c of changes)
    io.say(
      `  ${c.kind.padEnd(19)} ${c.name ?? c.key}${waiting.has(c.key) ? ' (here, not published)' : ''}`,
    )
  if (older)
    io.say(
      `  These are only the newest ${LISTED} changes on ${from}: this site may lack older ones. A new copy has them all: crombolo pull`,
    )
  else if (changes.length === 0) io.say('  Nothing to bring: this site holds every change there.')
  for (const says of undoneHere) io.say(`  ${says}`)
  for (const { key, name, here } of undoneThere) {
    io.say(`  reverted on ${from}, still here: "${name ?? key}"`)
    io.say(
      here
        ? `    to revert it here: crombolo revert ${here}${where}`
        : '    it came with a copy of the site, so it can’t be reverted here by itself',
    )
  }
}

/** Says which of those taken wait, and how each is published. */
export function sayWaiting(
  io: Pick<Io, 'say'>,
  waiting: readonly WaitingHere[],
  at: { profile?: string; env?: string } = {},
): void {
  if (waiting.length === 0) return
  const where = whereArgs(at)
  io.say(`  ${waiting.length} change(s) here, waiting to be published:`)
  for (const { key, name, workspace, opened } of waiting)
    io.say(
      workspace
        ? `    "${name ?? key}"${opened ? ', worked in here since' : ''}: crombolo changes publish ${workspace}${where} --yes`
        : `    "${name ?? key}", with whoever took it`,
    )
  if (waiting.some(({ opened }) => !opened))
    io.say('  or all of them: run this again with --publish')
}

/** Says which were left, as they follow what waits. */
export function sayBehind(io: Pick<Io, 'say'>, behind: Brought['behind']): void {
  const [first, ...rest] = behind
  if (!first) return
  const more = rest.length > 0 ? ` and ${rest.length} more after it` : ''
  io.say(
    `  not brought yet: "${first.name ?? first.key}"${more}. It follows what waits here: publish that, then run this again`,
  )
}

interface TakenHere {
  ok: boolean
  changeId?: string | null
  conflicts?: Array<{ says: string }>
  workspace?: string | null
  request?: { workflows: string[] } | null
  notes?: Array<{ says: string }>
}

/**
 * Takes each in turn, stopping at the first this site does not take, and with `publish` at the
 * first it does not publish.
 */
export async function bringChanges(
  io: Io,
  here: WorkSite,
  there: WorkSite,
  { changes, waiting: before }: Pick<Lacked, 'changes' | 'waiting'>,
  { publish = false }: { publish?: boolean } = {},
): Promise<Brought> {
  const applied: string[] = []
  const waiting: WaitingHere[] = []
  const stopped = (rest: Partial<Brought> = {}): Brought => ({
    ...{ applied, waiting, behind: [], workspace: null, conflicts: [], stopped: true },
    ...rest,
  })
  // An older site publishes what it takes, so there it is only staged.
  const path = publish
    ? 'changes?publish=true'
    : here.offers(CHANGES_PUBLISHED)
      ? 'changes'
      : 'changes?stage=true'
  try {
    for (const [at, c] of changes.entries()) {
      const taken = before.get(c.key)
      if (taken !== undefined) {
        const waits = { key: c.key, name: c.name, ...taken }
        if (publish && taken.workspace !== null && !taken.opened) {
          const done = await publishWorkspaces(io, here, [taken.workspace], { yes: true })
          if (done.published) {
            applied.push(c.key)
            continue
          }
        }
        waiting.push(waits)
        if (publish) return stopped()
        continue
      }
      const bundle = await there.call('GET', `changes/${c.id}/bundle`)
      if (!bundle.ok) await jsonOf(bundle)
      const bytes = new Uint8Array(await bundle.arrayBuffer())
      const headers = {
        'content-type': 'application/gzip',
        'crombolo-sha256': bundle.headers.get('crombolo-sha256') ?? '',
      }
      // It may meet a conflict only because one before it is not published: then it is left whole.
      if (waiting.length > 0) {
        const checked = await here.call('PUT', 'changes?check=true', bytes, headers)
        if (!checked.ok && checked.status !== 409) await jsonOf(checked)
        const { conflicts: met = [] } = (await checked.json()) as TakenHere
        if (!checked.ok || met.length > 0)
          return stopped({
            stopped: false,
            behind: changes
              .slice(at)
              .filter(({ key }) => !before.has(key))
              .map(({ key, name }) => ({ key, name })),
          })
      }
      await sendPublicFiles(io, { site: there, change: c.id }, here, bytes, { check: false })
      const answered = await here.call('PUT', path, bytes, headers)
      if (!answered.ok && answered.status !== 409) await jsonOf(answered)
      const answer = (await answered.json()) as TakenHere
      for (const n of answer.notes ?? []) io.say(`  note  ${n.says}`)
      const conflicts = answer.conflicts ?? []
      if (!answered.ok || answer.ok === false || conflicts.length > 0) {
        for (const x of conflicts) io.say(`  conflict  ${x.says}`)
        return stopped({ workspace: answer.workspace ?? null, conflicts })
      }
      if (!answer.workspace) {
        applied.push(c.key)
        continue
      }
      waiting.push({ key: c.key, name: c.name, workspace: answer.workspace })
      if (answer.request)
        io.say(`  sent for approval  "${c.name ?? c.key}": ${answer.request.workflows.join(', ')}`)
      if (publish) return stopped()
    }
  } catch (error) {
    return stopped({ error })
  }
  return stopped({ stopped: false })
}
