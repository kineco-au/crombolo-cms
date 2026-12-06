/**
 * Story 342: the schema exported from Settings as its files, and schema files
 * uploaded to wait for an administrator's approval on the Changes dashboard.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_BACKOFFICE_PATH } from '@crombolo/core'
import { DataTypeRepository } from '@crombolo/data'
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
const type = (alias: string, name: string) =>
  `import { dataType } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = dataType({ name: '${name}', editor: 'Umbraco.TextBox' })\n`
const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (US)', default: true })

export const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })
`

async function site(options: { writable?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const schemaDir = mkdtempSync(join(process.cwd(), 'output', 'schema-transfer-'))
  dirs.push(schemaDir)
  mkdirSync(join(schemaDir, 'data-types'), { recursive: true })
  writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
  writeFileSync(join(schemaDir, 'data-types', 'headline.type.ts'), type('headline', 'Headline'))
  const h = await signedInServer({
    config: { schemaDir, schemaWritable: options.writable ?? true, development: false },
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
    expect(schemaPathOf('schema/data-types/article.type.ts')).toBe('data-types/article.type.ts')
    expect(schemaPathOf('data-types/article.type.ts')).toBe('data-types/article.type.ts')
    expect(schemaPathOf('languages.ts')).toBe('languages.ts')
    expect(schemaPathOf('schema.ts')).toBe('schema.ts')
    expect(schemaPathOf('forms/contact/enquiry.ts')).toBe('forms/contact/enquiry.ts')
    // Code never arrives this way, nor anything outside the layout, nor the old format.
    expect(schemaPathOf('migrations/001-rename.ts')).toBeUndefined()
    expect(schemaPathOf('data-types/nested/article.type.ts')).toBeUndefined()
    expect(schemaPathOf('../data-types/article.type.ts')).toBeUndefined()
    expect(schemaPathOf('elsewhere.ts')).toBeUndefined()
    expect(schemaPathOf('data-types/.hidden.type.ts')).toBeUndefined()
    expect(schemaPathOf('data-types/article.toml')).toBeUndefined()
    expect(schemaPathOf('languages.toml')).toBeUndefined()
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
    expect(paths).toEqual(['schema/data-types/headline.type.ts', 'schema/schema.ts'])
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
      zipOf({ 'schema/data-types/article.type.ts': type('article', 'Article') }),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, added: ['data-types/article.type.ts'] })
    expect(existsSync(join(schemaDir, 'data-types', 'article.type.ts'))).toBe(false)
    expect(await new DataTypeRepository(h.server.db).byAlias('article')).toBeUndefined()

    // The Changes dashboard shows it to an administrator.
    const report = await h.json<{ schemaImport: { added: string[]; blocked: boolean } }>(
      `${API}/change-report`,
    )
    expect(report.schemaImport).toMatchObject({
      added: ['data-types/article.type.ts'],
      blocked: false,
    })

    const applied = await h.call(`${IMPORT}/apply`, { method: 'POST' })
    expect(applied.status).toBe(200)
    expect(readFileSync(join(schemaDir, 'data-types', 'article.type.ts'), 'utf8')).toContain(
      'article',
    )
    expect(await new DataTypeRepository(h.server.db).byAlias('article')).toBeDefined()
    expect((await h.json<{ pending: unknown }>(IMPORT)).pending).toBeNull()
  })

  test('the languages file goes alone, and no other file does', async () => {
    const { h, schemaDir } = await site()
    const response = await upload(h, 'languages.ts', encoder.encode(LANGUAGES))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ added: ['languages.ts'] })
    expect((await h.call(`${IMPORT}/apply`, { method: 'POST' })).status).toBe(200)
    expect(readFileSync(join(schemaDir, 'languages.ts'), 'utf8')).toBe(LANGUAGES)
    const alone = await upload(h, 'article.type.ts', encoder.encode(type('article', 'Article')))
    expect(alone.status).toBe(400)
    expect(((await alone.json()) as { problems: string[] }).problems).toEqual([
      'article.type.ts: not a schema file',
    ])
  })

  test('a file in the old format is refused', async () => {
    const { h } = await site()
    const old = await upload(
      h,
      's.zip',
      zipOf({ 'schema/data-types/article.toml': '[data-type]\nalias = "article"\n' }),
    )
    expect(old.status).toBe(400)
    expect(((await old.json()) as { problems: string[] }).problems).toEqual([
      'schema/data-types/article.toml: not a schema file',
    ])
  })

  test('a changed file is shown as changed, and discarding it leaves the site as it was', async () => {
    const { h, schemaDir } = await site()
    await upload(
      h,
      'rename.zip',
      zipOf({ 'data-types/headline.type.ts': type('headline', 'Landing Headline') }),
    )
    expect((await h.json<{ pending: { changed: string[] } }>(IMPORT)).pending.changed).toEqual([
      'data-types/headline.type.ts',
    ])
    expect((await h.call(IMPORT, { method: 'DELETE' })).status).toBe(200)
    expect(readFileSync(join(schemaDir, 'data-types', 'headline.type.ts'), 'utf8')).toContain(
      "'Headline'",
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
        'data-types/broken.type.ts':
          "import { dataType } from '@crombolo/crombolo/schema'\n\nexport const broken = dataType({ name: 'No editor' })\n",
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
    const one = zipOf({ 'data-types/article.type.ts': type('article', 'Article') })
    await upload(h, 'one.zip', one)
    await h.call(IMPORT, { method: 'DELETE' })
    await upload(h, 'two.zip', one)
    await h.call(`${IMPORT}/apply`, { method: 'POST' })
    const rows = (await audited(h)).filter((row) => row.entity_type === 'Schema')
    expect(rows.map((row) => row.action)).toEqual(['Upload', 'Discard', 'Upload', 'Apply'])
    expect(rows.at(-1)?.detail).toContain('two.zip: 1 new file (data-types/article.type.ts)')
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
