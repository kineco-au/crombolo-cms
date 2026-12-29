/**
 * Story 636: before a step older servers cannot follow, `upgrade` tells them and waits for each to
 * step aside or stop; then names them, and raises `Crombolo.SiteUpgraded`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  acknowledgeHolding,
  ContentEventRepository,
  cacheInstructionsAfter,
  type Db,
  readHoldingAnnouncement,
  recordInLedger,
  touchServer,
} from '@crombolo/data'
import {
  afterUpgrade,
  breakingSteps,
  describeOlderServer,
  olderServers,
  SITE_UPGRADED,
  stepAsideFirst,
  VERSION,
} from '@crombolo/server'
import { migratedDb } from './support/db.ts'

const open: Db[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

async function db() {
  const made = await migratedDb()
  open.push(made)
  return made
}

const server = (d: Db, nodeId: string, release: string | null, role = 'web') =>
  touchServer(d, {
    nodeId,
    version: '1',
    revision: '1',
    role,
    cromboloVersion: release ?? undefined,
  })

describe('servers on an older release', () => {
  test('a contract breaks them; an expand does not', () => {
    expect(
      breakingSteps([
        { name: 'AddThing', kind: 'expand' },
        { name: 'DropThing', kind: 'contract' },
        { name: 'Plain' },
      ]),
    ).toEqual(['DropThing'])
  })

  test('are the running ones before this release, or with none recorded', async () => {
    const d = await db()
    await server(d, 'old', '0.1.0')
    await server(d, 'unknown', null)
    await server(d, 'current', VERSION)
    expect((await olderServers(d)).map((s) => s.nodeId).sort()).toEqual(['old', 'unknown'])
  })

  test('the wait ends as each says it holds, stops being seen, or never answers', async () => {
    const d = await db()
    await server(d, 'answers', '0.1.0')
    await server(d, 'silent', '0.1.0', 'worker')
    let clock = Date.now()
    let polls = 0
    const servers = await stepAsideFirst(d, ['DropThing'], 'me', {
      pollMs: 100,
      marginMs: 60_000,
      timeoutMs: 5_000,
      now: () => clock,
      sleep: async () => {
        polls += 1
        if (polls === 1) {
          expect(await readHoldingAnnouncement(d)).toMatchObject({
            release: VERSION,
            steps: ['DropThing'],
          })
          await acknowledgeHolding(d, 'answers', {
            at: new Date(clock + 1).toISOString(),
            release: '0.1.0',
            pages: 1,
            bytes: 2048,
            fallback: null,
          })
        }
        clock += 1_000
      },
    })
    const by = Object.fromEntries(servers.map((s) => [s.nodeId, s]))
    expect(by.answers?.state).toBe('holding')
    expect(by.answers?.held?.bytes).toBe(2048)
    expect(by.silent?.state).toBe('silent')
    expect(describeOlderServer(by.answers as never)).toBe(
      'answers (web) on 0.1.0 answers the holding page until it is replaced',
    )
    expect(describeOlderServer(by.silent as never)).toBe(
      'silent (worker) on 0.1.0 did not answer: restart it on this release',
    )
  })

  test('one unseen for a poll and the margin has stopped', async () => {
    const d = await db()
    await server(d, 'gone', '0.1.0')
    let clock = Date.now()
    const servers = await stepAsideFirst(d, ['DropThing'], 'me', {
      pollMs: 100,
      marginMs: 200,
      now: () => clock,
      sleep: async () => {
        clock += 500
      },
    })
    expect(servers.map((s) => s.state)).toEqual(['gone'])
  })

  test('with none older it announces nothing', async () => {
    const d = await db()
    await server(d, 'current', VERSION)
    expect(await stepAsideFirst(d, ['DropThing'], 'me', { pollMs: 100 })).toEqual([])
    expect(await readHoldingAnnouncement(d)).toBeUndefined()
  })

  test('after a breaking step older servers go on holding, every server reloads and a CDN is told', async () => {
    const d = await db()
    await server(d, 'old', '0.1.0')
    await stepAsideFirst(d, ['DropThing'], 'me', {
      pollMs: 100,
      timeoutMs: 0,
    })
    const before = (await cacheInstructionsAfter(d, 0)).length
    await recordInLedger(d, { name: 'DropThing', kind: 'contract', durationMs: 1 })
    await afterUpgrade(d, { finished: true, steps: ['DropThing'], ledger: 0 })
    expect(await readHoldingAnnouncement(d)).toMatchObject({
      release: VERSION,
      steps: ['DropThing'],
    })
    const instructions = await cacheInstructionsAfter(d, 0)
    expect(instructions.length).toBe(before + 1)
    expect(instructions.at(-1)).toMatchObject({ kind: 'schema', createdBy: null })
    const events = new ContentEventRepository(d)
    const due = await events.due(new Date(Date.now() + 1_000))
    const raised = await Promise.all(due.map((id) => events.claim(id)))
    expect(
      raised.map((e) => (e?.facts.webhook as { alias?: string } | undefined)?.alias),
    ).toContain(SITE_UPGRADED)
  })

  test('an upgrade that ran no breaking step withdraws the announcement and raises nothing', async () => {
    const d = await db()
    await server(d, 'old', '0.1.0')
    await stepAsideFirst(d, ['DropThing'], 'me', { pollMs: 100, timeoutMs: 0 })
    expect(await readHoldingAnnouncement(d)).toBeDefined()
    await afterUpgrade(d, { finished: false, steps: ['DropThing'], ledger: 0 })
    expect(await readHoldingAnnouncement(d)).toBeUndefined()
    const events = new ContentEventRepository(d)
    expect(await events.due(new Date(Date.now() + 1_000))).toEqual([])
  })
})
