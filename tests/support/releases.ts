/** Releases through the back office's routes, for the stories about them (790). */
import { webhookPayload } from '../../packages/server/src/webhooks.ts'
import type { Harness } from './harness.ts'
import { API, type Site } from './waiting-workspaces.ts'

export const RELEASES = `${API}/releases`

export interface Release {
  key: string
  name: string
  state: string
  waiting: number
  says: string[]
  mayPublish: boolean
  change: string | null
  goLive?: { at: string; by: { name: string }; reason: string | null; mayUnschedule: boolean }
  workspaces: Array<{
    key?: string
    name?: string
    owner: string
    state: string
    mayTakeOut: boolean
  }>
  conflicts: Array<{
    id: string
    name: string
    what?: string
    sides: Array<{ value?: unknown; mayTake: boolean; again: boolean }>
  }>
}

export const releaseCall = (s: Site, who: Harness, method: string, path: string, body?: unknown) =>
  s.call(
    who,
    method,
    path ? `${RELEASES}/${path}` : RELEASES,
    body ?? (method === 'POST' ? {} : undefined),
  )

export const make = async (s: Site, who: Harness, name: string, workspaces: string[] = []) =>
  (await (
    await s.ok(await releaseCall(s, who, 'POST', '', { name, workspaces }), 201)
  ).json()) as Release

export const show = async (s: Site, who: Harness, key: string) =>
  (await (await s.ok(await releaseCall(s, who, 'GET', key))).json()) as Release

/** Each release event, with what a webhook is posted. */
export const eventsOf = async (s: Site) =>
  (
    await s.db.q
      .selectFrom('content_event')
      .select(['kind', 'facts'])
      .where('entity_type', '=', 'Release')
      .orderBy('occurred_at')
      .orderBy('create_date')
      .execute()
  ).map((e) => {
    const { webhook } = JSON.parse(String(e.facts)) as {
      webhook: Parameters<typeof webhookPayload>[0]
    }
    return { kind: String(e.kind), payload: webhookPayload(webhook, 'default' as never) }
  })

export const runs = (s: Site) =>
  s.db.q
    .selectFrom('content_transfer_run')
    .select(['id', 'change_key', 'name', 'applied_by'])
    .orderBy('started_at')
    .execute()
