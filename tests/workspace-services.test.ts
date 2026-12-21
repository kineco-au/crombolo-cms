/**
 * Story 717: a workspace that changed its views renders in a process of its own, and its
 * pages there reach the site's services as Main's do: queries, members, media, jobs,
 * content, the shop and the visitor's cart, as the same visitor.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import {
  FORM_RENDERED_FIELD,
  FORM_TOKEN_FIELD,
  Outcome,
  ok,
  PRODUCT_CATALOGUE_TYPE_KEY,
} from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository, defineSiteTables } from '@crombolo/data'
import type { QueryCaller } from '@crombolo/render'
import type { CromboloConfig } from '@crombolo/server'
import { type FixturePackage, siteDeclaring } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { FORMS_PACKAGE, formsBundle } from './support/form-types-bundle.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const IMAGE_TYPE = 'cc07b313-0843-4aa8-bbda-871c8da728c8'
const MUG = 'sample:variant:MUG-S'

const siteTables = defineSiteTables([
  {
    name: 'species',
    release: '1.0.0',
    up: (s) => s.createTable('species', { id: s.integer().primaryKey(), name: s.text() }),
  },
])

const species = {
  // biome-ignore lint/suspicious/noExplicitAny: the test's own table
  async count(db: any, _caller: QueryCaller, more: number) {
    const rows = await db.selectFrom('species').selectAll().execute()
    return ok(rows.length + more)
  },
  async asker(_db: unknown, caller: QueryCaller) {
    return ok((await caller.member())?.name ?? 'a visitor')
  },
  async hidden() {
    return Outcome.notFound('no such species')
  },
  async broken() {
    throw new Error('the table is gone')
  },
  async odd() {
    return ok({ describe: () => 'a function' })
  },
}

/** A page whose layout-like part runs `code`, and prints what it answers. */
const part = (code: string) => `import { cart, site } from '@crombolo/crombolo/server'
void cart
export default async () => {
  const value = await (async () => { ${code} })()
  return <output>{JSON.stringify(value)}</output>
}
`

async function services(
  code: string,
  extra: {
    files?: Record<string, string>
    config?: Partial<CromboloConfig>
    values?: { alias: string; value: unknown }[]
    packages?: Record<string, FixturePackage>
  } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = extra.packages
    ? siteDeclaring('workspace-services', extra.packages)
    : mkdtempSync(join(process.cwd(), 'output', 'workspace-services-'))
  dirs.push(root)
  for (const dir of ['scripts', 'css']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts':
      "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const contentPage = pageType({ name: 'Page', allowAtRoot: true })\n",
    'components/content-types/contentPage.tsx':
      "import Heading from '../parts/heading.tsx'\nimport Asks from '../parts/asks.tsx'\nexport default () => <main><Heading /><Asks /></main>\n",
    'components/parts/heading.tsx': 'export default () => <h1>Welcome</h1>\n',
    'components/parts/asks.tsx': part(code),
    ...(extra.packages ? {} : { 'package.json': '{ "name": "site" }\n' }),
    ...extra.files,
  })
  const carts = new Map()
  const connector = sampleCommerce({ carts })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      sqliteFile: join(root, 'site.sqlite'),
      database: { tables: siteTables },
      queries: { species },
      commerce: connector,
      ...extra.config,
    },
  })
  open.push(h)
  const db = h.server.db
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const publish = async (
    name: string,
    parent: string | null = null,
    type = typeKey,
    values: { alias: string; value: unknown }[] = [],
  ) => {
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: type },
      parent: parent ? { id: parent } : null,
      values: values.map((value) => ({ culture: null, segment: null, ...value })),
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    await send('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
    return key
  }
  const home = await publish('Home', null, typeKey, extra.values)

  const made = (await (await send('POST', WORKSPACES, { name: 'Spring sale' })).json()) as {
    key: string
  }
  const saved = await send(
    'PUT',
    `${V1}/partial-view/${encodeURIComponent('/parts/heading.tsx')}`,
    { content: 'export default () => <h1>Sale {String(process.pid)}</h1>\n' },
    made.key,
  )
  expect(saved.status).toBe(200)

  const host = `http://${made.key.replaceAll('-', '')}.preview.test`
  let entry = ''
  /** The page on the workspace's own address, as someone who opened it. */
  const visit = async (cookie = '', path = '/') => {
    if (!entry) {
      const opening = (await (
        await send('POST', `${WORKSPACES}/${made.key}/open`, { path: '/' })
      ).json()) as { url: string }
      const first = await h.server.fetch(new Request(opening.url, { redirect: 'manual' }))
      entry = first.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    }
    return h.server.fetch(
      new Request(`${host}${path}`, {
        headers: { cookie: [entry, cookie].filter(Boolean).join('; ') },
      }),
    )
  }
  const main = (cookie = '', path = '/') =>
    h.server.fetch(new Request(`http://localhost${path}`, { headers: cookie ? { cookie } : {} }))
  const checked = async () =>
    (await (await send('GET', `${WORKSPACES}/${made.key}/render?path=/`)).json()) as {
      status: string
      html?: string
      error?: string
    }
  return { h, db, carts, connector, home, workspace: made.key, visit, main, checked, publish }
}

