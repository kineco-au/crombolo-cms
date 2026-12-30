/**
 * Story 600 against DeepL itself: a page sent through `deepl()` with the real key comes back
 * translated into a workspace, rich text keeps its tags, and merging puts it on the page. A
 * wrong key is refused with DeepL's own reason. Calls DeepL and spends characters from the key's
 * allowance, so `bun test` does not collect it: `bun run test:live`, with `DEEPL_API_KEY` in the
 * repo's `.env`. docs/testing.md, "On demand".
 */
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { TranslationConnector } from '@crombolo/core'
import { ContentTypeRepository, DbDate } from '@crombolo/data'
import { deepl } from '@crombolo/deepl'
import type { JobDetail, Sent } from '@crombolo/server'
import { dialectUnderTest } from '../support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from '../support/harness.ts'
import { SCHEMA_TS, writeFiles } from '../support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api/translation`
const KEY = Bun.env.DEEPL_API_KEY

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/note.type.ts': `import { pageType, richtext, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    body: { type: richtext, name: 'Body', variesByCulture: true },
  },
})
`,
  'components/content-types/note.tsx': 'export default () => <main />\n',
}

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

beforeAll(() => {
  if (!KEY) throw new Error('Set DEEPL_API_KEY in the .env file to run the DeepL tests.')
})

async function site(translation: TranslationConnector) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'translation-deepl-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
      translation,
    },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async <T>(answer: Promise<Response>): Promise<T> => {
    const response = await answer
    const text = await response.text()
    expect(response.status, text).toBeLessThan(300)
    return (text ? JSON.parse(text) : undefined) as T
  }
  await ok(
    send('POST', `${V1}/language`, {
      isoCode: 'de-DE',
      name: 'German',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
  )
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('note'))?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    template: null,
    parent: null,
    values: [
      { alias: 'title', culture: 'en-US', segment: null, value: 'Welcome to the bakery' },
      {
        alias: 'body',
        culture: 'en-US',
        segment: null,
        value: {
          markup:
            '<p>Our <strong>fresh bread</strong> is baked <a href="/hours">every morning</a>.</p>',
          blocks: null,
        },
      },
    ],
    variants: [{ culture: 'en-US', segment: null, name: 'Bakery' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const page = created.headers.get('umb-generated-resource') as string
  const value = async (alias: string, workspace?: string) =>
    (
      await ok<{ values: Array<{ alias: string; culture: string | null; value: unknown }> }>(
        send('GET', `${V1}/document/${page}`, undefined, workspace),
      )
    ).values.find((v) => v.alias === alias && v.culture === 'de-DE')?.value
  const show = (id: string) => ok<JobDetail>(send('GET', `${API}/jobs/${id}`))
  /** Runs the background jobs until the job leaves waiting or fails, or a minute has passed. */
  const settle = async (id: string) => {
    const until = Date.now() + 60_000
    while (Date.now() < until) {
      await h.server.backgroundJobs.runDue()
      const job = await show(id)
      if (job.state !== 'sent' || job.service?.failingSince) return job
      await h.server.db.q
        .updateTable('job')
        .set({ next_attempt_at: DbDate.toDb(new Date(Date.now() - 1000)) })
        .where('state', '=', 'queued')
        .execute()
      await Bun.sleep(250)
    }
    throw new Error('DeepL did not answer within a minute.')
  }
  return { send, ok, page, value, show, settle }
}

describe(`a page translated by DeepL (${dialectUnderTest})`, () => {
  test('comes back into a workspace in German, keeps its tags, and is merged', async () => {
    const s = await site(deepl({ key: KEY }))
    const sent = await s.ok<Sent>(
      s.send('POST', `${API}/jobs`, { via: 'service', pages: [s.page], to: ['de-DE'] }),
    )
    const id = (sent.jobs[0] as { id: string }).id

    const back = await s.settle(id)
    expect(back.service?.failingSince ?? null, back.service?.says).toBeNull()
    expect(back).toMatchObject({ state: 'review', items: [{ problems: [] }] })
    const workspace = back.workspace?.key as string
    expect(await s.value('title')).toBeUndefined()

    const title = (await s.value('title', workspace)) as string
    expect(title).toBeString()
    expect(title).not.toBe('Welcome to the bakery')
    expect(title.toLowerCase()).toContain('bäckerei')

    const body = (await s.value('body', workspace)) as { markup: string }
    expect(body.markup).toMatch(/^<p>.*<strong>.+<\/strong>.*<a href="\/hours">.+<\/a>.*<\/p>$/)
    expect(body.markup).not.toContain('fresh bread')

    await s.ok(s.send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}/publish`, {}))
    expect(await s.value('title')).toBe(title)
    expect((await s.show(id)).state).toBe('done')
  }, 120_000)

  test('a wrong key is refused at send with DeepL’s reason', async () => {
    const s = await site(deepl({ key: 'not-a-real-key:fx' }))
    const answer = await s.send('POST', `${API}/jobs`, {
      via: 'service',
      pages: [s.page],
      to: ['de-DE'],
    })
    const text = await answer.text()
    expect(answer.status, text).toBe(503)
    expect((JSON.parse(text) as { message: string }).message).toBe(
      'DeepL refused the key it was given.',
    )
  }, 120_000)
})
