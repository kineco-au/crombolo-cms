/**
 * Story 1043: a change published on one site, taken on a second that nothing else changed, leaves
 * both the same. docs/testing.md, "Operations one after another".
 */
import { REMOTE_API_PATH } from '@crombolo/server'
import { ORIGIN } from './harness.ts'
import { breaks, differs, type Fault, type State, stateOf } from './operation-rules.ts'
import { closeChanges, type SequenceSite } from './operation-site.ts'
import { ACCEPT } from './workspace-operations.ts'

const remote = (s: SequenceSite, path: string, init: RequestInit = {}) =>
  s.h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

/**
 * The first site's outcome as the second has it: what was deleted for good is in the bin (430),
 * and what a change deletes keeps there the text it had, whatever else the change did to it.
 */
function asTaken(before: State, after: State, is: State): State {
  const next = new Map(after)
  for (const [key, item] of after) {
    const was = before.get(key)
    if (was && item.binned && !was.binned)
      next.set(key, { ...item, name: was.name, title: was.title })
  }
  for (const [key, was] of before) {
    if (after.has(key)) continue
    const now = is.get(key)
    if (!now && was.binned) continue
    const above = was.parent !== null && before.has(was.parent) && !after.has(was.parent)
    next.set(key, {
      ...was,
      parent: now?.binned && (above || now.parent === null) ? now.parent : was.parent,
      binned: true,
      live: null,
    })
  }
  return next
}

/** Takes a change of `from` on `to`, publishes it there, and compares the two. */
export async function carried(
  from: SequenceSite,
  to: SequenceSite,
  { change, before, after }: { change: string | undefined; before: State; after: State },
  steps: string[],
  /** The second had something in its bin that the first hasn't: only what the change did is asked. */
  itsOwn = false,
): Promise<Fault[]> {
  const { labels } = from
  const fault = (says: string) => breaks('carried', [says])
  if (!change)
    return differs(labels, before, after).length > 0 ? fault('there is no change to take') : []
  const bundle = await remote(from, `changes/${change}/bundle`)
  if (!bundle.ok) return fault(`it was not given: ${await bundle.text()}`)
  const staged = await remote(to, 'changes?stage=true', {
    method: 'PUT',
    body: await bundle.arrayBuffer(),
    headers: {
      'crombolo-sha256': bundle.headers.get('crombolo-sha256') as string,
      'content-type': 'application/gzip',
    },
  })
  const text = await staged.text()
  if (!staged.ok) return fault(`it was not staged: ${staged.status} ${text}`)
  const said = JSON.parse(text) as { workspace?: string; conflicts: unknown[] }
  if (said.conflicts.length > 0) return fault(`it has a conflict: ${text}`)
  steps.push('take it on the other site: staged')
  if (said.workspace) {
    const at = `${to.workspaces}/${said.workspace}/publish`
    const plan = (await (await to.send('GET', at)).json()) as { findings: Array<{ id: string }> }
    const accept = [...ACCEPT, ...plan.findings.map((f) => f.id)]
    const answer = await to.send('POST', at, { accept })
    if (!answer.ok) return fault(`it was not published: ${await answer.text()}`)
    steps.push('publish it there: done')
  }
  await closeChanges(to)
  const is = await stateOf(to)
  if (itsOwn) {
    const only = (state: State, key: string): State =>
      new Map([...state].filter(([each]) => each === key))
    const changed = [...after.keys()].filter(
      (key) => differs(labels, only(before, key), only(after, key)).length > 0,
    )
    return breaks(
      'carried',
      changed.flatMap((key) =>
        differs(labels, only(asTaken(before, after, is), key), only(is, key)),
      ),
    )
  }
  return breaks('carried', differs(labels, asTaken(before, after, is), is))
}
