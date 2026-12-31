/**
 * Story 342: the schema exported from Settings as its files, and schema files
 * uploaded to wait for an administrator's approval on the Upgrades and imports dashboard.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BACKOFFICE_PATH } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { schemaPathOf } from '@crombolo/server'
import { readZip, writeZip, ZipError } from '../packages/server/src/zip.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const API = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api`
const EXPORT = `${API}/schema-transfer/export`
const IMPORT = `${API}/schema-transfer/import`
const LIMITS = { maxEntries: 50, maxEntryBytes: 1024, maxTotalBytes: 4096 }

const dirs: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const encoder = new TextEncoder()
const group = (alias: string, name: string) =>
  `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = userGroup({ name: '${name}', icon: 'icon-users', sections: ['site'], permissions: ['Umb.Document.Read'], languages: 'all' })\n`
const type = (alias: string, name: string) =>
  `import { dataType } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = dataType({ name: '${name}', editor: 'Umbraco.TextBox' })\n`
const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (US)', default: true })

export const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })
`

async function site(options: { writable?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'schema-transfer-'))
  dirs.push(root)
  const schemaDir = join(root, 'schema')
  const componentsDir = join(root, 'components')
  mkdirSync(join(schemaDir, 'user-groups'), { recursive: true })
  mkdirSync(join(componentsDir, 'data-types'), { recursive: true })
  writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
  writeFileSync(join(schemaDir, 'user-groups', 'reviewers.ts'), group('reviewers', 'Reviewers'))
  writeFileSync(join(componentsDir, 'data-types', 'headline.type.ts'), type('headline', 'Headline'))
  const h = await signedInServer({
    config: {
      schemaDir,
      componentsDir,
      schemaWritable: options.writable ?? true,
      development: false,
    },
  })
  open.push(h)
  return { h, schemaDir }
}

const upload = (h: Harness, name: string, body: Uint8Array) =>
  h.call(`${IMPORT}?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: new Blob([body as Uint8Array<ArrayBuffer>]),
  })

const zipOf = (files: Record<string, string>) =>
  writeZip(Object.entries(files).map(([path, text]) => ({ path, bytes: encoder.encode(text) })))

const audited = async (h: Harness) =>
  (
    await h.server.db.q
      .selectFrom('audit_entry')
      .select(['action', 'entity_type', 'detail'])
      .orderBy('id')
      .execute()
  ).filter((row) => /schema|e-?mail/i.test(row.entity_type ?? ''))

describe('the schema layout an import accepts (story 342)', () => {
  test('TypeScript in the folders a schema has, with or without the schema folder around it', () => {
    expect(schemaPathOf('schema/user-groups/reviewers.ts')).toBe('user-groups/reviewers.ts')
    expect(schemaPathOf('user-groups/reviewers.ts')).toBe('user-groups/reviewers.ts')
    expect(schemaPathOf('languages.ts')).toBe('languages.ts')
    expect(schemaPathOf('schema.ts')).toBe('schema.ts')
    // Code never arrives this way, nor anything outside the layout, nor the old format.
    expect(schemaPathOf('migrations/001-rename.ts')).toBeUndefined()
    // Story 708: a webhook is the environment's own.
    expect(schemaPathOf('webhooks/published.ts')).toBeUndefined()
    expect(schemaPathOf('user-groups/nested/reviewers.ts')).toBeUndefined()
    expect(schemaPathOf('../user-groups/reviewers.ts')).toBeUndefined()
    expect(schemaPathOf('elsewhere.ts')).toBeUndefined()
    expect(schemaPathOf('user-groups/.hidden.ts')).toBeUndefined()
    expect(schemaPathOf('user-groups/reviewers.toml')).toBeUndefined()
    expect(schemaPathOf('languages.toml')).toBeUndefined()
  })

  test('types, forms and workflows are code, kept in components (story 527)', () => {
    for (const path of [
      'data-types/x.type.ts',
      'media-types/x.type.ts',
      'content-types/x.type.ts',
      'forms/x.form.ts',
      'workflows/x.ts',
      'components/data-types/x.type.ts',
    ])
      expect(schemaPathOf(path), path).toBeUndefined()
  })
})

describe('reading an uploaded zip', () => {
  test('gives back what was written', () => {
    const entries = readZip(zipOf({ 'a.ts': 'one', 'b/c.ts': 'two'.repeat(50) }), LIMITS)
    expect(entries.map((e) => [e.path, new TextDecoder().decode(e.bytes)])).toEqual([
      ['a.ts', 'one'],
      ['b/c.ts', 'two'.repeat(50)],
    ])
  })

  test('refuses what is not a zip, or unpacks past the limits', () => {
    expect(() => readZip(encoder.encode('not a zip at all'), LIMITS)).toThrow(ZipError)
    expect(() => readZip(zipOf({ 'big.ts': 'x'.repeat(2000) }), LIMITS)).toThrow('too large')
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${i}.ts`, 'x']))
    expect(() => readZip(zipOf(many), LIMITS)).toThrow('more than 50 files')
  })
})

describe('exporting the schema (story 342)', () => {
  test('downloads every schema file under a schema folder, and nothing else', async () => {
    const { h, schemaDir } = await site()
    mkdirSync(join(schemaDir, 'migrations'))
    writeFileSync(join(schemaDir, 'migrations', '001.ts'), 'export default {}')
    const response = await h.call(EXPORT)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/zip')
    const paths = readZip(new Uint8Array(await response.arrayBuffer()), LIMITS).map((e) => e.path)
    expect(paths).toEqual(['schema/schema.ts', 'schema/user-groups/reviewers.ts'])
    expect(paths.some((path) => path.startsWith('components/'))).toBe(false)
  })

  test('importing it back into the same site finds nothing to change', async () => {
    const { h } = await site()
    const exported = new Uint8Array(await (await h.call(EXPORT)).arrayBuffer())
    const response = await upload(h, 'schema.zip', exported)
    expect(response.status).toBe(400)
    expect(((await response.json()) as { message: string }).message).toContain('nothing to import')
  })
})

describe('importing the schema (story 342)', () => {
  test('an upload waits for approval, changing nothing, then applies', async () => {
    const { h, schemaDir } = await site()
    const response = await upload(
      h,
      'from-staging.zip',
      zipOf({ 'schema/user-groups/authors.ts': group('authors', 'Authors') }),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, added: ['user-groups/authors.ts'] })
    expect(existsSync(join(schemaDir, 'user-groups', 'authors.ts'))).toBe(false)
    expect(await new UserGroupRepository(h.server.db).byAlias('authors')).toBeUndefined()

    // The Upgrades and imports dashboard shows it to an administrator.
    const report = await h.json<{ schemaImport: { added: string[]; blocked: boolean } }>(
      `${API}/change-report`,
    )
    expect(report.schemaImport).toMatchObject({
      added: ['user-groups/authors.ts'],
      blocked: false,
    })

    const applied = await h.call(`${IMPORT}/apply`, { method: 'POST' })
    expect(applied.status).toBe(200)
    expect(readFileSync(join(schemaDir, 'user-groups', 'authors.ts'), 'utf8')).toContain('authors')
    expect(await new UserGroupRepository(h.server.db).byAlias('authors')).toBeDefined()
    expect((await h.json<{ pending: unknown }>(IMPORT)).pending).toBeNull()
  })

  test('the languages file goes alone, and no other file does', async () => {
    const { h, schemaDir } = await site()
    const response = await upload(h, 'languages.ts', encoder.encode(LANGUAGES))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ added: ['languages.ts'] })
    expect((await h.call(`${IMPORT}/apply`, { method: 'POST' })).status).toBe(200)
    expect(readFileSync(join(schemaDir, 'languages.ts'), 'utf8')).toBe(LANGUAGES)
    const alone = await upload(h, 'authors.ts', encoder.encode(group('authors', 'Authors')))
    expect(alone.status).toBe(400)
    expect(((await alone.json()) as { problems: string[] }).problems).toEqual([
      'authors.ts: not a schema file',
    ])
  })

  test('a file in the old format is refused', async () => {
    const { h } = await site()
    const old = await upload(
      h,
      's.zip',
      zipOf({ 'schema/user-groups/authors.toml': '[user-group]\nalias = "authors"\n' }),
    )
    expect(old.status).toBe(400)
    expect(((await old.json()) as { problems: string[] }).problems).toEqual([
      'schema/user-groups/authors.toml: not a schema file',
    ])
  })

  test('a type is refused: it is changed as code (story 527)', async () => {
    const { h } = await site()
    const refused = await upload(
      h,
      's.zip',
      zipOf({ 'components/data-types/article.type.ts': type('article', 'Article') }),
    )
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { problems: string[] }).problems).toEqual([
      'components/data-types/article.type.ts: not a schema file',
    ])
  })

  test('a changed file is shown as changed, and discarding it leaves the site as it was', async () => {
    const { h, schemaDir } = await site()
    await upload(
      h,
      'rename.zip',
      zipOf({ 'user-groups/reviewers.ts': group('reviewers', 'Senior reviewers') }),
    )
    expect((await h.json<{ pending: { changed: string[] } }>(IMPORT)).pending.changed).toEqual([
      'user-groups/reviewers.ts',
    ])
    expect((await h.call(IMPORT, { method: 'DELETE' })).status).toBe(200)
    expect(readFileSync(join(schemaDir, 'user-groups', 'reviewers.ts'), 'utf8')).toContain(
      "'Reviewers'",
    )
    expect((await h.call(`${IMPORT}/apply`, { method: 'POST' })).status).toBe(404)
  })

  test('refuses code, files outside the layout, and files that do not load', async () => {
    const { h } = await site()
    const code = await upload(h, 's.zip', zipOf({ 'migrations/001.ts': 'export default {}' }))
    expect(code.status).toBe(400)
    expect(((await code.json()) as { problems: string[] }).problems[0]).toContain(
      'migrations/001.ts',
    )
    const broken = await upload(
      h,
      's.zip',
      zipOf({
        'user-groups/broken.ts':
          "import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const broken = userGroup({ icon: 'icon-users' })\n",
      }),
    )
    expect(broken.status).toBe(400)
    expect(((await broken.json()) as { problems: string[] }).problems.length).toBeGreaterThan(0)
    expect((await h.json<{ pending: unknown }>(IMPORT)).pending).toBeNull()
  })

  test('is refused where the schema changes only with a deploy; export still works', async () => {
    const { h } = await site({ writable: false })
    expect((await h.call(EXPORT)).status).toBe(200)
    const refused = await upload(h, 'languages.ts', encoder.encode(LANGUAGES))
    expect(refused.status).toBe(409)
  })

  test('each upload, apply and discard is audited once, saying what it changed', async () => {
    const { h } = await site()
    const one = zipOf({ 'user-groups/authors.ts': group('authors', 'Authors') })
    await upload(h, 'one.zip', one)
    await h.call(IMPORT, { method: 'DELETE' })
    await upload(h, 'two.zip', one)
    await h.call(`${IMPORT}/apply`, { method: 'POST' })
    const rows = (await audited(h)).filter((row) => row.entity_type === 'Schema')
    expect(rows.map((row) => row.action)).toEqual(['Upload', 'Discard', 'Upload', 'Apply'])
    expect(rows.at(-1)?.detail).toContain('two.zip: 1 new file (user-groups/authors.ts)')
  })
})

describe('routes that write their own audit entry', () => {
  test('are not recorded a second time as a generic write', async () => {
    const { h } = await site()
    await h.put(`${API}/email/settings`, {
      provider: 'custom',
      from: 'a@example.org',
      url: 'https://mail.example.org/send',
    })
    const rows = await audited(h)
    expect(rows.map((row) => [row.entity_type, row.action])).toEqual([['E-mail', 'Save']])
  })
})
