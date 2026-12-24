/**
 * What another site published that this one lacks, brought into this one's Main in the order it
 * was made there: `workspace pull --from` (story 386) and `workspace open --from` (story 732).
 */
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

/** The changes made there that this site lacks, oldest first. */
export async function changesLacked(here: WorkSite, there: WorkSite): Promise<ComingChange[]> {
  const { items } = await there.json<{ items: ComingChange[] }>('GET', 'changes?skip=0&take=500')
  const candidates = items
    .filter((c) => c.kind === 'published-workspace' || c.kind === 'edit' || c.kind === 'approval')
    .reverse()
  const { held } = await here.json<{ held: string[] }>(
    'GET',
    `changes/held?keys=${candidates.map((c) => c.key).join(',')}`,
  )
  return candidates.filter((c) => !held.includes(c.key))
}

export function sayLacked(io: Io, lacked: readonly ComingChange[]): void {
  for (const c of lacked) io.say(`  ${c.kind.padEnd(19)} ${c.name ?? c.key}`)
  if (lacked.length === 0) io.say('  Nothing to bring: this site holds every change there.')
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
      const answered = await here.call(
        'PUT',
        'changes',
        new Uint8Array(await taken.arrayBuffer()),
        {
          'content-type': 'application/gzip',
          'crombolo-sha256': taken.headers.get('crombolo-sha256') ?? '',
        },
      )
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
