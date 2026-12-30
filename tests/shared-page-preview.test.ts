/**
 * Story 1003: a draft, its preview and a preview link ask for Pages, as opening the page does.
 * Somebody without it may preview a page only while it is in an open translation job shared with
 * them or a group of theirs. Asked as one of the Translators of a new site.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  TranslationRepository,
  UserGroupRepository,
  UserRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { JobDetail, Sent } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api`
const JOBS = `${API}/translation/jobs`

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/note.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [note]
  },
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
  },
})
`,
  'components/content-types/note.tsx': `export default function Note({ model }) {
  return <main><h1>{model.text('title')}</h1></main>
}
`,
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

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'shared-page-preview-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const { db } = h.server
  const ok = async <T>(answer: Promise<Response>): Promise<T> => {
    const response = await answer
    const text = await response.text()
    expect(response.status, text).toBeLessThan(300)
    return (text ? JSON.parse(text) : undefined) as T
  }
  await ok(
    h.post(`${V1}/language`, {
      isoCode: 'fr-FR',
      name: 'French',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
  )
  const typeKey = (await new ContentTypeRepository(db).byAlias('note'))?.key as string
  const page = async (name: string, parent: string | null = null) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [{ alias: 'title', culture: 'en-US', segment: null, value: `${name} draft` }],
      variants: [{ culture: 'en-US', segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const above = await page('Above')
  const shared = await page('Ferries', above)
  const below = await page('Below', shared)
  const pages = { above, shared, below }
  const translator = await signInAsGroup(h, 'translator', 'tom@example.com')
  open.push(translator)

  const send = async (share: unknown[] = ['translator'], keys = [shared]) => {
    const sent = await ok<Sent>(h.post(JOBS, { pages: keys, to: ['fr-FR'], share }))
    return sent.jobs[0]?.id as string
  }
  const giveBack = async (id: string) => {
    const file = await (await h.call(`${JOBS}/${id}/file`)).text()
    const translated = file.replace(
      /<source[^>]*>([\s\S]*?)<\/source>/g,
      '$&<target>Traduit</target>',
    )
    return ok<JobDetail>(h.post(`${JOBS}/${id}/file`, { file: translated }))
  }
  const link = (document: string, more: object = {}, who: Harness = translator) =>
    who.post(`${API}/preview-link`, { document, culture: 'en-US', ...more })
  /** A link used in a browser of its own: what its page shows each time it is asked for. */
  const used = async (answer: Response) => {
    expect(answer.status, await answer.clone().text()).toBe(200)
    const visit = (url: string, cookie?: string) =>
      h.server.fetch(
        new Request(new URL(url, ORIGIN), {
          headers: cookie ? { cookie } : {},
          redirect: 'manual',
        }),
      )
    const first = await visit(((await answer.json()) as { url: string }).url)
    const cookie = first.headers.get('set-cookie')?.split(';')[0] as string
    const location = first.headers.get('location') as string
    return {
      shows: async (at = location) => (await visit(at, cookie)).text(),
    }
  }
  return { h, db, pages, translator, send, giveBack, link, used, ok }
}

