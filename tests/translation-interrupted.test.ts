/**
 * Story 965: a server that stops in the middle of a try at a translation service leaves nothing
 * waiting for ever, and nothing asked of the service twice unless someone says so.
 * docs/translation.md, "How a job waits".
 */
import { afterEach, describe, expect, type Mock, spyOn, test } from 'bun:test'
import type { TranslationConnector } from '@crombolo/core'
import { DbDate, TranslationRepository } from '@crombolo/data'
import type { JobDetail } from '@crombolo/server'
import { sampleTranslation } from '@crombolo/translation-sample'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { API, closeSites, MINUTE, site } from './support/translation-site.ts'

const spies: Mock<(...args: never[]) => unknown>[] = []
/** Ends what a test left hanging, as a site waits for its jobs when it closes. */
const hanging: (() => void)[] = []
const forEver = () =>
  new Promise<never>((_, reject) => hanging.push(() => reject(new Error('The test is over.'))))
afterEach(async () => {
  while (spies.length > 0) spies.pop()?.mockRestore()
  while (hanging.length > 0) hanging.pop()?.()
  await Bun.sleep(100)
  await closeSites()
})

type Call = 'translate' | 'submit' | 'collect'

/** The sample service, counting what it is asked, and never answering what a test stops it in. */
function service(options: Parameters<typeof sampleTranslation>[0] = {}) {
  const real = sampleTranslation({ ...options, timeoutMs: 60 * MINUTE })
  const asked: Record<Call, number> = { translate: 0, submit: 0, collect: 0 }
  const silent = new Set<Call>()
  const begun = new Map<Call, () => void>()
  const counted = (call: Call) => {
    const own = real[call]
    if (!own) return {}
    return {
      [call]: (...args: unknown[]) => {
        asked[call]++
        if (!silent.has(call)) return (own as (...args: unknown[]) => unknown).apply(real, args)
        begun.get(call)?.()
        return forEver()
      },
    }
  }
  const connector = {
    ...real,
    ...counted('translate'),
    ...counted('submit'),
    ...counted('collect'),
  } as TranslationConnector
  return { connector, asked, silent, begun }
}

async function interruptible(options?: Parameters<typeof sampleTranslation>[0]) {
  const its = service(options)
  const s = await site(its.connector)
  const db = s.h.server.db
  /** What held the try is gone: its server stopped, and nobody has heard of it since. */
  const silence = () =>
    db.q
      .updateTable('job')
      .set({ claimed_at: DbDate.toDb(new Date(Date.now() - 10 * MINUTE)) })
      .where('state', '=', 'running')
      .execute()
  /** What another server does on finding it: lets it go, then runs what is due. */
  const next = async () => {
    await silence()
    await db.q
      .updateTable('job')
      .set({ state: 'queued', claimed_by: null, claimed_at: null })
      .where('state', '=', 'running')
      .whereRef('attempts', '<', 'max_attempts')
      .execute()
    await db.q
      .updateTable('job')
      .set({ state: 'failed', claimed_by: null, claimed_at: null })
      .where('state', '=', 'running')
      .execute()
    await s.settle()
  }
  /** Begins the try that is due and leaves it where `reached` says it has got to, for ever. */
  const cutOff = async (reached: Promise<void>) => {
    void s.h.server.backgroundJobs.runDue()
    await reached
  }
  const inService = async (call: Call, begin: () => Promise<unknown>) => {
    its.silent.add(call)
    const reached = new Promise<void>((resolve) => its.begun.set(call, resolve))
    await begin()
    await cutOff(reached)
    its.silent.delete(call)
  }
  /** The next call of a repository's method, after `skip` more, never ends. */
  const inStore = (method: 'items' | 'returned' | 'move', skip = 0): Promise<void> =>
    new Promise((resolve) => {
      spies.pop()?.mockRestore()
      const real = TranslationRepository.prototype[method] as (...args: unknown[]) => unknown
      let left = skip
      let stopped = false
      const spy = spyOn(TranslationRepository.prototype, method).mockImplementation(function (
        this: TranslationRepository,
        ...args: unknown[]
      ) {
        if (stopped || left-- > 0) return real.apply(this, args)
        stopped = true
        resolve()
        return forEver()
      } as never)
      spies.push(spy as never)
    })
  const workspaces = async () =>
    (
      await db.q
        .selectFrom('workspace')
        .select('name')
        .where('name', 'like', 'Translation:%')
        .where('state', '=', 'open')
        .execute()
    ).length
  const sentTogether = async (pages: string[]) =>
    (
      (await s.ok<{ jobs: { id: string }[] }>(s.order({ pages, to: ['fr-FR'] }))).jobs[0] as {
        id: string
      }
    ).id
  return { ...s, ...its, next, cutOff, inService, inStore, workspaces, sentTogether, db }
}

