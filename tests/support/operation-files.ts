/**
 * Story 1221: public files in the sequences of story 938. Each workspace adds one, replaces one and
 * removes one before it goes live; they are to be on every site that has its change, and as they
 * were before it once it is undone.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { breaks, type Fault } from './operation-rules.ts'
import type { SequenceSite } from './operation-site.ts'
import { type OperationsSite, WORKSPACES } from './workspace-operations.ts'

type Files = ReadonlyMap<string, string>
type Change = ReadonlyArray<{ path: string; before: string | undefined; after: string | undefined }>
const POOL = 12

export const filesOf = (site: OperationsSite): Files => {
  const { publicDir } = site.h.server.config
  return new Map(
    (existsSync(publicDir) ? readdirSync(publicDir).sort() : []).map((name) => [
      name,
      readFileSync(join(publicDir, name), 'utf8'),
    ]),
  )
}

export function publicFiles(
  s: SequenceSite,
  second: () => SequenceSite | OperationsSite | undefined,
) {
  for (const site of [s, second()])
    if (site) {
      const { publicDir } = site.h.server.config
      mkdirSync(publicDir, { recursive: true })
      for (let n = 1; n <= POOL; n++)
        for (const what of ['old', 'going'])
          writeFileSync(join(publicDir, `${what}-${n}.txt`), what)
    }
  let should = filesOf(s)
  let tried = 0
  const waiting = new Map<string, Change>()
  const changes = new Map<string, Change>()
  const take = (id: string, change: Change) => {
    changes.set(id, change)
    const next = new Map(should)
    for (const { path, after } of change)
      if (after === undefined) next.delete(path)
      else next.set(path, after)
    should = next
  }
  return {
    /** Puts its three in a workspace about to go live, once. */
    async put(workspace: string): Promise<Fault[]> {
      if (waiting.has(workspace) || tried === POOL) return []
      const n = ++tried
      const change: Change = [
        { path: `new-${n}.txt`, before: undefined, after: `new ${n}` },
        { path: `old-${n}.txt`, before: 'old', after: `replaced ${n}` },
        { path: `going-${n}.txt`, before: 'going', after: undefined },
      ]
      waiting.set(workspace, change)
      const faults: string[] = []
      for (const { path, after } of change) {
        const answer = await s.h.call(
          `${WORKSPACES}/${workspace}/public-files?path=${path}`,
          after === undefined
            ? { method: 'DELETE' }
            : { method: 'PUT', body: new TextEncoder().encode(after) },
        )
        if (!answer.ok) faults.push(`public/${path} was refused: ${await answer.text()}`)
      }
      return breaks('refused', faults)
    },
    published(workspace: string, id: string | undefined) {
      const change = waiting.get(workspace)
      waiting.delete(workspace)
      if (change && id) take(id, change)
    },
    undone(id: string, by: string) {
      const change = changes.get(id)
      if (change)
        take(
          by,
          change.map(({ path, before, after }) => ({ path, before: after, after: before })),
        )
    },
    /** What is in `public/` of each site and shouldn't be, or the other way about. */
    wrong(parted: boolean): Fault[] {
      const says = (site: SequenceSite | OperationsSite, where: string) => {
        const now = filesOf(site)
        return [...new Set([...should.keys(), ...now.keys()])]
          .filter((path) => should.get(path) !== now.get(path))
          .map((path) => `public/${path}${where} is “${now.get(path)}”, not “${should.get(path)}”`)
      }
      const other = parted ? undefined : second()
      return breaks('meant', [...says(s, ''), ...(other ? says(other, ' on the other site') : [])])
    },
  }
}
