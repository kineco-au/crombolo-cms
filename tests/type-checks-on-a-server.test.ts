/**
 * Story 1058: a server that checks types itself, in development, starts one compiler at a time,
 * shares a check of the same files, and starts none without room for it under its memory limit.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DeveloperReport } from '@crombolo/common'
import { ContentTypeRepository } from '@crombolo/data'
import { loadConfig, REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { standInCompiler } from './support/stand-in-compiler.ts'

const MB = 1024 * 1024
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

/** A site in development with live reload off, so that only a report asked to wait checks types. */
async function site(options: { takesMs?: number; usedMb?: () => number } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-checks-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'package.json': '{ "name": "site" }\n',
    'components/content-types/plainPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const plainPage = pageType({ name: 'Plain page', allowAtRoot: true })
`,
    'components/content-types/plainPage.tsx': 'export default () => <main>Plain</main>\n',
  })
  const compiler = standInCompiler(root, options.takesMs)
  const { usedMb } = options
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      developerTools: true,
      development: true,
      liveReload: false,
      memory: { ...loadConfig().memory, limitMb: usedMb ? 1024 : undefined },
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        oidcIssuers: [],
      },
    },
    ...(usedMb ? { server: { memory: { used: () => usedMb() * MB } } } : {}),
  })
  open.push(h)
  const type = (await new ContentTypeRepository(h.server.db).byAlias('plainPage'))?.key
  const made = await h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Plain' }],
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const types = async () => {
    const response = await h.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/inspect/${encodeURIComponent('/Plain')}?types=settled`,
        { method: 'POST', headers: { authorization: `Bearer ${await h.bearer()}` } },
      ),
    )
    expect(response.status, await response.clone().text()).toBe(200)
    return ((await response.json()) as DeveloperReport).problems?.types
  }
  return { root, compiler, types }
}

describe(`types checked by a server (${dialectUnderTest})`, () => {
  test('two asked for at once are one check, and one asked for later is another', async () => {
    const { compiler, types } = await site({ takesMs: 1500 })
    expect(await Promise.all([types(), types()])).toEqual([
      { state: 'checked' },
      { state: 'checked' },
    ])
    expect(compiler.runs()).toEqual(['started', 'finished'])
    await types()
    expect(compiler.runs()).toHaveLength(4)
  }, 30_000)

  test('one asked for after a file changed waits for the check under way', async () => {
    const { root, compiler, types } = await site({ takesMs: 1500 })
    const first = types()
    while (compiler.runs().length === 0) await Bun.sleep(20)
    writeFileSync(join(root, 'components', 'later.tsx'), 'export const later = 1\n')
    await Promise.all([first, types()])
    expect(compiler.runs()).toEqual(['started', 'finished', 'started', 'finished'])
  }, 30_000)

  test('none starts without room under the memory limit, and the answer says so', async () => {
    let usedMb = 430
    const { compiler, types } = await site({ usedMb: () => usedMb })
    const without = await types()
    expect(compiler.runs()).toEqual([])
    expect(without?.state).toBe('unchecked')
    expect(without?.note).toBe(
      'types were not checked: that takes about 700 MB of memory, and 594 MB of the 1024 MB limit is free',
    )
    usedMb = 200
    expect(await types()).toEqual({ state: 'checked' })
    expect(compiler.runs()).toEqual(['started', 'finished'])
  }, 30_000)
})
