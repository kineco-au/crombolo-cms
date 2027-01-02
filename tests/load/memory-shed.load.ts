/**
 * Story 699: a site pushed past each threshold of its memory limit, in a container with that
 * limit and no swap: it warns, gives up its previews, recovers, restarts itself once where it is
 * supervised, and is held back where a restart would not help. Pages are served and edits saved
 * throughout. Its times are shortened: half a minute for the five. docs/testing.md, "A site short
 * of memory".
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { DEFAULT_BACKOFFICE_PATH } from '@crombolo/core'
import { API, WORKSPACES } from '../integration/support/back-office.ts'
import { CappedSite, type CappedSiteOptions, dockerAnswers } from './support/capped-site.ts'
import { buildMemorySite, IMAGE, removeMemorySite } from './support/memory-site.ts'

// Room above the shed threshold, at 922 MB, for the site to go on working in.
const MEMORY_MB = 1024
const CLOSE_MB = 870
const SHORT_MB = 955
const RESTART_MINUTES = 0.5

const why =
  Bun.env.CROMBOLO_DB === 'postgres'
    ? 'SQLite is the case held: with Postgres the database is outside the limit'
    : !dockerAnswers() && !Bun.env.CI
      ? 'it starts containers of its own, so it runs where docker does: `bun run docker:test:load:memory`'
      : undefined
if (why) console.log(`  memory-shed skipped: ${why}`)

type Standing = { state: string; usedMb: number; limitMb: number; paused: string[] }

describe.skipIf(why !== undefined)('a site short of memory', () => {
  const sites: CappedSite[] = []
  let pages: string[] = []
  const create = (env: Record<string, string>, more: Partial<CappedSiteOptions> = {}) => {
    const site = CappedSite.create({
      image: IMAGE,
      memoryMb: MEMORY_MB,
      env: {
        CROMBOLO_SCHEMA_WRITABLE: 'true',
        CROMBOLO_MEMORY_RESTART_MINUTES: String(RESTART_MINUTES),
        ...env,
      },
      ...more,
    })
    sites.push(site)
    return site
  }
  beforeAll(async () => {
    pages = await buildMemorySite()
  })
  afterAll(() => {
    for (const site of sites) site.remove()
    removeMemorySite()
  })

  const standing = async (site: CappedSite) =>
    (await (await fetch(`${site.admin.origin}/health`)).json()) as {
      degraded: boolean
      memory: Standing
    }
  /** Keeps it at `mb`, whatever it gives up, until it says it is in this state. */
  const until = async (site: CappedSite, state: string, seconds: number, mb?: number) => {
    const started = performance.now()
    let last = ''
    while (performance.now() - started < seconds * 1000) {
      if (mb) await site.press(mb)
      last = (await standing(site)).memory.state
      if (last === state) {
        const took = ((performance.now() - started) / 1000).toFixed(0)
        console.log(`  ${state.padEnd(6)} after ${took} s, ${site.heldMb.toFixed(0)} MB held`)
        return
      }
      await Bun.sleep(500)
    }
    throw new Error(`It was ${last}, not ${state}, after ${seconds} s: ${site.heldMb} MB held`)
  }
  const banner = async (site: CappedSite) =>
    (
      (await (
        await site.admin.send(`${DEFAULT_BACKOFFICE_PATH}/crombolo/api/maintenance`)
      ).json()) as { memory?: string }
    ).memory

  test('gives up its previews, goes on serving, recovers, and restarts once', async () => {
    const site = create({ CROMBOLO_SUPERVISED: 'true' }, { restart: 'unless-stopped' })
    await site.start()
    await site.signIn()
    const json = async <T>(method: string, path: string, body?: unknown, workspace?: string) => {
      const response = await site.admin.call(method, path, body, workspace)
      const text = await response.text()
      if (response.status >= 300) throw new Error(`${path} answered ${response.status}: ${text}`)
      return (text ? JSON.parse(text) : undefined) as T
    }

    // A visitor, for as long as the site is up; what fails is held against it.
    const failed: string[] = []
    let served = 0
    let visiting = true
    const visitor = (async () => {
      for (let n = 0; visiting; n++) {
        const path = pages[n % pages.length] as string
        const status = await fetch(`${site.admin.origin}${path}`)
          .then(async (response) => {
            await response.arrayBuffer()
            return response.status
          })
          .catch((error: unknown) => String(error))
        if (status === 200) served++
        else failed.push(`${path}: ${status}`)
        await Bun.sleep(50)
      }
    })()

    const home = (
      await json<{ items: Array<{ id: string }> }>('GET', `${API}/tree/document/root?skip=0&take=1`)
    ).items[0]?.id as string
    let edits = 0
    const edit = async () => {
      const title = `Edited ${++edits}`
      const { key } = await json<{ key: string }>('POST', WORKSPACES, { name: title })
      const document = await json<{ values: Array<{ alias: string; value: unknown }> }>(
        'GET',
        `${API}/document/${home}`,
        undefined,
        key,
      )
      const values = document.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v))
      expect(values).not.toEqual(document.values)
      await json('PUT', `${API}/document/${home}`, { ...document, values }, key)
      await json('POST', `${WORKSPACES}/${key}/publish`, { accept: [] })
      const saved = await json<typeof document>('GET', `${API}/document/${home}`)
      expect(saved.values.find((v) => v.alias === 'title')?.value).toBe(title)
    }

    const { key } = await json<{ key: string }>('POST', WORKSPACES, { name: 'New header' })
    await json(
      'PUT',
      `${API}/partial-view/${encodeURIComponent('/shared/CartLink.tsx')}`,
      { content: 'export default () => <a href="/cart/">Your cart</a>\n' },
      key,
    )
    const preview = async () =>
      (
        await json<{ status: string }>(
          'GET',
          `${WORKSPACES}/${key}/render?path=${encodeURIComponent(pages.at(-1) as string)}`,
        )
      ).status
    const previews = () => site.processes().filter((one) => one.name === 'workspace').length
    expect(await preview()).toBe('ok')
    expect(previews()).toBe(1)
    await Bun.sleep(RESTART_MINUTES * 60_000)

    await until(site, 'close', 30, CLOSE_MB)
    expect(await banner(site)).toBe('close')
    expect((await standing(site)).degraded).toBe(false)
    expect(previews()).toBe(1)
    await edit()

    await until(site, 'short', 30, SHORT_MB)
    expect(await banner(site)).toBe('short')
    expect(await standing(site)).toMatchObject({
      degraded: true,
      memory: { limitMb: MEMORY_MB, paused: ['previews', 'background jobs'] },
    })
    expect(previews()).toBe(0)
    expect(await preview()).toBe('paused')
    await edit()

    await site.release()
    await until(site, 'ok', 90)
    expect(await banner(site)).toBeUndefined()
    expect(await preview()).toBe('ok')
    expect(site.restarts().count).toBe(0)
    expect(failed).toEqual([])

    // Held there with nothing left to give up, it restarts itself: once, not killed.
    const before = site.restarts().startedAt
    await until(site, 'short', 30, SHORT_MB)
    await edit()
    let held = true
    const holding = (async () => {
      while (held) {
        await site.press(SHORT_MB).catch(() => {})
        await Bun.sleep(1_000)
      }
    })()
    await site.startedAgain(before, 120).finally(() => {
      held = false
    })
    await holding
    expect(site.restarts().count, site.log.slice(-15).join('\n')).toBe(1)
    expect(site.log.join('\n')).toContain('Still short of memory: restarting')
    expect((await standing(site)).memory.state).toBe('ok')
    await site.signIn()
    const kept = await json<{ values: Array<{ alias: string; value: unknown }> }>(
      'GET',
      `${API}/document/${home}`,
    )
    expect(kept.values.find((v) => v.alias === 'title')?.value).toBe(`Edited ${edits}`)
    console.log(`  restarted: ${failed.length} of the visitor's requests came while it was away`)
    failed.length = 0

    // Within the hour, it is held back and says it needs a larger instance.
    await Bun.sleep(RESTART_MINUTES * 60_000)
    await until(site, 'held', 90, SHORT_MB)
    expect(await banner(site)).toBe('held')
    await edit()
    await Bun.sleep(5_000)
    expect(site.restarts().count).toBe(1)
    visiting = false
    await visitor
    expect(failed).toEqual([])
    expect(served).toBeGreaterThan(500)
    await site.step('held back', async () => {})
    site.remove()
  }, 900_000)

  test('over from the start it stays up, held back; with no supervisor named it never restarts', async () => {
    // Its own memory is over a tenth of the limit from the first look at it.
    const fromTheStart = create(
      { CROMBOLO_SUPERVISED: 'true', CROMBOLO_MEMORY_SHED_PERCENT: '10' },
      { restart: 'unless-stopped' },
    )
    const unsupervised = create({}, { restart: 'unless-stopped' })
    await fromTheStart.start()
    await unsupervised.start()
    await until(fromTheStart, 'held', 60)
    await until(unsupervised, 'short', 60, SHORT_MB)
    const started = performance.now()
    while (performance.now() - started < (RESTART_MINUTES * 60 + 20) * 1000) {
      await unsupervised.press(SHORT_MB)
      await Bun.sleep(1_000)
    }
    expect((await standing(unsupervised)).memory.state).toBe('short')
    expect((await standing(fromTheStart)).memory.state).toBe('held')
    for (const site of [fromTheStart, unsupervised]) {
      expect(site.restarts().count).toBe(0)
      expect((await fetch(`${site.admin.origin}/`)).status).toBe(200)
    }
  }, 600_000)
})
