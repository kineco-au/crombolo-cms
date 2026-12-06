/**
 * Models Builder over `crombolo generate`: the dashboard reports whether
 * `schema/content-types.d.ts` still matches the schema, and its Generate button
 * writes the file. Umbraco flags staleness from a marker file; here the schema
 * is compared with what it would generate, so the answer cannot go stale.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { compareModels, createModelsBuilderPort, intendedTypes } from '@crombolo/server'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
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

const ARTICLE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const BROKEN = `import { pageType } from '@crombolo/crombolo/schema'

export const article = pageType({
`

function schemaDir(article = ARTICLE): string {
  const root = mkdtempSync(join(process.cwd(), 'output', 'models-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/article.type.ts': article,
  })
  return join(root, 'schema')
}

describe('the generated models', () => {
  test('a type in TypeScript is its own model: nothing to generate, and a file left from before is out of date', async () => {
    const dir = schemaDir()
    const port = createModelsBuilderPort({ schemaDir: dir })
    expect(await port.status()).toBe('Current')
    expect((await port.info()).outOfDateModels).toBe(false)

    writeFiles(dir, { 'content-types.d.ts': 'export interface Article {}\n' })
    expect(await port.status()).toBe('OutOfDate')
  })

  test('report Unknown, not a guess, when the schema will not generate', async () => {
    const dir = schemaDir(BROKEN)
    const port = createModelsBuilderPort({ schemaDir: dir })

    expect(await compareModels(dir)).toBeUndefined()
    expect(await port.status()).toBe('Unknown')
    expect((await port.info()).outOfDateModels).toBe(false)

    const result = await port.build()
    expect(result.ok).toBe(false)
    expect(existsSync(join(dir, 'content-types.d.ts'))).toBe(false)
    // The failure is only visible on the dashboard, as it is in Umbraco.
    expect((await port.info()).lastError).toBeTruthy()
  })

  test('a build that succeeds clears the error a previous one recorded', async () => {
    const dir = schemaDir(BROKEN)
    const port = createModelsBuilderPort({ schemaDir: dir })
    await port.build()
    expect((await port.info()).lastError).toBeTruthy()

    writeFiles(join(dir, '..'), { 'components/content-types/article.type.ts': ARTICLE })
    expect(await port.build()).toEqual({ ok: true })
    expect((await port.info()).lastError).toBeNull()
  })

  test('a missing schema directory is a problem, not a crash', () => {
    const result = intendedTypes(join(process.cwd(), 'output', 'no-such-schema-dir'))
    expect('problems' in result).toBe(true)
  })
})

describe('the models builder endpoints', () => {
  test('serve the dashboard, the status, and generate on request', async () => {
    const h = await signedInServer()
    open.push(h)

    const dashboard = await h.json<{
      mode: string
      canGenerate: boolean
      outOfDateModels: boolean
      trackingOutOfDateModels: boolean
      lastError: string | null
      version: string | null
      modelsNamespace: string | null
    }>(`${V1}/models-builder/dashboard`)
    // The client only explains Umbraco's own mode strings, and only shows the
    // Generate button when canGenerate is true.
    expect(dashboard.mode).toBe('SourceCodeManual')
    expect(dashboard.canGenerate).toBe(true)
    expect(dashboard.trackingOutOfDateModels).toBe(true)
    expect(dashboard.version).toBeTruthy()
    expect(dashboard.modelsNamespace).toContain('content-types.d.ts')

    const status = await h.json<{ status: string }>(`${V1}/models-builder/status`)
    expect(['OutOfDate', 'Current', 'Unknown']).toContain(status.status)

    // A build answers 200 whether or not it generated, as Umbraco's does.
    const build = await h.post(`${V1}/models-builder/build`, {})
    expect(build.status).toBe(200)
  })
})
