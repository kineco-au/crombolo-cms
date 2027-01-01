/**
 * Story 1148: an operation done in one step makes a change with no workspace. It is held to what
 * one done in a workspace is held to, published as it is or once it is made a workspace.
 */
import { WorkspaceRepository } from '@crombolo/data'
import { settleAnswers } from './answers.ts'
import type { Harness } from './harness.ts'
import { goLive, kindOf, plain, publish, type Run, step } from './operation-pairs.ts'
import {
  breaks,
  closedText,
  type Fault,
  type ItemKind,
  PUBLISHED,
  stateOf,
} from './operation-rules.ts'
import { closeChanges, sequenceSite, type Tree } from './operation-site.ts'
import { OPERATIONS } from './operations.ts'
import { expectUndamaged } from './undamaged.ts'
import { WORKSPACES } from './workspace-operations.ts'

const repository = (h: Harness) => new WorkspaceRepository(h.server.db)

/** Has an open workspace be only a change, as one done in one step is. */
export async function asOnlyAChange(h: Harness, key: string): Promise<void> {
  const one = await repository(h).byKey(key)
  if (one) await repository(h).makeChangeOnly(one.id, one.name)
}

/** *Edit in workspace*. */
export async function editedInWorkspace(h: Harness, key: string): Promise<Response> {
  return h.post(`${WORKSPACES}/${key}/editable`, {})
}

const MET = 'changed by Main too, settled on it and published'
const BINS = new Set(['bin', 'delete'])
export const THEN = ['published', 'made a workspace, changed and published', MET] as const

/** Why an operation isn't done in one step here. */
export function whyNotOnce(tree: Tree, operation: string): string | undefined {
  if (operation === 'undo') return 'undoing what a workspace changed leaves nothing of it'
  if (operation === 'import') return 'an import opens a workspace of its own'
  return OPERATIONS[operation]?.not?.(kindOf(tree, 'branch'), 'a workspace', true)
}

/** Does it in one step, then publishes that, has a second site take it, and undoes it. */
export async function triedOnce(tree: Tree, operation: string, then: (typeof THEN)[number]) {
  const [s, other] = [await sequenceSite(tree), await sequenceSite(tree)]
  const kind: ItemKind = kindOf(tree, 'branch')
  const key = s.keys.item
  const run: Run = { s, faults: [] as Fault[], steps: [], closed: new Set(), began: new Map() }
  const fault = (says: string) => run.faults.push(...breaks('meant', [says]))
  try {
    if (operation === 'publish' && PUBLISHED.has(kind))
      for (const each of [s, other]) {
        await each.ok('PUT', `/${kind}/${each.keys.item}/unpublish`, { cultures: null })
        await closeChanges(each)
      }
    run.began = await stateOf(s)
    run.closed = closedText(run.began)
    const me = await s.h.json<{ id: string }>('/umbraco/management/api/v1/user/current')
    const { change } = await s.h.server.inOneStep(
      { name: 'One step', owner: { key: me.id, name: 'Admin' } },
      async (workspace) => {
        run.workspace = workspace.key
        await step(run, { operation, key, kind, inWorkspace: true })
      },
    )
    if (!change) fault('it left no change')
    else {
      const seen = async () =>
        (
          await s.h.json<{ items: Array<{ key: string; state: string; changeOnly?: boolean }> }>(
            WORKSPACES,
          )
        ).items.find((w) => w.key === change.key && w.state === 'open')?.changeOnly
      if ((await seen()) !== true) fault('it is not marked as only a change')
      const [on, its] =
        tree === 'library' ? [s.keys.deep, 'element' as const] : [s.keys.spare, kind]
      // Story 1333: what both changed is answered while it is only a change.
      if (then === MET) {
        await step(run, { operation: 'change', key, kind, inWorkspace: false })
        if (PUBLISHED.has(kind) && operation !== 'publish') {
          await s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
          await closeChanges(s)
        }
      } else if (then !== 'published') {
        const opened = await editedInWorkspace(s.h, change.key)
        if (!opened.ok) fault(`it was not made a workspace: ${await opened.text()}`)
        if ((await seen()) !== false) fault('it is only a change still')
        await step(run, { operation: 'change', key: on, kind: its, inWorkspace: true })
      }
      // What Main changed since isn't binned over, from a change or a workspace.
      const held = then === MET && kind !== 'folder' && BINS.has(operation)
      if (held) {
        if (await goLive(run, false)) fault('it was binned, though Main changed it since')
      } else await publish(run, true, then === MET ? undefined : other)
      if (((await seen()) !== undefined) !== held) fault(held ? 'it is gone' : 'it is open still')
    }
  } finally {
    for (const each of [s, other])
      await expectUndamaged(each.h).catch((error: Error) => fault(error.message))
    run.faults.push(...breaks('server error', await settleAnswers()))
    for (const each of [s, other]) await each.close().catch(() => {})
  }
  return { steps: run.steps, faults: plain(run, s) }
}
