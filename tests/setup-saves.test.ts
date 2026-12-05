/**
 * Story 502: a save from the back office changes a set-up file written in
 * TypeScript where it differs, and keeps its comments.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DocumentRepository, UserGroupRepository } from '@crombolo/data'
import { webhookKeyFor } from '@crombolo/server'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'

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

const FILES: Record<string, string> = {
  'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'

// Bumped with every change to the types.
export const settings = siteSettings({ version: '1.0.0' })
`,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

// The site's first language.
export const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true })
`,
  'components/pages/page.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const page = pageType({ name: 'Page', allowAtRoot: true })
`,
  'components/pages/page.tsx':
    'export default function Page({ model }) { return <main>{model.name}</main> }\n',
  'schema/user-groups/subEditors.ts': `import { userGroup } from '@crombolo/crombolo/schema'

// Check copy before it goes to the editors.
export const subEditors = userGroup({
  name: 'Sub-editors',
  sections: ['content', 'pages'],
  permissions: ['Umb.Document.Read', 'Umb.Document.Update'],
  languages: 'all',
})
`,
  'schema/webhooks/search.ts': `import { webhook } from '@crombolo/crombolo/schema'
import { page } from '../../components/pages/page.type.ts'

// The search index is told of each page published.
export const search = webhook({
  name: 'Search',
  url: 'https://search.example/hook',
  events: ['Crombolo.ContentPublish'],
  contentTypes: [page],
})
`,
  'domains.ts': `import { siteDomains } from '@crombolo/crombolo/schema'
import { enUS } from './schema/languages.ts'

export const domains = siteDomains([
  // The site's own name.
  { node: '/', host: 'one.example', culture: enUS },
])
`,
}

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'setup-saves-'))
  dirs.push(root)
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
    },
  })
  open.push(h)
  const file = (path: string) => readFileSync(join(root, path), 'utf8')
  return { h, root, file }
}

describe('a save from the back office keeps the file’s comments', () => {
  test('a language added', async () => {
    const { h, root, file } = await site()
    const created = await h.post(`${V1}/language`, {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: 'en-US',
    })
    expect(created.status).toBe(201)
    expect(file('schema/languages.ts')).toBe(
      `${FILES['schema/languages.ts']}\nexport const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })\n`,
    )
    expect(existsSync(join(root, 'schema', 'languages.toml'))).toBe(false)
  })

  test("the site's URL option", async () => {
    const { h, root, file } = await site()
    expect(
      (await h.put(`${BACKOFFICE}/crombolo/api/url-options`, { hideTopLevel: false })).status,
    ).toBe(200)
    expect(file('schema/schema.ts')).toBe(
      (FILES['schema/schema.ts'] as string).replace(
        "siteSettings({ version: '1.0.0' })",
        "siteSettings({ version: '1.0.0', urls: { hideTopLevel: false } })",
      ),
    )
    expect(existsSync(join(root, 'schema', 'schema.toml'))).toBe(false)
  })

  test('a user group', async () => {
    const { h, file } = await site()
    const group = await new UserGroupRepository(h.server.db).byAlias('subEditors')
    const read = await h.json<Record<string, unknown>>(`${V1}/user-group/${group?.key}`)
    expect(
      (await h.put(`${V1}/user-group/${group?.key}`, { ...read, name: 'Copy desk' })).status,
    ).toBe(200)
    expect(file('schema/user-groups/subEditors.ts')).toBe(
      (FILES['schema/user-groups/subEditors.ts'] as string).replace("'Sub-editors'", "'Copy desk'"),
    )
  })

  test('a webhook', async () => {
    const { h, file } = await site()
    const id = webhookKeyFor('search')
    const read = await h.json<Record<string, unknown>>(`${V1}/webhook/${id}`)
    const saved = await h.put(`${V1}/webhook/${id}`, {
      ...read,
      url: 'https://search.example/v2',
      events: ['Crombolo.ContentPublish'],
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(file('schema/webhooks/search.ts')).toBe(
      (FILES['schema/webhooks/search.ts'] as string).replace('/hook', '/v2'),
    )
  })

  test("a page's hostnames", async () => {
    const { h, file } = await site()
    const { ContentTypeRepository } = await import('@crombolo/data')
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('page'))?.key as string
    const docs = new DocumentRepository(h.server.db, { nodeState: h.server.schema.nodeState })
    const home = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: typeKey,
      parentKey: null,
      variants: [{ culture: null, segment: null, name: 'Home' }],
      values: [],
    })
    const response = await h.put(`${V1}/document/${home.key}/domains`, {
      defaultIsoCode: null,
      domains: [
        { domainName: 'one.example', isoCode: 'en-US' },
        { domainName: 'two.example', isoCode: 'en-US' },
      ],
    })
    expect(response.status).toBe(200)
    expect(file('domains.ts')).toBe(
      (FILES['domains.ts'] as string).replace(
        "  { node: '/', host: 'one.example', culture: enUS },\n",
        "  { node: '/', host: 'one.example', culture: enUS },\n  { node: '/', host: 'two.example', culture: enUS },\n",
      ),
    )
  })
})
