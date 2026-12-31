/**
 * Story 505: workspaces, changes and bundles carry definitions written in TypeScript.
 * A type's file merges as a type, written in place; any other definition by line, and
 * one the lines leave unreadable is a conflict. Changes and bundles carry no template.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import type { CromboloConfig } from '@crombolo/server'
import { ChangeBundleError, readChangeBundle, writeChangeBundle } from '@crombolo/transfer'
import { mergeTypeDefinition } from '../packages/server/src/definition-merge.ts'
import {
  definedKindOfKey,
  isDefinitionKey,
  openDefinitionTree,
  unreadable,
} from '../packages/server/src/definition-tree.ts'
import { schemaPathOf } from '../packages/server/src/schema-transfer.ts'
import {
  changeFileProblem,
  OLD_LAYOUT_PLACE,
  WORKFLOW_PLACE,
} from '../packages/server/src/workspace-schema.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'

const BYLINE = `import { composition, textstring } from '@crombolo/crombolo/schema'

export const byline = composition({
  name: 'Byline',
  properties: { author: { type: textstring, name: 'Author' } },
})
`

const BLOG_POST = `// A post, with its byline.
import { pageType, textstring } from '@crombolo/crombolo/schema'
import { byline } from './byline.type.ts'

export const blogPost = pageType({
  name: 'Blog Post',
  allowAtRoot: true,
  compositions: [byline],
  properties: {
    // What the post is called.
    title: { type: textstring, name: 'Title' },
  },
})
`

const withSummary = (text: string) =>
  text.replace(
    "    title: { type: textstring, name: 'Title' },\n",
    "    title: { type: textstring, name: 'Title' },\n    summary: { type: textstring, name: 'Summary' },\n",
  )

const SCHEMA_TS = `import { siteSettings } from '@crombolo/crombolo/schema'

// Bumped by every change.
export const settings = siteSettings({ version: '1.0.0' })
`

const STARS = `import { dataType } from '@crombolo/crombolo/schema'

export const stars = dataType({ name: 'Stars', editor: 'Umbraco.TextBox' })
`

const LAYOUT = { siteDir: '/site', schemaDir: '/site/schema', componentsDir: '/site/components' }

describe('what a change carries (story 505)', () => {
  test('TypeScript where the layout reads it', () => {
    for (const path of [
      'schema.ts',
      'languages.ts',
      'user-groups/editors.ts',
      // Story 540: the site's settings, at any depth.
      'member-types/customer.type.ts',
      'member-types/staff/editor.type.ts',
    ])
      expect(schemaPathOf(path)).toBe(path)
    // Story 527: these are code, in components/.
    for (const path of [
      'data-types/stars.type.ts',
      'media-types/photo.type.ts',
      'member-types/customer.ts',
      'forms/contact/enquiry.form.ts',
      'workflows/signOff.ts',
      'data-types/stars.ts',
      'content-types/blogPost.type.ts',
      'user-groups/editors.type.ts',
      'webhooks/types.d.ts',
      // Story 708: a webhook is the environment's own.
      'webhooks/nextRevalidate.ts',
      'migrations/001.ts',
      'domains.ts',
    ])
      expect(schemaPathOf(path)).toBeUndefined()
    expect(changeFileProblem('schema/schema.ts')).toBeUndefined()
    expect(changeFileProblem('components/data-types/stars.type.ts')).toBeUndefined()
    expect(changeFileProblem('components/content-types/blogPost.type.ts')).toBeUndefined()
    expect(changeFileProblem('components/forms/contact/enquiry.form.ts')).toBeUndefined()
    // Story 674: a change never carries a workflow.
    expect(changeFileProblem('components/workflows/signOff.ts')).toBe(WORKFLOW_PLACE)
    // Story 521: a change made before 0.94 names folders nothing reads now.
    expect(changeFileProblem('schema/data-types/stars.type.ts')).toBe(OLD_LAYOUT_PLACE)
    expect(changeFileProblem('components/pages/blogPost.type.ts')).toBe(OLD_LAYOUT_PLACE)
    expect(changeFileProblem('schema/content-types/stars.type.ts')).toBe(
      'has no place among the definitions',
    )
    expect(changeFileProblem('site/handlers/notify.ts')).toBeUndefined()
  })

  test('a definition is anything in schema/, and a type’s, form’s or workflow’s file in components/', () => {
    expect(isDefinitionKey('components/forms/contact.form.ts')).toBe(true)
    expect(isDefinitionKey('components/forms/contact.tsx')).toBe(false)
    expect(isDefinitionKey('components/workflows/desk/signOff.ts')).toBe(true)
    expect(isDefinitionKey('components/member-types/customer.type.ts')).toBe(false)
    expect(isDefinitionKey('schema/member-types/customer.type.ts')).toBe(true)
    expect(isDefinitionKey('components/content-types/blog/blogPost.type.ts')).toBe(true)
    expect(isDefinitionKey('components/content-types/blogPost.tsx')).toBe(false)
    expect(isDefinitionKey('components/shared/card.type.ts')).toBe(false)
    expect(definedKindOfKey('components/content-types/hero.type.ts')).toEqual([
      'page',
      'block',
      'composition',
      'form',
    ])
    expect(definedKindOfKey('components/media-types/photo.type.ts')).toBe('media')
    expect(definedKindOfKey('components/data-types/stars.type.ts')).toBe('data')
    expect(definedKindOfKey('components/forms/contact.form.ts')).toBeUndefined()
  })

  test('a definition the lines left unreadable is said so, with its line', () => {
    expect(unreadable('components/content-types/blogPost.type.ts', BLOG_POST)).toBeUndefined()
    expect(unreadable('schema/schema.ts', SCHEMA_TS)).toBeUndefined()
    expect(
      unreadable('components/content-types/blogPost.type.ts', BLOG_POST.replace('})\n', '')),
    ).toMatch(/^line \d+: /)
  })
})

describe('a type in TypeScript merged as a type (story 505)', () => {
  const tree = (blogPost: string) =>
    openDefinitionTree(
      new Map([
        ['components/content-types/byline.type.ts', BYLINE],
        ['components/content-types/blogPost.type.ts', blogPost],
      ]),
      LAYOUT,
    )
  const KEY = 'components/content-types/blogPost.type.ts'

  test('each side’s change is kept, written into Main’s file with its comments', () => {
    const theirs = withSummary(BLOG_POST)
    const shared = tree(theirs)
    try {
      const mine = BLOG_POST.replace("name: 'Blog Post'", "name: 'Post'")
      const merged = mergeTypeDefinition(shared, KEY, BLOG_POST, mine, theirs, {
        otherType: false,
      })
      expect(merged).toEqual({ text: theirs.replace("name: 'Blog Post'", "name: 'Post'") })
    } finally {
      shared.close()
    }
  })

  test('a property both sides changed differently is a contradiction', () => {
    const theirs = BLOG_POST.replace("name: 'Title' }", "name: 'Heading' }")
    const shared = tree(theirs)
    try {
      const mine = BLOG_POST.replace("name: 'Title' }", "name: 'Name' }")
      expect(
        mergeTypeDefinition(shared, KEY, BLOG_POST, mine, theirs, { otherType: false }),
      ).toEqual({ conflict: 'contradiction' })
    } finally {
      shared.close()
    }
  })
})

describe('a change’s format (story 505)', () => {
  const change = {
    key: '6d1f6b0e-0000-4000-8000-000000000505',
    name: 'Old',
    kind: 'site' as const,
    madeBy: 'someone',
    createdAt: new Date(0).toISOString(),
    depends: [],
    files: [],
    pages: [],
    media: [],
  }
  const written = (formatVersion?: number) => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'change-format-'))
    dirs.push(dir)
    for (const file of writeChangeBundle(change as never, new Map())) {
      mkdirSync(dirname(join(dir, file.path)), { recursive: true })
      writeFileSync(join(dir, file.path), file.bytes ?? (file.text as string))
    }
    if (formatVersion !== undefined) {
      const at = join(dir, 'bundle.json')
      writeFileSync(
        at,
        readFileSync(at, 'utf8').replace(
          /"formatVersion": \d+/,
          `"formatVersion": ${formatVersion}`,
        ),
      )
    }
    return dir
  }

  test('one made by 0.92, whose pages carried a template, is refused naming it', () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    expect(readChangeBundle(written()).change.key).toBe(change.key)
    expect(() => readChangeBundle(written(1))).toThrow(ChangeBundleError)
    expect(() => readChangeBundle(written(1))).toThrow(/0\.92/)
    expect(() => readChangeBundle(written(5))).toThrow(/upgrade crombolo/)
  })
})

const dirs: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const SITE = {
  'schema/schema.ts': SCHEMA_TS,
  'components/data-types/stars.type.ts': STARS,
  'components/content-types/byline.type.ts': BYLINE,
  'components/content-types/blogPost.type.ts': BLOG_POST,
  'components/content-types/blogPost.tsx': `export default () => <html><body>Post</body></html>\n`,
}

async function site(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-typescript-'))
  dirs.push(root)
  for (const [path, text] of Object.entries(SITE)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const at = (path: string) => join(root, path)
  const opened = async (name: string) => {
    const made = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name })
    expect(made.status).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    return { key, id: (await new WorkspaceRepository(h.server.db).byKey(key))?.id as number }
  }
  const typeId = async (alias: string) =>
    (await new ContentTypeRepository(h.server.db).byAlias(alias))?.key as string
  const saveType = async (alias: string, change: Record<string, unknown>, workspace?: string) => {
    const id = await typeId(alias)
    const model = await h.json<Record<string, unknown>>(`${V1}/document-type/${id}`)
    return h.call(`${V1}/document-type/${id}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify({ ...model, ...change }),
    })
  }
  const merge = (key: string, body: unknown = {}) =>
    h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/publish`, body)
  return { h, at, opened, saveType, merge }
}

describe(`a workspace with its definitions in TypeScript (story 505)`, () => {
  test('a type changed there and in Main merges as a type, Main’s comments kept', async () => {
    const { at, opened, saveType, merge } = await site()
    const sale = await opened('Sale')
    const saved = await saveType('blogPost', { name: 'Sale Post' }, sale.key)
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(at('components/content-types/blogPost.type.ts'), 'utf8')).toBe(BLOG_POST)
    // Meanwhile Main's file gains a property, by hand.
    writeFileSync(at('components/content-types/blogPost.type.ts'), withSummary(BLOG_POST))

    const merged = await merge(sale.key)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(readFileSync(at('components/content-types/blogPost.type.ts'), 'utf8')).toBe(
      withSummary(BLOG_POST).replace("name: 'Blog Post'", "name: 'Sale Post'"),
    )
    // The version is moved in the site's own settings file.
    expect(readFileSync(at('schema/schema.ts'), 'utf8')).toContain('// Bumped by every change.')
    expect(readFileSync(at('schema/schema.ts'), 'utf8')).not.toContain("version: '1.0.0'")
  }, 30_000)

  test('a data type both sides changed on one line is a conflict, Main’s left as it is', async () => {
    const { h, at, opened, merge } = await site()
    const sale = await opened('Sale')
    const store = new WorkspaceFileRepository(h.server.db)
    const key = 'components/data-types/stars.type.ts'
    // Both sides change neighbouring lines of the data type, which the lines cannot join.
    await store.write(sale.id, key, STARS.replace("name: 'Stars'", "name: 'Rating'"), 'additive')
    writeFileSync(at(key), STARS.replace("editor: 'Umbraco.TextBox'", "editor: 'Umbraco.TextArea'"))
    const refused = await merge(sale.key)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('data-types/stars.type.ts')
    expect(readFileSync(at(key), 'utf8')).toContain('Umbraco.TextArea')
  }, 30_000)

  test('where the code is locked, a type kept beside its template is not changed', async () => {
    const { saveType, at } = await site({ code: 'locked' })
    const saved = await saveType('blogPost', { name: 'Locked Post' })
    expect(saved.status).toBe(409)
    expect(await saved.text()).toContain("kept with the site's code")
    expect(readFileSync(at('components/content-types/blogPost.type.ts'), 'utf8')).toBe(BLOG_POST)
  }, 30_000)
})
