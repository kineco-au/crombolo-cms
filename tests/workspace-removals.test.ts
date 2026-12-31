/**
 * Story 876: what a workspace takes away or changes is recorded, though Main gained it after
 * the workspace opened: a field, a type, a data type, a language and a file, from the command
 * line and in the back office. And a second change from the command line keeps the first.
 */

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { editInWorkspace } from '@crombolo/server'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PAGE = 'components/content-types/contentPage.type.ts'
const NOTE = 'components/content-types/note.type.ts'
const typeText = (
  alias: string,
  name: string,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`

type Row = { base: string | null; now: string | null; class: string | null }

describe('from the command line', () => {
  let here: LocalSite
  const run = (...args: string[]) => cliLive(here, args, { CROMBOLO_WORKSPACES: 'true' })
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }
  /** The files the workspace is recorded as changing, by path. */
  const changes = (name: string) =>
    withSiteDb(here, async (db) => {
      const id = (await new WorkspaceRepository(db).openNamed(name))?.id as number
      return new Map<string, Row>(
        (await new WorkspaceFileRepository(db).changes(id)).map((c) => [c.path, c]),
      )
    })
  const diffed = (name: string) =>
    (
      JSON.parse(ok('workspace', 'diff', name, '-o', 'json')) as { files: Array<{ path: string }> }
    ).files.map((f) => f.path)
  const main = (path: string) => readFileSync(join(here.dir, path), 'utf8')

  beforeAll(() => {
    here = localSite('workspace-removals')
    writeFiles(here.dir, { [PAGE]: typeText('contentPage', 'Page') })
    ok('types', 'sync')
  }, 60_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('a field Main gained since is removed: recorded, listed and published', async () => {
    ok('workspace', 'open', 'Fields')
    ok('types', 'property', 'add', 'contentPage', 'strapline', '--type', 'textstring')
    expect(main(PAGE)).toContain('strapline')
    ok('types', 'property', 'remove', 'contentPage', 'strapline', '--workspace', 'Fields')
    const change = (await changes('Fields')).get(PAGE)
    expect(change?.base).toContain('strapline')
    expect(change?.now).not.toContain('strapline')
    expect(diffed('Fields')).toEqual([PAGE])
    const asked = run('workspace', 'publish', 'Fields', '--yes')
    expect(asked.code).toBe(OUTCOMES.lossy_unaccepted.code)
    expect(asked.out + asked.err).toContain('"Strapline" is removed from "Page"')
    ok('workspace', 'publish', 'Fields', '--yes', '--accept-lossy', 'property-retired')
    expect(main(PAGE)).not.toContain('strapline')
    expect(main(PAGE)).toContain('title')
  }, 120_000)

  test('a field Main gained since, changed, is recorded against Main as it is now', async () => {
    ok('workspace', 'open', 'Renames')
    ok('types', 'property', 'add', 'contentPage', 'lead', '--type', 'textstring', '--name', 'Lead')
    ok(
      'types',
      'property',
      'update',
      'contentPage',
      'lead',
      '--name',
      'Intro',
      '--workspace',
      'Renames',
    )
    const change = (await changes('Renames')).get(PAGE)
    expect(change?.base).toContain('Lead')
    expect(change?.now).toContain('Intro')
    ok('workspace', 'publish', 'Renames', '--yes')
    expect(main(PAGE)).toContain('Intro')
  }, 120_000)

  test('a type and a data type Main gained since are removed', async () => {
    ok('workspace', 'open', 'Types')
    ok('types', 'new', 'content-type', 'note', '--name', 'Note')
    ok('types', 'new', 'data-type', 'shade', '--name', 'Shade', '--editor', 'toggle')
    ok('types', 'remove', 'note', '--workspace', 'Types')
    ok('types', 'remove', 'shade', '--workspace', 'Types')
    const gone = [...(await changes('Types'))].filter(([, c]) => c.base !== null && c.now === null)
    expect(gone.map(([path]) => path).sort()).toEqual([
      'components/content-types/note.type.ts',
      'components/data-types/shade.type.ts',
    ])
  }, 120_000)

  test('a second change to a type the workspace changed keeps the first', async () => {
    ok('workspace', 'open', 'Two')
    ok(
      'types',
      'property',
      'add',
      'contentPage',
      'first',
      '--type',
      'textstring',
      '--workspace',
      'Two',
    )
    ok('types', 'property', 'add', 'contentPage', 'later', '--type', 'textstring')
    ok(
      'types',
      'property',
      'add',
      'contentPage',
      'second',
      '--type',
      'textstring',
      '--workspace',
      'Two',
    )
    ok('types', 'property', 'remove', 'contentPage', 'later', '--workspace', 'Two')
    ok('types', 'property', 'update', 'contentPage', 'title', '--name', 'One', '--workspace', 'Two')
    ok(
      'types',
      'property',
      'update',
      'contentPage',
      'title',
      '--description',
      'Said',
      '--workspace',
      'Two',
    )
    ok(
      'types',
      'property',
      'update',
      'contentPage',
      'title',
      '--name',
      'Other',
      '--workspace',
      'Two',
    )
    const change = (await changes('Two')).get(PAGE)
    expect(change?.base).toContain('later')
    expect(change?.now).not.toContain('later')
    for (const kept of ['first', 'second', 'Said', 'Other']) expect(change?.now).toContain(kept)
    ok('workspace', 'publish', 'Two', '--yes', '--accept-lossy', 'property-retired')
    for (const kept of ['first', 'second', 'Said', 'Other']) expect(main(PAGE)).toContain(kept)
    expect(main(PAGE)).not.toContain('later')
  }, 180_000)

  test('where Main and the workspace changed the same field, the command is refused and nothing changes', async () => {
    ok('workspace', 'open', 'Clash')
    ok(
      'types',
      'property',
      'update',
      'contentPage',
      'title',
      '--name',
      'Theirs',
      '--workspace',
      'Clash',
    )
    ok('types', 'property', 'update', 'contentPage', 'title', '--name', 'Mains')
    const before = await changes('Clash')
    const done = run(
      'types',
      'property',
      'add',
      'contentPage',
      'extra',
      '--type',
      'textstring',
      '--workspace',
      'Clash',
    )
    expect(done.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(done.err).toContain('crombolo workspace update')
    expect(await changes('Clash')).toEqual(before)
  }, 120_000)

  test('a file made in the workspace is not made over again', async () => {
    ok('workspace', 'open', 'Styles')
    ok('assets', 'new', 'stylesheet', 'site.css', '--workspace', 'Styles')
    await withSiteDb(here, async (db) => {
      const id = (await new WorkspaceRepository(db).openNamed('Styles'))?.id as number
      await new WorkspaceFileRepository(db).write(id, 'stylesheets/site.css', 'b { color: red }\n')
    })
    const again = run('assets', 'new', 'stylesheet', 'site.css', '--workspace', 'Styles')
    expect(again.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(again.err).toContain('already exists')
    expect((await changes('Styles')).get('stylesheets/site.css')?.now).toBe('b { color: red }\n')
  }, 120_000)
})

describe(`in the back office (${dialectUnderTest})`, () => {
  let h: Harness | undefined
  let root: string
  afterEach(async () => {
    await h?.db.close().catch(() => {})
    h = undefined
    rmSync(root, { recursive: true, force: true })
  })

  test('a field, a type, a language and a file Main gained since are removed and recorded', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'workspace-removals-'))
    writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, [PAGE]: typeText('contentPage', 'Page') })
    mkdirSync(join(root, 'css'))
    h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        stylesheetsDir: join(root, 'css'),
        schemaWritable: true,
        workspaces: true,
      },
    })
    const { call, server } = h
    const send = (method: string, path: string, body?: unknown, workspace?: string) =>
      call(path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    const done = async (answer: Promise<Response>) => {
      const response = await answer
      expect(response.ok, await response.clone().text()).toBe(true)
      return response
    }
    const key = (
      (await (
        await done(send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Tidy' }))
      ).json()) as { key: string }
    ).key
    const types = new ContentTypeRepository(server.db)
    const page = (await types.byAlias('contentPage'))?.key as string
    type Model = { properties: Array<Record<string, unknown>> } & Record<string, unknown>
    const read = async (workspace?: string) =>
      (await (
        await done(send('GET', `${V1}/document-type/${page}`, undefined, workspace))
      ).json()) as Model

    const before = await read()
    await done(
      send('PUT', `${V1}/document-type/${page}`, {
        ...before,
        properties: [
          ...before.properties,
          {
            ...before.properties[0],
            id: crypto.randomUUID(),
            alias: 'late',
            name: 'Late',
            sortOrder: 9,
          },
        ],
      }),
    )
    const note = crypto.randomUUID()
    await done(
      send('POST', `${V1}/document-type`, {
        ...before,
        id: note,
        alias: 'note',
        name: 'Note',
        properties: [],
        containers: [],
      }),
    )
    await done(
      send('POST', `${V1}/language`, {
        name: 'Danish',
        isoCode: 'da-DK',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
    writeFileSync(join(root, 'css', 'late.css'), 'b {}\n')

    const model = await read(key)
    expect(model.properties.map((p) => p.alias)).toContain('late')
    await done(
      send(
        'PUT',
        `${V1}/document-type/${page}`,
        { ...model, properties: model.properties.filter((p) => p.alias !== 'late') },
        key,
      ),
    )
    await done(send('DELETE', `${V1}/document-type/${note}`, undefined, key))
    await done(send('DELETE', `${V1}/language/da-DK`, undefined, key))
    // A stylesheet Main gained since is not among the workspace's files: it says so.
    const file = await send('DELETE', `${V1}/stylesheet/%2Flate.css`, undefined, key)
    expect(file.status).toBe(404)

    const id = (await new WorkspaceRepository(server.db).byKey(key))?.id as number
    const changed = new Map(
      (await new WorkspaceFileRepository(server.db).changes(id)).map((c) => [c.path, c]),
    )
    expect(changed.get(PAGE)?.base).toContain('late')
    expect(changed.get(PAGE)?.now).not.toContain('late')
    expect(changed.get(NOTE)).toMatchObject({ now: null })
    expect(changed.get('schema/languages.ts')?.base).toContain('da-DK')
    expect(changed.get('schema/languages.ts')?.now).not.toContain('da-DK')

    // A change from the command line beside it is read here at once, over what was changed here.
    const workspace = (await new WorkspaceRepository(server.db).byKey(key)) as Workspace
    const main = readFileSync(join(root, PAGE), 'utf8')
    await editInWorkspace(server.db, server.config, workspace, [
      { key: PAGE, main, next: main.replace("name: 'Page'", "name: 'Sheet'") },
    ])
    const after = await read(key)
    expect(after.name).toBe('Sheet')
    expect(after.properties.map((p) => p.alias)).toEqual(['title'])
  }, 60_000)
})