describe(`a try cut off by a stop (${dialectUnderTest})`, () => {
  test('before the service was asked is made again by itself', async () => {
    const s = await interruptible()
    const key = await s.page('Ferries', 'Harbour')
    const reached = s.inStore('items')
    const id = await s.sentTogether([key])
    await s.cutOff(reached)
    await s.next()
    const waiting = await s.show(id)
    expect(waiting).toMatchObject({
      state: 'sent',
      service: { tries: 1, stopped: null, says: 'The site stopped before it was sent.' },
    })
    expect(waiting.service?.nextTry).toBeString()
    await s.due()
    expect((await s.show(id)).state).toBe('review')
    expect(s.asked.translate).toBe(1)
  }, 60_000)

  test('as a slow service was asked for it is asked again, and given it once', async () => {
    const s = await interruptible({ submitted: {} })
    const key = await s.page('Ferries', 'Harbour')
    const id = await s.sentTogether([key])
    await s.settle()
    await s.inService('collect', () =>
      s.db.q
        .updateTable('job')
        .set({ next_attempt_at: DbDate.toDb(new Date(Date.now() - 1000)) })
        .where('state', '=', 'queued')
        .execute(),
    )
    await s.next()
    await s.due()
    expect((await s.show(id)).state).toBe('review')
    expect(s.asked).toEqual({ translate: 0, submit: 1, collect: 2 })
  }, 60_000)

  for (const [call, options] of [
    ['translate', {}],
    ['submit', { submitted: {} }],
  ] as const)
    test(`while the service had it says it may have it, and waits to be told: ${call}`, async () => {
      const s = await interruptible(options)
      const key = await s.page('Ferries', 'Harbour')
      let id = ''
      await s.inService(call, async () => {
        id = await s.sentTogether([key])
      })
      await s.next()
      await s.due()
      const told = await s.show(id)
      expect(told).toMatchObject({ state: 'sent', service: { nextTry: null } })
      expect(told.service?.stopped).toBeString()
      expect(told.service?.says).toBe(
        'The site stopped before Sample translation answered, so Sample translation may already have this. If you try again it is sent again, and may be charged for twice.',
      )
      expect(s.asked[call]).toBe(1)
      await s.ok<JobDetail>(s.send('POST', `${API}/jobs/${id}/collect`))
      await s.settle()
      await s.due()
      expect(s.asked[call]).toBe(2)
      expect((await s.show(id)).state).toBe('review')
    }, 60_000)

  for (const [where, method, skip] of [
    ['before its workspace is the job’s', 'move', 0],
    ['between two of its pages', 'returned', 1],
  ] as const)
    test(`as what came back was put in place, ${where}, is finished with nothing asked twice`, async () => {
      const s = await interruptible()
      const one = await s.page('Ferries', 'Harbour')
      const two = await s.page('Trains', 'Station')
      const reached = s.inStore(method, skip)
      const id = await s.sentTogether([one, two])
      await s.cutOff(reached)
      await s.next()
      await s.due()
      const came = await s.show(id)
      expect(came.state).toBe('review')
      expect(came.items.map((item) => item.returned)).toEqual([3, 3])
      const workspace = came.workspace?.key
      expect(await s.text(one, 'title', 'fr-FR', workspace)).toBe('[fr-FR] Harbour')
      expect(await s.text(two, 'title', 'fr-FR', workspace)).toBe('[fr-FR] Station')
      expect(await s.workspaces()).toBe(1)
      expect(s.asked.translate).toBe(1)
      const row = await s.db.q
        .selectFrom('translation_job')
        .select('returned_at')
        .where('id', '=', id)
        .executeTakeFirst()
      expect(row?.returned_at).toBeTruthy()
      await s.ok(s.send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}/publish`, {}))
      expect((await s.show(id)).state).toBe('done')
    }, 60_000)

  test('every time is given up after five, saying so', async () => {
    const s = await interruptible()
    const key = await s.page('Ferries', 'Harbour')
    let reached = s.inStore('items')
    const id = await s.sentTogether([key])
    for (let tries = 1; tries <= 5; tries++) {
      await s.cutOff(reached)
      await s.next()
      expect((await s.show(id)).service?.tries).toBe(tries)
      if (tries === 5) break
      reached = s.inStore('items')
      await s.db.q
        .updateTable('job')
        .set({ next_attempt_at: DbDate.toDb(new Date(Date.now() - 1000)) })
        .where('state', '=', 'queued')
        .execute()
    }
    const stopped = await s.show(id)
    expect(stopped).toMatchObject({
      state: 'sent',
      service: {
        nextTry: null,
        says: 'The site stopped each of the five times this was tried, so it is no longer tried.',
      },
    })
    expect(stopped.service?.stopped).toBeString()
    expect(s.asked.translate).toBe(0)
  }, 60_000)
})

describe(`a translation that came back and could not be put in place (${dialectUnderTest})`, () => {
  test('is tried again with what came back, not sent again', async () => {
    const s = await interruptible()
    const key = await s.page('Ferries', 'Harbour')
    const spy = spyOn(TranslationRepository.prototype, 'returned').mockImplementationOnce(
      async () => {
        throw new Error('the database went away')
      },
    )
    spies.push(spy as never)
    const id = await s.sentTogether([key])
    await s.settle()
    expect((await s.show(id)).state).toBe('sent')
    await s.due()
    expect((await s.show(id)).state).toBe('review')
    expect(s.asked.translate).toBe(1)
  }, 60_000)
})
