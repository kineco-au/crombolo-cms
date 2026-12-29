/**
 * `crombolo events status|failed` and `crombolo maintenance resume`, run in a site
 * folder: what is waiting and what gave up, and editing let back on.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync } from 'node:fs'
import {
  ContentEventRepository,
  ContentNotificationRepository,
  readWritesPaused,
  type WebhookDelivery,
  WebhookDeliveryRepository,
} from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'

// Each test runs the CLI in a process of its own, which on a CI runner can take seconds.
setDefaultTimeout(60_000)

const sites: LocalSite[] = []
afterEach(() => {
  while (sites.length > 0) rmSync(sites.pop()?.dir as string, { recursive: true, force: true })
})

async function site(): Promise<LocalSite> {
  const made = localSite('settings-cli')
  sites.push(made)
  await (await bootstrapDatabase(made.config)).db.close()
  return made
}

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface Queue {
  name: string
  pending: number
  running: number
  failed: number
  oldestPending: string | null
}
interface Failed {
  queue: string
  id: string
  what: string
  error: string | null
}

/** One of each queue's items failed, and a change left waiting. */
async function queued(here: LocalSite) {
  return withSiteDb(here, async (db) => {
    const events = new ContentEventRepository(db)
    const event = await events.record({
      kind: 'content.published',
      entityType: 'document',
      entityKey: 'home-key',
      facts: { v: 1 },
      actor: {},
    })
    await events.fail(event, 'the dispatcher gave up')
    const waiting = await events.record(
      { kind: 'content.saved', entityType: 'document', entityKey: null, facts: {}, actor: {} },
      new Date('2026-01-02T03:04:05Z'),
    )
    const deliveries = new WebhookDeliveryRepository(db)
    const [delivery] = await deliveries.enqueue([
      { subscriber: 'hook-key', eventAlias: 'Umbraco.ContentPublish', payload: {} },
    ])
    const claimed = await deliveries.claim(delivery as string)
    await deliveries.fail(claimed as WebhookDelivery, '503 from the subscriber')
    const notifications = new ContentNotificationRepository(db)
    await notifications.enqueue([
      {
        recipientUserKey: 'editor-key',
        actionId: 'Umb.Document.Publish',
        nodeKey: 'home-key',
        nodeName: 'Home',
        actorUserKey: null,
        actorName: null,
        detail: null,
        occurredAt: new Date(),
        runAfter: new Date(),
      },
    ])
    const [notification] = await notifications.all()
    await notifications.fail([notification?.id as string], 'no mail server')
    return { event, waiting, delivery: delivery as string, notification: notification?.id }
  })
}

describe('events status', () => {
  test('a quiet site has nothing waiting in any queue, and points at nothing', async () => {
    const here = await site()
    const { queues } = json<{ queues: Queue[] }>(cli(here, ['events', 'status', '-o', 'json']))
    expect(queues).toEqual([
      { name: 'changes', pending: 0, running: 0, failed: 0, oldestPending: null },
      { name: 'webhooks', pending: 0, running: 0, failed: 0, oldestPending: null },
      { name: 'notifications', pending: 0, running: 0, failed: 0, oldestPending: null },
    ])
    const text = cli(here, ['events', 'status'])
    expect(text.code, text.err).toBe(0)
    expect(text.out).toContain('changes waiting to go out')
    expect(text.out).not.toContain('crombolo events failed')
  })

  test('counts what waits and what failed in each queue, with the oldest waiting', async () => {
    const here = await site()
    await queued(here)
    const { queues } = json<{ queues: Queue[] }>(cli(here, ['events', 'status', '-o', 'json']))
    expect(queues).toEqual([
      {
        name: 'changes',
        pending: 1,
        running: 0,
        failed: 1,
        oldestPending: expect.any(String),
      },
      { name: 'webhooks', pending: 0, running: 0, failed: 1, oldestPending: null },
      { name: 'notifications', pending: 0, running: 0, failed: 1, oldestPending: null },
    ])
    const text = cli(here, ['events', 'status'])
    expect(text.out).toMatch(/changes waiting to go out\s+1 waiting {2}1 failed {2}oldest /)
    expect(text.out).toContain('`crombolo events failed` lists them')
  })
})

describe('events failed', () => {
  test('says nothing has failed when nothing has', async () => {
    const here = await site()
    expect(json<{ items: Failed[] }>(cli(here, ['events', 'failed', '-o', 'json']))).toEqual({
      items: [],
    })
    expect(cli(here, ['events', 'failed']).out).toContain('Nothing has failed.')
  })

  test('lists what gave up in each queue, with what it was and why', async () => {
    const here = await site()
    const ids = await queued(here)
    const { items } = json<{ items: Failed[] }>(cli(here, ['events', 'failed', '-o', 'json']))
    expect(items).toEqual([
      {
        queue: 'changes',
        id: ids.event,
        what: 'content.published home-key',
        error: 'the dispatcher gave up',
      },
      {
        queue: 'webhooks',
        id: ids.delivery,
        what: 'Umbraco.ContentPublish to hook-key',
        error: '503 from the subscriber',
      },
      {
        queue: 'notifications',
        id: ids.notification as string,
        what: 'Umb.Document.Publish on "Home"',
        error: 'no mail server',
      },
    ])
    const text = cli(here, ['events', 'failed'])
    expect(text.out).toContain(`changes       ${ids.event}  content.published home-key`)
    expect(text.out).toContain('    no mail server')
  })

  test('--limit lists at most that many of each, and refuses less than one', async () => {
    const here = await site()
    await queued(here)
    await withSiteDb(here, async (db) => {
      const events = new ContentEventRepository(db)
      const another = await events.record({
        kind: 'content.deleted',
        entityType: 'document',
        entityKey: 'gone-key',
        facts: {},
        actor: {},
      })
      await events.fail(another, 'again')
    })
    const { items } = json<{ items: Failed[] }>(
      cli(here, ['events', 'failed', '--limit', '1', '-o', 'json']),
    )
    expect(items.map((item) => item.queue)).toEqual(['changes', 'webhooks', 'notifications'])
    const refused = cli(here, ['events', 'failed', '--limit', '0'])
    expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(refused.err).toContain('Expected an integer greater than or equal to 1')
  })
})

describe('maintenance resume', () => {
  test('lets editors save again after a pause, and is recorded in the audit log', async () => {
    const here = await site()
    expect(cli(here, ['maintenance', 'pause', '--reason', 'moving']).code).toBe(0)
    expect((await withSiteDb(here, readWritesPaused))?.reason).toBe('moving')

    const resumed = cli(here, ['maintenance', 'resume', '-o', 'json'])
    expect(json<{ paused: boolean }>(resumed)).toEqual({ paused: false })
    expect(await withSiteDb(here, readWritesPaused)).toBeUndefined()
    const audit = await withSiteDb(here, (db) =>
      db.query<{ action: string }>("SELECT action FROM audit_entry WHERE action = 'ResumeEditing'"),
    )
    expect(audit).toHaveLength(1)
  })

  test('on a site that is not paused it says editing is resumed and changes nothing', async () => {
    const here = await site()
    const run = cli(here, ['maintenance', 'resume'])
    expect(run.code, run.err).toBe(0)
    expect(run.out).toContain('Editing resumed.')
    expect(await withSiteDb(here, readWritesPaused)).toBeUndefined()
  })
})
