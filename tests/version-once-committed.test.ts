/**
 * Story 1260: the version of the types that a publish or an undo raises is the server's once the
 * database has it. Until then whatever else it answers is answered as it was before.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { undo } from './support/undone.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.db.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const API = `${BACKOFFICE}/crombolo/api`
const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

interface Seen {
  version: string
  definitions: string | undefined
  catchingUp: boolean
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'version-once-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      sqliteFile: join(root, 'site.sqlite'),
      siteDir: root,
      schemaDir: join(root, 'schema'),
      schemaCacheDir: join(root, 'cache'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const send = (method: string, path: string, body: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
  const ok = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBeLessThan(300)
    return response
  }
  /** What the server says of itself, and by which types it draws its pages. */
  const says = async (): Promise<Seen> => {
    const health = (await (await h.server.fetch(new Request(`${ORIGIN}/health`))).json()) as Seen
    return {
      version: health.version,
      definitions: h.server.cache.served()?.definitions,
      catchingUp: health.catchingUp,
    }
  }
  /** The same, with its pages read just now. */
  const seen = async () => {
    h.server.cache.invalidate()
    await h.server.cache.snapshot()
    return says()
  }
  /** Gives the type a property in a workspace, and answers what publishes that. */
  const changed = async (alias: string) => {
    const { key } = (await (
      await ok(await h.post(`${API}/workspaces`, { name: alias }))
    ).json()) as {
      key: string
    }
    const model = await h.json<{ properties: Array<Record<string, unknown>> }>(
      `${V1}/document-type/${typeKey}`,
    )
    const extra = { id: crypto.randomUUID(), alias, name: alias, sortOrder: 9 }
    const properties = [...model.properties, { ...model.properties[0], ...extra }]
    await ok(await send('PUT', `${V1}/document-type/${typeKey}`, { ...model, properties }, key))
    return () => send('POST', `${API}/workspaces/${key}/publish`, {})
  }
  const page = (name: string) =>
    send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
  return { h, says, seen, changed, page, ok, send }
}

/**
 * What `look` says before the commit, or undefined where it has to wait for it, as one on SQLite's
 * one connection may: holding the commit back for its answer would then wait for ever.
 */
const inTime = async (look: () => Promise<Seen>): Promise<Seen | undefined> => {
  const seen = look()
  seen.catch(() => {})
  const answer = await Promise.race([seen, Bun.sleep(2000).then(() => undefined)])
  if (dialectUnderTest === 'postgres') expect(answer).toBeDefined()
  return answer
}

/** Runs `then` as a request of its own once `work` has written everything and hasn't committed. */
async function beforeItsCommit<T>(work: () => Promise<T>, then: () => Promise<unknown>) {
  const outside = AsyncLocalStorage.snapshot()
  let reached = false
  const over = atStopPoints(async (point) => {
    if (point !== 'publish:all-written' || reached) return
    reached = true
    await outside(then)
  })
  try {
    const answer = await work()
    expect(reached).toBe(true)
    return answer
  } finally {
    over()
  }
}

describe(`the types' version while they are published (${dialectUnderTest}, story 1260)`, () => {
  test('nobody else is told of it before the commit, nor after a publish that fails', async () => {
    const s = await site()
    const before = await s.seen()
    expect(before.catchingUp).toBe(false)
    let between: Seen | undefined
    const publish = await s.changed('extra')
    expectServerError('Stopped.')
    await beforeItsCommit(publish, async () => {
      between = await inTime(s.seen)
      throw new Error('Stopped.')
    }).catch(() => {})
    // With nothing read again: what it said of its pages meanwhile would stand until the next change.
    expect([between ?? before, await s.says()]).toEqual([before, before])
  }, 60_000)

  test('it is the server’s once that is made, and an undo raises it the same way', async () => {
    const s = await site()
    const before = await s.seen()
    const publish = await s.changed('extra')
    let between: Seen | undefined
    const look = async () => {
      between = await inTime(s.seen)
    }
    const published = await s.ok(await beforeItsCommit(publish, look))
    expect(between ?? before).toEqual(before)
    const after = await s.seen()
    expect(after.version).not.toBe(before.version)
    expect(after.definitions).toStartWith(after.version)
    expect(after.catchingUp).toBe(false)

    const { changeId } = (await published.json()) as { changeId: string }
    const made = (await undo(s.h, changeId)).change as { key: string }
    await beforeItsCommit(() => publishedAsMade(s.h, made.key), look)
    expect(between ?? after).toEqual(after)
    const undone = await s.seen()
    expect(undone.version).not.toBe(after.version)
    expect(undone.catchingUp).toBe(false)
  }, 60_000)

  test('a page saved beside the publish is saved, not refused as if the server were behind', async () => {
    const s = await site()
    const publish = await s.changed('extra')
    let saved: Promise<Response> | undefined
    await s.ok(
      await beforeItsCommit(publish, async () => {
        saved = s.page('Beside')
        await Bun.sleep(200)
      }),
    )
    await s.ok((await saved) as Response)
  }, 60_000)
})