const printed = (html: string) => {
  const found = /<output>(.*?)<\/output>/s.exec(html)?.[1]
  return found === undefined
    ? html
    : JSON.parse(found.replaceAll('&quot;', '"').replaceAll('&#34;', '"').replaceAll('&amp;', '&'))
}

describe(`the site's services in a workspace's own process (${dialectUnderTest})`, () => {
  test('queries, members, jobs, content and the shop answer as they do in Main', async () => {
    const s = await services(`
      const all = site()
      const listing = await all.commerce.search('mug')
      return {
        count: (await all.queries.species.count(2)).unwrap(),
        asker: (await all.queries.species.asker()).unwrap(),
        hidden: (await all.queries.species.hidden()).match({ ok: () => 'ok', outcome: (o) => [o.status, o.message] }),
        me: (await all.members.me()).match({ ok: () => 'ok', outcome: (o) => o.status }),
        job: (await all.jobs.status('00000000-0000-4000-8000-000000000001')) ?? null,
        write: (await all.content.delete('00000000-0000-4000-8000-000000000001')).match({ ok: () => 'ok', outcome: (o) => [o.status, o.message] }),
        products: listing.products.map((p) => p.title),
        more: listing.href({ sort: 'price' }),
        customer: await all.commerce.customer(),
        cart: await cart().count(),
      }`)
    const main = printed(await (await s.main()).text())
    expect(main).toMatchObject({ count: 2, asker: 'a visitor', hidden: [404, 'no such species'] })
    expect(main.products.length).toBeGreaterThan(0)
    expect(main.write[0]).toBe(403)

    const response = await s.visit()
    const html = await response.text()
    expect(html).toContain('<h1>Sale ')
    expect(html).not.toContain(`Sale ${process.pid}<`)
    expect(printed(html)).toEqual(main)
    expect(s.h.server.workspaceProcesses?.pidOf(s.workspace)).toBeGreaterThan(0)

    // The workspace's own check of the page renders it with them too.
    const checked = await s.checked()
    expect(checked.status).toBe('ok')
    expect(printed(checked.html ?? '')).toEqual(main)
  })

  test("the visitor's cart is theirs, and media is read by key", async () => {
    const s = await services(`
      const picture = await site().media.get('00000000-0000-4000-8000-000000000717')
      return {
        cart: await cart().count(),
        picture: picture.match({ ok: (m) => [m.name, m.url], outcome: (o) => o.status }),
      }`)
    const media = new DocumentRepository(s.db, {
      kind: 'media',
      nodeState: s.h.server.schema.nodeState,
    })
    await media.create({
      key: '00000000-0000-4000-8000-000000000717',
      contentTypeKey: IMAGE_TYPE,
      parentKey: null,
      variants: [{ culture: null, segment: null, name: 'Harbour' }],
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '/media/abc/harbour.jpg' },
        },
      ],
    })
    const made = await s.connector.createCart([{ variantId: MUG, quantity: 3 } as never], {
      context: { culture: '' },
      signal: new AbortController().signal,
    })
    const cookie = `__Host-crombolo-cart=${encodeURIComponent(made.id)}`
    const main = printed(await (await s.main(cookie)).text())
    expect(main).toEqual({ cart: 3, picture: ['Harbour', '/media/abc/harbour.jpg'] })
    const response = await s.visit(cookie)
    expect(printed(await response.text())).toEqual(main)
    expect(response.headers.get('cache-control')).toContain('private')
    expect(printed(await (await s.visit()).text())).toMatchObject({ cart: 0 })
  })

  test("a refusal unwrapped is the page's answer, and the process goes on", async () => {
    const s = await services('return (await site().queries.species.hidden()).unwrap()')
    expect((await s.main()).status).toBe(404)
    expect((await s.visit()).status).toBe(404)
    const pid = s.h.server.workspaceProcesses?.pidOf(s.workspace)
    expect((await s.visit()).status).toBe(404)
    expect(s.h.server.workspaceProcesses?.pidOf(s.workspace)).toBe(pid as number)
  })

  test("a query that fails is the page's error, in its own words", async () => {
    const s = await services('return (await site().queries.species.broken()).unwrap()')
    expect(await s.checked()).toMatchObject({
      status: 'error',
      error: 'site().queries.species.broken failed: the table is gone',
    })
    expect(s.h.server.workspaceProcesses?.pidOf(s.workspace)).toBeGreaterThan(0)
  })

  test('what cannot cross between the two is said, not waited for', async () => {
    const answered = await services('return (await site().queries.species.odd()).unwrap()')
    expect((await answered.checked()).error).toContain(
      'site().queries.species.odd answered something other than plain values',
    )
    const given = await services('return (await site().queries.species.count(() => 1)).unwrap()')
    expect((await given.checked()).error).toContain(
      'site().queries.species.count was given something other than plain values',
    )
  })
})

