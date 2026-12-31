/**
 * Story 1138: a workspace asked to be published by a member who may not publish it. What each of
 * requesting, withdrawing, sending back, publishing and deleting does to one, after the other; and
 * the sequences of story 938 with their workspaces asked for before they go live.
 */
import { UserGroupRepository, WorkspaceRepository } from '@crombolo/data'
import { type Harness, signInAsGroup, V1 } from './harness.ts'
import { type OperationsSite, WORKSPACES } from './workspace-operations.ts'

export const ASKED_OPERATIONS = ['request', 'withdraw', 'send back', 'publish', 'delete'] as const
export type AskedOperation = (typeof ASKED_OPERATIONS)[number]
export type AskedState = 'open' | 'requested' | 'published' | 'deleted'

const DOES: Readonly<Record<AskedState, Partial<Record<AskedOperation, AskedState>>>> = {
  open: { request: 'requested', publish: 'published', delete: 'deleted' },
  requested: { withdraw: 'open', 'send back': 'open', publish: 'published' },
  published: { delete: 'deleted' },
  deleted: {},
}

/** What one is after an operation; undefined where it is refused. Pure. */
export const askedNext = (state: AskedState, operation: AskedOperation): AskedState | undefined =>
  DOES[state][operation]

const ASKER = 'asker'
const askers = new WeakMap<Harness, Harness>()

/** Someone who may change pages and publish nothing. */
async function askerOf(h: Harness): Promise<Harness> {
  const known = askers.get(h)
  if (known) return known
  const groups = new UserGroupRepository(h.server.db)
  const writer = await groups.byAlias('writer')
  if (!writer) throw new Error('There is no writer group.')
  await groups.save({ ...writer, key: crypto.randomUUID(), alias: ASKER, name: 'Asker' })
  const asker = await signInAsGroup(h, ASKER)
  askers.set(h, asker)
  return asker
}

/** Refusals that say it is not one to be asked for: they may publish it, or Main has changed. */
const NOT_ASKED = /You may publish this yourself|cannot be published as it is|can’t be requested/

/**
 * Has a member ask for it, twice; withdraw it; ask again and have it sent back; and ask once more.
 * It is left requested, and nothing of it or of Main is changed. `asked` is false where it is not
 * one to be asked for.
 */
export async function askedFirst(
  s: OperationsSite,
  workspace: string,
): Promise<{ asked: boolean; says: string; faults: string[] }> {
  const asker = await askerOf(s.h)
  const { id } = await asker.json<{ id: string }>(`${V1}/user/current`)
  const repository = new WorkspaceRepository(s.h.server.db)
  const one = await repository.byKey(workspace)
  if (one) await repository.addMember(one.id, id)
  const at = `${WORKSPACES}/${workspace}`
  const by = async (who: Harness, path: string, body: unknown = {}) => {
    const answer = await who.post(`${at}/${path}`, body)
    return { status: answer.status, text: await answer.text() }
  }
  const holds = async () => {
    const read = await s.send('GET', `${at}/changes`)
    return `${read.status} ${await read.text()}`
  }
  const before = await holds()
  const first = await by(asker, 'request-publish')
  if (first.status === 409 && NOT_ASKED.test(first.text))
    return { asked: false, says: `not requested: ${first.text}`, faults: [] }
  const faults: string[] = []
  const expects = (what: string, answer: { status: number; text: string }, status: number) => {
    if (answer.status !== status) faults.push(`${what} answered ${answer.status}: ${answer.text}`)
  }
  expects('requesting it', first, 201)
  expects('requesting it twice', await by(asker, 'request-publish'), 409)
  expects('publishing it as who asked', await by(asker, 'publish'), 403)
  expects('withdrawing it', await by(asker, 'withdraw'), 200)
  expects('requesting it once withdrawn', await by(asker, 'request-publish'), 201)
  expects('sending it back', await by(s.h, 'decline', { note: 'Not yet' }), 200)
  expects('requesting it once sent back', await by(asker, 'request-publish'), 201)
  if ((await holds()) !== before) faults.push('what it holds changed as it was requested')
  return { asked: true, says: 'requested', faults }
}

/** Taken back, so that a workspace whose publish was refused may be changed again. */
export async function askedBack(s: OperationsSite, workspace: string): Promise<void> {
  const answer = await (await askerOf(s.h)).post(`${WORKSPACES}/${workspace}/withdraw`, {})
  await answer.text()
}
