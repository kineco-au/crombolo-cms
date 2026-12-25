/**
 * Story 800: the developer tools' switch, and the preview it changes. Kept signed for one person
 * and honoured for them alone, signed in with Code, in the preview's own frame: a preview link, a
 * workspace's site, a tab of its own and the live site are drawn as ever, as is a preview with the
 * switch off. On, the page carries numbers, a report's id and one script; the report says the rest.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type DeveloperReport, type ReportComponent, withoutMarkers } from '@crombolo/common'
import { ContentTypeRepository } from '@crombolo/data'
import {
  DEVELOPER_SCRIPT,
  DEVELOPER_SCRIPT_PATH,
  DEVELOPER_TOOLS_COOKIE,
  developerToolsOffice,
  developerToolsValue,
  mayBeFramed,
} from '../packages/server/src/developer-page.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const SWITCH = `${BACKOFFICE}/crombolo/api/preview/developer-tools`
const FRAME = { 'sec-fetch-dest': 'iframe' }

const files = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Content page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/contentPage.tsx': `import { Card } from '../shared/card.tsx'

export default ({ model }) => (
  <html lang="en">
    <head><title>{model.name}</title></head>
    <body><h1>{model.name}</h1>{[1, 2].map((n) => <Card n={n} page={model.name} />)}</body>
  </html>
)
`,
  'components/shared/card.tsx': `export const Card = ({ n, page }) => {
  if (page === 'Broken' && n === 2) throw new Error('No price')
  return <p>Card {n}</p>
}
`,
}

const named = (components: ReportComponent[], name: string): ReportComponent | undefined => {
  for (const one of components) {
    const found = one.name === name ? one : named(one.children, name)
    if (found) return found
  }
  return undefined
}

describe('the switch’s cookie', () => {
  const sign = (data: string) => `s${Bun.hash(data)}`
  const verify = (data: string, signature: string) => sign(data) === signature
  const value = developerToolsValue('https://office.example', '7', sign)

  test('names the back office it was turned on from, to that person alone', () => {
    expect(developerToolsOffice(value, '7', verify)).toBe('https://office.example')
    expect(developerToolsOffice(value, '8', verify)).toBeUndefined()
    const moved = value.replace('office.example', 'other.example')
    expect(developerToolsOffice(moved, '7', verify)).toBeUndefined()
    for (const none of [undefined, '', 'on', '|', 'https://office.example|'])
      expect(developerToolsOffice(none, '7', verify)).toBeUndefined()
  })

  test('counts in a frame, not in a tab or for a script', () => {
    const asked = (dest?: string) =>
      mayBeFramed(new Request(ORIGIN, dest ? { headers: { 'sec-fetch-dest': dest } } : {}))
    expect(['iframe', undefined, 'document', 'empty', 'embed'].map(asked)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ])
  })
})

describe('a preview', () => {
  let h: Harness
  let root: string
  let home: string
  let broken: string
  let workspace: string

  const send = async (method: string, path: string, body?: unknown, inside?: string) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(inside ? { 'crombolo-workspace': inside } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.status, await response.clone().text()).toBeLessThan(300)
    return response
  }
  const enter = (key: string, inside?: string) =>
    send(
      'GET',
      `${V1}/document/${key}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      inside,
    )
  const turn = (on: boolean, as = h) => as.put(SWITCH, { on })
  const framed = (path: string, headers: Record<string, string> = FRAME) =>
    h.call(path, { headers })
  const kept = async () => (await h.server.db.query('SELECT id FROM developer_report')).length
  const tag = (html: string) =>
    /<script src="([^"]+)" data-report="([^"]+)" data-office="([^"]+)" defer><\/script>/.exec(html)
  const reportOf = async (html: string) => {
    const id = tag(html)?.[2] as string
    const read = await h.call(`${BACKOFFICE}/crombolo/api/preview/report/${id}`)
    expect(read.status).toBe(200)
    return (await read.json()) as DeveloperReport
  }

  beforeAll(async () => {
    root = mkdtempSync(join(process.cwd(), 'output', 'developer-preview-'))
    writeFiles(root, { ...files, 'package.json': '{ "name": "site", "type": "module" }\n' })
    h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.cache', 'components'),
        schemaWritable: true,
        workspaces: true,
        developerTools: true,
      },
    })
    h.server.jobs.stop()
    const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
    const page = async (name: string) => {
      const created = await send('POST', `${V1}/document`, {
        documentType: { id: type },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      return created.headers.get('umb-generated-resource') as string
    }
    home = await page('Home')
    broken = await page('Broken')
    await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })
    const opened = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    workspace = ((await opened.json()) as { key: string }).key
    await send(
      'PUT',
      `${V1}/partial-view/${encodeURIComponent('shared/card.tsx')}`,
      { content: 'export const Card = ({ n }) => <b>Spring card {n}</b>\n' },
      workspace,
    )
  }, 120_000)
  afterAll(async () => {
    await h?.db.close()
    rmSync(root, { recursive: true, force: true })
  })

  test('off, is what it is on a site without the tools, and keeps no report', async () => {
    await enter(home)
    expect(await (await h.call(SWITCH)).json()).toEqual({ allowed: true, on: false })
    const off = await framed(`/${home}`)
    const html = await off.text()
    h.server.config.developerTools = false
    try {
      const without = await framed(`/${home}`)
      expect(html).toBe(await without.text())
      expect([...off.headers]).toEqual([...without.headers])
    } finally {
      h.server.config.developerTools = true
    }
    expect(html.replace(/<link [^>]+>/, '')).toBe(
      '<!DOCTYPE html><html lang="en"><head><title>Home</title></head><body><h1>Home</h1><p>Card 1</p><p>Card 2</p></body></html>',
    )
    expect(await kept()).toBe(0)
  })

  test('on, carries numbers, the report’s id and the script, and is otherwise the same page', async () => {
    await enter(home)
    const off = await (await framed(`/${home}`)).text()
    const turned = await turn(true)
    expect(await turned.json()).toEqual({ allowed: true, on: true })
    expect(turned.headers.get('set-cookie')).toContain('HttpOnly')
    expect(await (await h.call(SWITCH)).json()).toEqual({ allowed: true, on: true })

    const response = await framed(`/${home}`)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const html = await response.text()
    const script = tag(html)
    expect(script?.[1]).toBe(DEVELOPER_SCRIPT_PATH)
    expect(script?.[3]).toBe(ORIGIN)
    expect(html).toContain('<!--c:')
    expect(withoutMarkers(html).replace(script?.[0] as string, '')).toBe(off)
    expect(html).not.toContain('card.tsx')

    const report = await reportOf(html)
    expect(report).toMatchObject({ status: 'drawn', page: { key: home, name: 'Home' } })
    expect(named(report.components, 'Card')?.drawings).toHaveLength(2)
    expect(report.components[0]?.drawings[0]?.of).toMatchObject({
      type: 'contentPage',
      typeName: 'Content page',
    })
    // A page's address draws its draft too, as a link followed in the frame asks for it.
    expect(tag(await (await framed('/')).text())).not.toBeNull()

    expect(await (await turn(false)).json()).toEqual({ allowed: true, on: false })
    expect(await (await framed(`/${home}`)).text()).toBe(off)
  })

  test('names the origin the back office was turned on from', async () => {
    await enter(home)
    const turned = await h.call(SWITCH, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${await h.bearer()}`,
        'content-type': 'application/json',
        origin: 'https://office.example',
      },
      body: '{"on":true}',
    })
    expect(turned.status).toBe(200)
    expect(tag(await (await framed(`/${home}`)).text())?.[3]).toBe('https://office.example')
    await turn(false)
  })

  test('is a developer render in the preview’s frame alone', async () => {
    await enter(home)
    await turn(true)
    const before = await kept()
    const cookie = h.cookie()
    for (const dest of ['document', 'empty'])
      expect(await (await framed(`/${home}`, { 'sec-fetch-dest': dest })).text()).not.toContain(
        'c:',
      )

    const visit = async (path: string, sent: string) => {
      const url = path.startsWith('http') ? path : `${ORIGIN}${path}`
      return h.server.fetch(
        new Request(url, { headers: { ...FRAME, cookie: sent }, redirect: 'manual' }),
      )
    }
    const without = (name: RegExp) =>
      cookie
        .split('; ')
        .filter((one) => !name.test(one))
        .join('; ')
    const tools = cookie.split('; ').find((one) => one.startsWith(DEVELOPER_TOOLS_COOKIE)) as string
    // The live site: nobody signed in, and someone signed in who is not previewing.
    expect(await (await visit('/', tools)).text()).not.toContain('<!--c:')
    expect(await (await visit('/', without(/^UMB_PREVIEW=/))).text()).not.toContain('<!--c:')
    // A preview link, whatever else its browser carries.
    const asked = await h.post(`${BACKOFFICE}/crombolo/api/preview-link`, { document: home })
    const first = await visit(((await asked.json()) as { url: string }).url, tools)
    const link = first.headers.get('set-cookie')?.split(';')[0] as string
    const linked = await visit(first.headers.get('location') as string, `${link}; ${tools}`)
    expect(linked.headers.get('cache-control')).toBe('private, no-store')
    expect(await linked.text()).not.toContain('<!--c:')
    expect(await kept()).toBe(before)

    // Someone else's cookie, and someone without Code who has one of their own.
    const writer = await signInAsGroup(h, 'writer')
    expect(await (await writer.call(SWITCH)).json()).toEqual({ allowed: false, on: false })
    expect((await turn(true, writer)).status).toBe(403)
    const theirs = `${writer.cookie()}; UMB_PREVIEW=preview; ${tools}`
    expect(await (await visit(`/${home}`, theirs)).text()).not.toContain('<!--c:')
    expect((await h.server.fetch(new Request(`${ORIGIN}${SWITCH}`))).status).toBe(401)
    expect(await kept()).toBe(before)
    await turn(false)
  })

  test('of a template that throws carries the script, and its report what threw', async () => {
    await enter(broken)
    await turn(true)
    const response = await framed(`/${broken}`)
    expect(response.status).toBe(500)
    const html = await response.text()
    expect(html).not.toContain('<!--c:')
    const report = await reportOf(html)
    expect(report.status).toBe('failed')
    expect(JSON.stringify(report.components)).toContain('No price')
    await turn(false)
  })

  test('loads its script as a file, on a site with the tools', async () => {
    const served = await h.server.fetch(new Request(`${ORIGIN}${DEVELOPER_SCRIPT_PATH}`))
    expect(served.headers.get('content-type')).toContain('text/javascript')
    expect(await served.text()).toBe(DEVELOPER_SCRIPT)
    h.server.config.developerTools = false
    try {
      await turn(true)
      const gone = await h.server.fetch(new Request(`${ORIGIN}${DEVELOPER_SCRIPT_PATH}`))
      expect(gone.status).toBe(404)
      expect(await (await h.call(SWITCH)).json()).toEqual({ allowed: false, on: false })
    } finally {
      h.server.config.developerTools = true
    }
  })

  // Last, as the browser stays on the workspace's site.
  test('of a workspace is its own page, and its site is never one', async () => {
    await turn(true)
    await enter(home, workspace)
    const html = await (await framed(`/${home}`)).text()
    expect(html).toContain('Spring card')
    const report = await reportOf(html)
    expect(report.workspace).toEqual({ key: workspace, name: 'Spring' })
    expect(named(report.components, 'Card')?.changed).toBe(true)

    await enter(home)
    const before = await kept()
    const opening = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}/open`, {
      path: '/',
    })
    const url = new URL(((await opening.json()) as { url: string }).url)
    await h.call(url.pathname + url.search)
    const site = await (await framed('/')).text()
    expect(site).toContain('Spring card')
    expect(site).not.toContain('<!--c:')
    expect(await kept()).toBe(before)
    await turn(false)
  }, 60_000)
})