/** What of a page is the same wherever it is rendered: not the changed heading, nor a form's token. */
const same = (html: string) =>
  html
    .replace(/<h1>.*?<\/h1>/g, '')
    .replace(/<input[^>]*>/g, (input) =>
      input.includes(`"${FORM_TOKEN_FIELD}"`) || input.includes(`"${FORM_RENDERED_FIELD}"`)
        ? input.replace(/value="[^"]+"/, 'value')
        : input,
    )

const FORM = '00000000-0000-4000-8000-000000000719'

/** Story 719: what else a page there was without. */
describe(`a page in a workspace's own process (${dialectUnderTest})`, () => {
  test("shows a picked form, with a field a bundle's type draws, and takes what it sends", async () => {
    const s = await services('return null', {
      values: [{ alias: 'form', value: FORM }],
      packages: FORMS_PACKAGE,
      config: { bundles: [formsBundle()] },
      files: {
        'components/content-types/contentPage.type.ts': `import { formPicker, pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { form: { type: formPicker, name: 'Form' } },
})
`,
        'components/content-types/contentPage.tsx': `import { Form } from '@crombolo/crombolo'
import Heading from '../parts/heading.tsx'
export default ({ model, submission }) => (
  <main><Heading /><Form form={model.value('form')} submission={submission} /></main>
)
`,
        'components/forms/signUp.form.ts': `import { form } from '@crombolo/crombolo/schema'

export const signUp = form({
  key: '${FORM}',
  name: 'Sign up',
  messageOnSubmit: 'Thanks.',
  pages: [{ groups: [{ fields: [
    { alias: 'email', type: 'email', caption: 'Email', mandatory: true },
    { alias: 'postcode', type: 'postcode', caption: 'Postcode', settings: { country: 'AU' } },
  ] }] }],
})
`,
      },
    })
    const main = await (await s.main()).text()
    expect(main).toContain('data-country="AU"')
    const html = await (await s.visit()).text()
    expect(html).toContain('<h1>Sale ')
    expect(html).not.toContain('<!--field:')
    expect(same(html)).toBe(same(main))
    const value = (name: string) =>
      new RegExp(`name="${name}"[^>]*value="([^"]+)"|value="([^"]+)"[^>]*name="${name}"`)
        .exec(html)
        ?.slice(1)
        .find(Boolean) ?? ''
    const sent = await s.h.server.fetch(
      new Request(`http://localhost/crombolo/forms/${FORM}`, {
        method: 'POST',
        body: new URLSearchParams({
          email: 'ada@example.test',
          postcode: '2000',
          [FORM_TOKEN_FIELD]: value(FORM_TOKEN_FIELD),
          [FORM_RENDERED_FIELD]: value(FORM_RENDERED_FIELD),
        }),
        redirect: 'manual',
      }),
    )
    expect(sent.status, await sent.clone().text()).toBe(303)
  })

  test("a product's own address shows the product, and one no product has is not found", async () => {
    const s = await services('return null', {
      files: {
        'components/content-types/productCatalogue.tsx':
          "import Heading from '../parts/heading.tsx'\nexport default () => <main><Heading /></main>\n",
        'components/content-types/productCatalogue/product.tsx': `import Heading from '../../parts/heading.tsx'
export default ({ model, product }) => <main><Heading /><p>{product.title} in {model.name}</p></main>
`,
      },
    })
    await s.publish('Shop', s.home, PRODUCT_CATALOGUE_TYPE_KEY)
    await s.h.server.commerceHandles?.readAll()
    await s.h.server.cache.fresh()
    const main = await s.main('', '/shop/ceramic-mug')
    expect(main.status).toBe(200)
    const own = await s.visit('', '/shop/ceramic-mug')
    expect(own.status).toBe(200)
    const html = await own.text()
    expect(html).toContain('<h1>Sale ')
    expect(same(html)).toBe(same(await main.text()))
    expect((await s.visit('', '/shop/no-such-mug')).status).toBe(404)
  })

  test("an action's result is shown to who sent it", async () => {
    const s = await services('return null', {
      files: {
        'components/actions/notes.ts': `import { ok } from '@crombolo/common'
export function save(formData) {
  return ok({ hello: String(formData.get('name')) })
}
`,
        'components/parts/asks.tsx': `import { actionState } from '@crombolo/crombolo'
import * as notes from '../actions/notes.ts'
export default () => (
  <form action={notes.save}><output>{JSON.stringify(actionState(notes.save) ?? null)}</output></form>
)
`,
      },
    })
    const sent = await s.h.server.fetch(
      new Request('http://localhost/crombolo/actions/notes.save', {
        method: 'POST',
        body: new URLSearchParams({ name: 'Ada' }),
        redirect: 'manual',
      }),
    )
    expect(sent.status, await sent.clone().text()).toBe(303)
    const flash = /crombolo-action=[^;]+/.exec(sent.headers.get('set-cookie') ?? '')?.[0] ?? ''
    expect(flash).not.toBe('')
    const main = printed(await (await s.main(flash)).text())
    expect(JSON.stringify(main)).toContain('Ada')
    expect(printed(await (await s.visit(flash)).text())).toEqual(main)
    expect(printed(await (await s.visit()).text())).toBeNull()
  })

  test('a status page is told what it answers', async () => {
    const s = await services('return (await site().queries.species.hidden()).unwrap()', {
      files: {
        'components/content-types/lost.type.ts':
          "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const lost = pageType({ name: 'Lost', allowAtRoot: true })\n",
        'components/content-types/lost.tsx': `import { usePage } from '@crombolo/crombolo'
import Heading from '../parts/heading.tsx'
export default () => <main><Heading /><output>{JSON.stringify(usePage().outcome)}</output></main>
`,
      },
      config: { pages: { notFound: '/lost' } },
    })
    const lost = (await new ContentTypeRepository(s.db).byAlias('lost'))?.key as string
    await s.publish('Lost', null, lost)
    await s.h.server.cache.fresh()
    const main = await s.main()
    expect(main.status).toBe(404)
    const told = printed(await main.text())
    expect(told).toMatchObject({ status: 404, message: 'no such species' })
    const own = await s.visit()
    expect(own.status).toBe(404)
    const html = await own.text()
    expect(html).toContain('<h1>Sale ')
    expect(printed(html)).toEqual(told)
  })
})
