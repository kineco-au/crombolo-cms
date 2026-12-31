/**
 * What another site published that this one lacks, brought into this one's Main in the order it
 * was made there: `workspace pull --from` (story 386) and `workspace open --from` (story 732).
 */
import { sendPublicFiles } from './change-public-files.ts'
import type { Io } from './site.ts'
import { jsonOf, type WorkSite } from './work-site.ts'

/** A change the other site holds and this one does not. */
export interface ComingChange {
  id: string
  key: string
  kind: string
  name: string | null
}

export interface Brought {
  /** The keys of those brought, each in Main here now. */
  applied: string[]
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
  const { held, undone: undoneHere = [] } = await here.json<{
    held: string[]
    undone?: Array<{ key: string; says: string }>
  }>('GET', `changes/held?keys=${candidates.map((c) => c.key).join(',')}`)
  const undone = candidates.filter((c) => c.status === 'reverted')
  const standing = candidates.filter((c) => c.status !== 'reverted')
  const undoneThere: UndoneThere[] = []
  for (const { key, name } of undone.filter((c) => held.includes(c.key))) {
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
    older: (total ?? 0) > LISTED && !(standing[0] && held.includes(standing[0].key)),
  }
}

/** `from` names the other site; `at` is this one, where it is reached by a profile. */
export function sayLacked(
  io: Pick<Io, 'say'>,
  { changes, undoneThere, undoneHere, older }: Lacked,
  from: string,
  at: { profile?: string; env?: string } = {},
): void {
  const where = [at.profile && ` --profile ${at.profile}`, at.env && ` --env ${at.env}`]
    .filter(Boolean)
    .join('')
  for (const c of changes) io.say(`  ${c.kind.padEnd(19)} ${c.name ?? c.key}`)
  if (older)
    io.say(
      `  These are only the newest ${LISTED} changes on ${from}: this site may lack older ones. A new copy has them all: crombolo pull`,
    )
  else if (changes.length === 0) io.say('  Nothing to bring: this site holds every change there.')
  for (const says of undoneHere) io.say(`  ${says}`)
  for (const { key, name, here } of undoneThere) {
    io.say(`  undone on ${from}, still here: "${name ?? key}"`)
    io.say(
      here
        ? `    to undo it here: crombolo revert ${here}${where}`
        : '    it came with a copy of the site, so it can’t be undone here by itself',
    )
  }
}

/** Brings each in turn, stopping at the first this site does not take. */
export async function bringChanges(
  io: Io,
  here: WorkSite,
  there: WorkSite,
  lacked: readonly ComingChange[],
): Promise<Brought> {
  const applied: string[] = []
  try {
    for (const c of lacked) {
      const taken = await there.call('GET', `changes/${c.id}/bundle`)
      if (!taken.ok) await jsonOf(taken)
      const bytes = new Uint8Array(await taken.arrayBuffer())
      await sendPublicFiles(io, { site: there, change: c.id }, here, bytes, { check: false })
      const answered = await here.call('PUT', 'changes', bytes, {
        'content-type': 'application/gzip',
        'crombolo-sha256': taken.headers.get('crombolo-sha256') ?? '',
      })
      if (!answered.ok && answered.status !== 409) await jsonOf(answered)
      const answer = (await answered.json()) as {
        ok: boolean
        conflicts?: Array<{ says: string }>
        workspace?: string
        notes?: Array<{ says: string }>
      }
      for (const n of answer.notes ?? []) io.say(`  note  ${n.says}`)
      if (!answer.ok) {
        const conflicts = answer.conflicts ?? []
        for (const x of conflicts) io.say(`  conflict  ${x.says}`)
        return { applied, workspace: answer.workspace ?? null, conflicts, stopped: true }
      }
      applied.push(c.key)
    }
  } catch (error) {
    return { applied, workspace: null, conflicts: [], stopped: true, error }
  }
  return { applied, workspace: null, conflicts: [], stopped: false }
}