describe(`previewing without Pages (${dialectUnderTest})`, () => {
  test('a page is as one that is not there', async () => {
    const { h, pages, translator, link } = await site()
    const nowhere = crypto.randomUUID()
    const said = async (key: string) => {
      const answers = [
        await link(key),
        await translator.call(`${API}/seo/preview?document=${key}`),
        await translator.call(`${API}/page-sharing/${key}`),
        await translator.call(`${ORIGIN}/${key}`, {
          headers: { cookie: `${translator.cookie()}; UMB_PREVIEW=preview` },
        }),
      ]
      return Promise.all(
        answers.map(async (a) => [a.status, (await a.text()).replaceAll(key, 'it')]),
      )
    }
    expect(await said(pages.shared)).toEqual(await said(nowhere))
    // Whoever has Pages is answered as before.
    expect((await link(pages.shared, {}, h)).status).toBe(200)
  })

  test('a page in an open job shared with them can be previewed as it was sent, and no other', async () => {
    const { pages, link, used, send, translator, ok } = await site()
    const id = await send()
    const preview = await used(await link(pages.shared))
    expect(await preview.shows()).toContain('Ferries draft')
    for (const other of [pages.above, pages.below]) {
      expect((await link(other)).status).toBe(403)
      expect(await preview.shows(`/${other}`)).not.toContain('draft')
    }
    // The job says which can be previewed.
    const job = await ok<{ items: Array<{ key: string; mayPreview: boolean }> }>(
      translator.call(`${JOBS}/${id}`),
    )
    expect(job.items).toMatchObject([{ key: pages.shared, mayPreview: true }])
    // The preview is all it gives.
    expect((await translator.call(`${V1}/document/${pages.shared}`)).status).toBe(403)
    expect((await translator.call(`${API}/page-sharing/${pages.shared}`)).status).toBe(404)
  })

  test('shared with the person, not with a group', async () => {
    const { db, pages, link, send } = await site()
    const tom = (await new UserRepository(db).byEmail('tom@example.com'))?.key as string
    await send([{ user: tom }])
    expect((await link(pages.shared)).status).toBe(200)
  })

  test('a job shared with others gives them nothing', async () => {
    const { pages, link, send } = await site()
    await send(['editor'])
    expect((await link(pages.shared)).status).toBe(403)
  })

  test('their start folder and Read are asked as before', async () => {
    const { db, pages, link, send } = await site()
    await send()
    expect((await link(pages.shared)).status).toBe(200)
    const groups = new UserGroupRepository(db)
    const group = await groups.byAlias('translator')
    if (!group) throw new Error('no translators')
    await groups.save({
      ...group,
      startNodes: { ...group.startNodes, document: { root: false, key: pages.below } },
    } as never)
    expect((await link(pages.shared)).status).toBe(403)
    await groups.save({ ...group, permissions: [] })
    expect((await link(pages.shared)).status).toBe(403)
  })

  test('a link stops once the job is cancelled', async () => {
    aboutMain('1123')
    const { h, pages, link, used, send, ok } = await site()
    const id = await send()
    const preview = await used(await link(pages.shared))
    expect(await preview.shows()).toContain('Ferries draft')
    await ok(h.post(`${JOBS}/${id}/cancel`, {}))
    expect(await preview.shows()).not.toContain('Ferries draft')
    expect((await link(pages.shared)).status).toBe(403)
  })

  test('a link stops once the job is no longer shared with them', async () => {
    aboutMain('1123')
    const { db, pages, link, used, send } = await site()
    const id = await send()
    const preview = await used(await link(pages.shared))
    expect(await preview.shows()).toContain('Ferries draft')
    await db.q
      .updateTable('translation_job')
      .set({ shared_with: '[]' })
      .where('id', '=', id)
      .execute()
    expect(await preview.shows()).not.toContain('Ferries draft')
  })

  test('back from translation, it is previewed in its workspace, until that is published', async () => {
    const { h, db, pages, link, used, send, giveBack, ok } = await site()
    const id = await send()
    await giveBack(id)
    const job = await new TranslationRepository(db).byId(id)
    const workspace = await new WorkspaceRepository(db).byId(job?.workspaceId as number)
    const there = { workspace: workspace?.key, culture: 'fr-FR' }
    const preview = await used(await link(pages.shared, there))
    expect(await preview.shows()).toContain('Traduit')
    expect((await link(pages.below, there)).status).toBe(403)

    // Another workspace of theirs shows them nothing of it.
    const made = await ok<{ key: string }>(h.post(`${API}/workspaces`, { name: 'Other' }))
    const group = await new UserGroupRepository(db).byAlias('translator')
    await ok(h.post(`${API}/workspaces/${made.key}/groups`, { groupKey: group?.key }))
    expect((await link(pages.shared, { workspace: made.key })).status).toBe(403)

    await db.q.updateTable('translation_job').set({ state: 'done' }).where('id', '=', id).execute()
    expect(await preview.shows()).not.toContain('Traduit')
    expect((await link(pages.shared, there)).status).toBe(403)
  })
})
