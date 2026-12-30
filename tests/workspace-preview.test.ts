/**
 * Story 721: a preview asked for in a workspace shows the workspace's draft of each page
 * reached from it, with its views and stylesheets; a page it has not changed shows Main's
 * draft. Asking in Main shows Main's, as before. Whoever may not see the workspace gets no
 * preview of it, and once it is merged or discarded its preview is of a page that is gone.
 * A preview link made in a workspace shows its draft too.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, ContentTypeRepository } from '@crombolo/data'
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

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`

const VIEW = `import Heading from '../parts/heading.tsx'
export default function Page({ model }) {
  return <main><Heading /><h2>{model.text('title')}</h2></main>
}
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const LINKS = `${BACKOFFICE}/crombolo/api/preview-link`
const enc = encodeURIComponent

/** Home and About, each published, then given a draft title in Main. */
async function site(options: { host?: string | null } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-preview-'))
  dirs.push(root)
  for (const dir of ['components/parts', 'css', 'scripts'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/parts/heading.tsx': 'export default () => <h1>Welcome</h1>\n',
    'css/site.css': 'body { color: black; }\n',
    'package.json': '{ "name": "site" }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost:
        options.host === null ? undefined : (options.host ?? '{workspace}.preview.test'),
      links: { maxDays: 30 },
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const body = (name: string, title: string) => ({
    values: [{ alias: 'title', culture: null, segment: null, value: title }],
    variants: [{ culture: null, segment: null, name }],
  })
  /** Saves a page's title, in Main or a workspace, and publishes it there if asked. */
  const title = async (key: string, name: string, value: string, workspace?: string) => {
    const saved = await send(h, 'PUT', `${V1}/document/${key}`, body(name, value), workspace)
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const publish = async (key: string) => {
    const published = await send(h, 'PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
  }
  const page = async (name: string, parent: string | null, workspace?: string) => {
    const created = await send(
      h,
      'POST',
      `${V1}/document`,
      {
        ...body(name, `${name} published`),
        documentType: { id: typeKey },
        parent: parent ? { id: parent } : null,
      },
      workspace,
    )
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const home = await page('Home', null)
  await publish(home)
  const about = await page('About', home)
  await publish(about)
  await title(home, 'Home', 'Home draft')
  await title(about, 'About', 'About draft')
  const opened = async (name: string, by: Harness = h) => {
    const response = await send(by, 'POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return ((await response.json()) as { key: string }).key
  }
  /** A workspace that saved Home as "Sale published", then as "Sale draft": it goes live as that. */
  const sale = async (by: Harness = h) => {
    const key = await opened('Spring sale', by)
    if (by !== h) await share(key, h, by)
    await title(home, 'Home', 'Sale published', key)
    await title(home, 'Home', 'Sale draft', key)
    const view = await send(
      h,
      'PUT',
      `${V1}/partial-view/${enc('/parts/heading.tsx')}`,
      { content: 'export default () => <h1>Sale heading</h1>\n' },
      key,
    )
    expect(view.status, await view.clone().text()).toBeLessThan(300)
    return key
  }
  /** Shares a workspace with `who`, as `by`; answers their key. */
  const share = async (workspace: string, who: Harness, by: Harness = h) => {
    const userKey = (await who.json<{ id: string }>(`${V1}/user/current`)).id
    const shared = await send(by, 'POST', `${WORKSPACES}/${workspace}/members`, { userKey })
    expect(shared.status, await shared.clone().text()).toBeLessThan(300)
    return userKey
  }
  /** Enters preview for a page as `who`, in a workspace or Main, as the back office asks. */
  const enter = (who: Harness, key: string, workspace?: string) =>
    send(
      who,
      'GET',
      `${V1}/document/${key}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      workspace,
    )
  /** A browser with no sign-in: only the cookie it is given. */
  const visit = (url: string, cookie?: string) =>
    h.server.fetch(
      new Request(url.startsWith('/') ? `${ORIGIN}${url}` : url, {
        headers: cookie ? { cookie } : {},
        redirect: 'manual',
      }),
    )
  return { h, db, send, title, publish, page, home, about, opened, sale, share, enter, visit }
}

const text = async (response: Response | Promise<Response>) => (await response).text()

describe(`a preview from a workspace (${dialectUnderTest})`, () => {
  test("shows the workspace's draft of each page, with its views; Main's preview is unchanged", async () => {
    const { h, home, about, sale, enter } = await site()
    const key = await sale()

    const entered = await enter(h, home, key)
    expect(entered.status).toBe(200)
    expect(entered.headers.getSetCookie().join('\n')).toContain('crombolo_preview_workspace=')
    expect(await entered.json()).toMatchObject({ url: `preview?id=${home}&culture=&segment=` })

    const framed = await h.call(`/${home}`)
    expect(framed.headers.get('cache-control')).toBe('private, no-store')
    const html = await framed.text()
    expect(html).toContain('Sale draft')
    expect(html).toContain('Sale heading')
    // A routed address renders the draft of the page it resolves to.
    expect(await text(h.call('/'))).toContain('Sale draft')
    // A page the workspace has not changed shows Main's draft, with the workspace's views.
    const other = await text(h.call(`/${about}`))
    expect(other).toContain('About draft')
    expect(other).toContain('Sale heading')

    // Asking in Main clears the workspace: Main's draft and views, as before.
    const main = await enter(h, home)
    expect(main.headers.getSetCookie().join('\n')).toMatch(
      /crombolo_preview_workspace=;[^\n]*Max-Age=0/,
    )
    const shown = await text(h.call(`/${home}`))
    expect(shown).toContain('Home draft')
    expect(shown).toContain('Welcome')
    expect(shown).not.toContain('Sale')

    // Leaving preview clears both.
    const left = await h.del(`${V1}/preview`)
    expect(left.headers.getSetCookie().join('\n')).toContain('crombolo_preview_workspace=;')
  })

  test('shows its stylesheets, and a page made in it, by its key', async () => {
    const { h, send, home, page, sale, enter } = await site()
    const key = await sale()
    await send(
      h,
      'PUT',
      `${V1}/stylesheet/${enc('/site.css')}`,
      { content: 'body { color: red; }\n' },
      key,
    )
    const offers = await page('Offers', home, key)
    expect((await enter(h, offers, key)).status).toBe(200)
    expect(await text(h.call(`/${offers}`))).toContain('Offers published')
    expect(await text(h.call('/css/site.css'))).toContain('red')

    // In Main, the page is not there and the stylesheet is Main's.
    expect((await enter(h, offers)).status).toBe(404)
    expect((await enter(h, home)).status).toBe(200)
    expect((await h.call(`/${offers}`)).status).toBe(404)
    expect(await text(h.call('/css/site.css'))).toContain('black')
  })

  test('its site shows what would go live, the preview cookie or not', async () => {
    const { h, send, home, sale, enter } = await site({ host: null })
    const key = await sale()
    expect((await enter(h, home)).status).toBe(200)
    const opening = (await (
      await send(h, 'POST', `${WORKSPACES}/${key}/open`, { path: '/' })
    ).json()) as { url: string }
    expect((await h.call(new URL(opening.url).pathname + new URL(opening.url).search)).status).toBe(
      303,
    )
    const shown = await text(h.call('/'))
    expect(shown).toContain('Sale draft')
    expect(shown).not.toContain('Sale published')

    // Asked in the workspace, the preview is its draft, at the site's own address too.
    expect((await enter(h, home, key)).status).toBe(200)
    expect(await text(h.call(`/${home}`))).toContain('Sale draft')
  })

  test('is only for those who may see the workspace, and goes when it is merged', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer')
    const key = await s.sale()

    // Not a member: no preview of it, and none of its draft.
    expect((await s.enter(writer, s.home, key)).status).toBe(404)
    expect(await text(writer.call(`/${s.home}`))).not.toContain('Sale')

    const userKey = await s.share(key, writer)
    expect((await s.enter(writer, s.home, key)).status).toBe(200)
    expect(await text(writer.call(`/${s.home}`))).toContain('Sale draft')

    // Taken out of it: the preview is of a page that is gone, not Main's draft.
    expect((await s.send(s.h, 'DELETE', `${WORKSPACES}/${key}/members/${userKey}`)).status).toBe(
      204,
    )
    const refused = await writer.call(`/${s.home}`)
    expect(refused.status).toBe(404)
    const said = await refused.text()
    expect(said).not.toContain('Sale')
    expect(said).not.toContain('Home draft')

    // Merged: the same for its members.
    expect((await s.enter(s.h, s.home, key)).status).toBe(200)
    expect(await text(s.h.call(`/${s.home}`))).toContain('Sale draft')
    const merged = await s.send(s.h, 'POST', `${WORKSPACES}/${key}/publish`, {
      accept: [`publishes-shared-draft:${s.home}`],
    })
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect((await s.h.call(`/${s.home}`)).status).toBe(404)
    // Asking again in Main shows Main's draft, the merge in it.
    expect((await s.enter(s.h, s.home)).status).toBe(200)
    expect(await text(s.h.call(`/${s.home}`))).toContain('Sale draft')
  })

  test('a discarded one previews as gone', async () => {
    const { h, send, home, sale, enter } = await site()
    const key = await sale()
    expect((await enter(h, home, key)).status).toBe(200)
    expect((await send(h, 'DELETE', `${WORKSPACES}/${key}`)).status).toBe(204)
    const gone = await h.call(`/${home}`)
    expect(gone.status).toBe(404)
    expect(await gone.text()).not.toContain('draft')
  })
})

describe(`whether a tab may go on in its workspace, and the browser's preview (story 841, ${dialectUnderTest})`, () => {
  test('published, deleted and taken away, told apart only for those in it', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer')
    const key = await s.sale()
    const standing = async (who: Harness, asked: string) =>
      (await who.json(`${WORKSPACES}/standing?${asked}`)) as object
    const nobodys = '00000000-0000-4000-8000-000000000000'

    expect(await standing(s.h, `of=${key}`)).toEqual({ state: 'open' })
    expect(await standing(s.h, 'preview=true')).toEqual({ state: 'open' })
    // Someone else's is said as one that is not there is, open or published.
    expect(await standing(writer, `of=${key}`)).toEqual(await standing(writer, `of=${nobodys}`))
    expect(await standing(writer, 'of=nonsense')).toEqual({ state: 'gone' })

    const userKey = await s.share(key, writer)
    expect(await standing(writer, `of=${key}`)).toEqual({ state: 'open' })
    expect((await s.enter(writer, s.home, key)).status).toBe(200)
    expect(await standing(writer, 'preview=true')).toEqual({ state: 'open' })
    await s.send(s.h, 'DELETE', `${WORKSPACES}/${key}/members/${userKey}`)
    expect(await standing(writer, `of=${key}`)).toEqual({ state: 'gone' })
    expect(await standing(writer, 'preview=true')).toEqual({ state: 'gone', key })

    expect((await s.enter(s.h, s.home, key)).status).toBe(200)
    const published = await s.send(s.h, 'POST', `${WORKSPACES}/${key}/publish`, {
      accept: [`publishes-shared-draft:${s.home}`],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    expect(await standing(s.h, `of=${key}`)).toEqual({ state: 'published' })
    expect(await standing(s.h, 'preview=true')).toEqual({
      state: 'published',
      key,
      name: 'Spring sale',
    })
    expect(await standing(writer, `of=${key}`)).toEqual({ state: 'gone' })
    // Asked for in Main again, as the preview does, it is Main's and nothing has gone.
    expect((await s.enter(s.h, s.home)).status).toBe(200)
    expect(await standing(s.h, 'preview=true')).toEqual({ state: 'open' })

    const other = await s.opened('Autumn')
    expect((await s.send(s.h, 'DELETE', `${WORKSPACES}/${other}`)).status).toBe(204)
    expect(await standing(s.h, `of=${other}`)).toEqual({ state: 'gone' })
  })
})

describe(`a preview link made in a workspace (${dialectUnderTest})`, () => {
  test("shows the workspace's draft at the site's own address, and its site elsewhere", async () => {
    aboutMain('1123')
    const { h, db, home, sale, visit } = await site()
    const key = await sale()
    const asked = await h.post(LINKS, { document: home, workspace: key })
    expect(asked.status).toBe(200)
    const { url } = (await asked.json()) as { url: string }
    expect(new URL(url).origin).toBe(ORIGIN)

    const first = await visit(url)
    expect(first.status).toBe(303)
    const cookie = first.headers.get('set-cookie')?.split(';')[0] as string
    expect(cookie).toStartWith('crombolo_preview_link=')
    const page = await visit(first.headers.get('location') as string, cookie)
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toBe('private, no-store')
    const html = await page.text()
    expect(html).toContain('Sale draft')
    expect(html).toContain('Sale heading')
    // Every other page as the workspace has it published.
    const elsewhere = await text(visit('/about/', cookie))
    expect(elsewhere).toContain('About published')
    expect(elsewhere).toContain('Sale heading')

    const { items } = await new AuditLog(db).page({ action: 'PreviewLink' }, { limit: 5 })
    expect(items.map((e) => e.detail)).toEqual(['A preview link, in the workspace "Spring sale"'])

    // Merged, the link previews a page that is gone.
    const merged = await h.post(`${WORKSPACES}/${key}/publish`, {
      accept: [`publishes-shared-draft:${home}`],
    })
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect((await visit(`/${home}`, cookie)).status).toBe(404)
  })

  test('is made by its members and an administrator, and nobody else', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer')
    const editor = await signInAsGroup(s.h, 'editor')
    const key = await s.opened('Their sale', writer)
    // Not shared with the administrator: they still may, by naming it.
    expect((await s.h.post(LINKS, { document: s.home, workspace: key })).status).toBe(200)
    expect((await writer.post(LINKS, { document: s.home, workspace: key })).status).toBe(200)
    expect((await editor.post(LINKS, { document: s.home, workspace: key })).status).toBe(404)
    expect((await s.h.post(LINKS, { document: s.home, workspace: 'nope' })).status).toBe(404)
  })
})
