/**
 * Story 529: a site converted from TOML takes its open workspaces with it. Each workspace's
 * copies are rebuilt as it opened them and as it has them, converted as the site is, so a
 * merge afterwards finds only its own changes; one that cannot be converted stops the
 * command unless it is discarded; and the server neither opens nor merges one left behind.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  ContentTypeRepository,
  connect,
  cromboloPlan,
  type Db,
  migrate,
  SiteFileRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { describeDatabase } from '@crombolo/server'
import { applyConversion, planConversion } from '../packages/cli/src/support/upgrade-definitions.ts'
import { applyWorkspaces, planWorkspaces } from '../packages/cli/src/support/upgrade-workspaces.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'

const made: string[] = []
const dbs: Db[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  for (const db of dbs.splice(0)) await db.close().catch(() => {})
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const type = (alias: string, extra: string, properties = ['title']) =>
  `[content-type]\nalias = "${alias}"\nname = "${alias}"\nicon = "icon-document"\n${extra}\n${properties
    .map((p) => `[[property]]\nalias = "${p}"\nname = "${p}"\ntype = "textstring"\n`)
    .join('\n')}`

const PAGE = (body: string) =>
  `import type { PageProps } from '@crombolo/crombolo'\n\nexport default function Page({ model }: PageProps) {\n  return <html><body>${body}</body></html>\n}\n`

const templated = (alias: string) =>
  `allow-at-root = true\ncomponents = ["pages/${alias}"]\ndefault-component = "pages/${alias}"`

/** A site as 0.92 left it: TOML types, templates by component name. */
const TOML_SITE: Record<string, string> = {
  'schema/schema.toml': '[schema]\nversion = "1.0.0"\n',
  'schema/languages.toml':
    '[[language]]\niso = "en-US"\nname = "English (United States)"\ndefault = true\nmandatory = true\n',
  'schema/content-types/content-page.toml': type('contentPage', templated('contentPage')),
  'schema/content-types/article.toml': type('article', templated('article')),
  'components/pages/contentPage.tsx': PAGE("<h1>{model.text('title')}</h1>"),
  'components/pages/article.tsx': PAGE('<p>article</p>'),
}

const CONTENT_PAGE = 'schema/content-types/content-page.toml'
const ARTICLE = 'schema/content-types/article.toml'
const TEMPLATE = 'components/pages/contentPage.tsx'
/** Where the conversion puts them. */
const CONVERTED_TYPE = 'components/content-types/contentPage.type.ts'
const CONVERTED_TEMPLATE = 'components/content-types/contentPage.tsx'
const CONVERTED_ARTICLE = 'components/content-types/article.type.ts'

const PAGES = { read: false, templates: [] }

function write(root: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}

function tomlSite(root = mkdtempSync(join(process.cwd(), 'output', 'upgrade-workspaces-'))) {
  made.push(root)
  write(root, TOML_SITE)
  const dirs = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
  }
  return { root, dirs, at: (path: string) => join(root, path) }
}

/** A workspace as 0.92 opened one: a copy of every shared definition and template. */
async function workspaceOn(db: Db, name: string, ownerKey = crypto.randomUUID()) {
  const workspace = await new WorkspaceRepository(db).open({ name, ownerKey, quiet: true })
  await new WorkspaceFileRepository(db).snapshot(workspace.id, new Map(Object.entries(TOML_SITE)))
  return workspace
}

/** Its own change: a property on the page type, and its template's heading. */
async function changeIn(db: Db, id: number) {
  const files = new WorkspaceFileRepository(db)
  await files.write(
    id,
    CONTENT_PAGE,
    type('contentPage', templated('contentPage'), ['title', 'summary']),
  )
  await files.write(id, TEMPLATE, PAGE("<h2>{model.text('title')}</h2>"))
}

describe(`a workspace open across a TOML conversion (${dialectUnderTest})`, () => {
  test('is converted with the site, at open and its own, so only its change is left', async () => {
    const { dirs, at } = tomlSite()
    const db = await migratedDb()
    dbs.push(db)
    const workspace = await workspaceOn(db, 'Spring sale')
    await changeIn(db, workspace.id)

    const planned = await planWorkspaces(db, { siteDir: dirs.siteDir, pages: PAGES, which: 'all' })
    expect(planned.refused).toEqual([])
    expect(planned.conversions.map((c) => [c.name, c.changed])).toEqual([['Spring sale', 2]])
    const site = planConversion(dirs, PAGES)
    await db.transaction(async (tx) => {
      await applyWorkspaces(tx, planned, [])
      applyConversion(site)
    })

    const files = new WorkspaceFileRepository(db)
    const changes = await files.changes(workspace.id)
    expect(changes.map((c) => c.path)).toEqual([CONVERTED_TEMPLATE, CONVERTED_TYPE])
    for (const change of changes) expect(change.base).toBe(readFileSync(at(change.path), 'utf8'))
    expect(changes[1]?.now).toContain('summary')
    expect(changes[0]?.now).toContain('<h2>')
    expect([...(await files.files(workspace.id)).keys()].some((k) => k.endsWith('.toml'))).toBe(
      false,
    )
    expect(await files.leftBehind()).toEqual([])
  }, 60_000)

  test('compares like with like where Shared moved on after it opened', async () => {
    const { dirs, at } = tomlSite()
    const db = await migratedDb()
    dbs.push(db)
    const workspace = await workspaceOn(db, 'Spring sale')
    await changeIn(db, workspace.id)
    // Shared changed the article type after the workspace opened.
    writeFileSync(at(ARTICLE), type('article', templated('article'), ['title', 'byline']))

    const planned = await planWorkspaces(db, { siteDir: dirs.siteDir, pages: PAGES, which: 'all' })
    await applyWorkspaces(db, planned, [])
    applyConversion(planConversion(dirs, PAGES))

    const files = new WorkspaceFileRepository(db)
    // The article is the workspace's as it opened it, unchanged by it: Shared's wins.
    expect((await files.changes(workspace.id)).map((c) => c.path)).toEqual([
      CONVERTED_TEMPLATE,
      CONVERTED_TYPE,
    ])
    expect(readFileSync(at(CONVERTED_ARTICLE), 'utf8')).toContain('byline')
    expect((await files.files(workspace.id)).get(CONVERTED_ARTICLE)).not.toContain('byline')
  }, 60_000)

  test('one that cannot be converted is named, and goes only when discarded', async () => {
    const { dirs } = tomlSite()
    const db = await migratedDb()
    dbs.push(db)
    const broken = await workspaceOn(db, 'Broken')
    // A type named as content files' helper, which no conversion takes.
    await new WorkspaceFileRepository(db).write(
      broken.id,
      CONTENT_PAGE,
      type('page', templated('contentPage')),
    )
    const fine = await workspaceOn(db, 'Fine')

    const planned = await planWorkspaces(db, { siteDir: dirs.siteDir, pages: PAGES, which: 'all' })
    expect(planned.refused.map((r) => r.name)).toEqual(['Broken'])
    expect(planned.refused[0]?.problem).toContain('"page" is a name content files use')
    expect(planned.conversions.map((c) => c.name)).toEqual(['Fine'])

    await applyWorkspaces(db, planned, [broken])
    const workspaces = new WorkspaceRepository(db)
    expect(await workspaces.byId(broken.id)).toBeUndefined()
    expect((await workspaces.byId(fine.id))?.state).toBe('open')
    expect(await new WorkspaceFileRepository(db).leftBehind()).toEqual([])
  }, 60_000)
})

describe(`a workspace left behind by 0.94.0 (${dialectUnderTest})`, () => {
  test('is refused until converted, then merges only its own change', async () => {
    const { root, dirs, at } = tomlSite()
    // The site converted alone, as 0.94.0 did it, before the server starts on it.
    applyConversion(planConversion(dirs, PAGES))
    write(root, { 'package.json': '{ "name": "site" }\n' })
    const h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir: dirs.schemaDir,
        componentsDir: dirs.componentsDir,
        componentsCacheDir: join(root, '.cache', 'components'),
        schemaWritable: true,
        workspaces: true,
      },
    })
    open.push(h)
    const db = h.server.db
    const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
    const opened = await h.post(workspaces, { name: 'Spring sale' })
    expect(opened.status).toBe(201)
    const { key } = (await opened.json()) as { key: string }
    const workspace = (await new WorkspaceRepository(db).byKey(key)) as { id: number }
    // Its copies as a 0.92 workspace holds them.
    for (const prefix of ['schema/', 'components/'])
      await db.q
        .deleteFrom('workspace_file')
        .where('workspace_id', '=', workspace.id)
        .where('path', 'like', `${prefix}%`)
        .execute()
    await new WorkspaceFileRepository(db).snapshot(workspace.id, new Map(Object.entries(TOML_SITE)))
    await changeIn(db, workspace.id)
    const article = readFileSync(at(CONVERTED_ARTICLE), 'utf8')

    const refused = await h.call(`${workspaces}/${key}/merge`)
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toContain(
      'crombolo upgrade definitions',
    )
    expect(await new WorkspaceFileRepository(db).leftBehind()).toEqual([
      { id: workspace.id, name: 'Spring sale' },
    ])

    const planned = await planWorkspaces(db, {
      siteDir: root,
      pages: PAGES,
      which: 'left behind',
    })
    expect(planned.conversions.map((c) => c.name)).toEqual(['Spring sale'])
    await applyWorkspaces(db, planned, [])

    const merged = await h.post(`${workspaces}/${key}/merge`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(readFileSync(at(CONVERTED_TYPE), 'utf8')).toContain('summary')
    expect(readFileSync(at(CONVERTED_TEMPLATE), 'utf8')).toContain('<h2>')
    expect(readFileSync(at(CONVERTED_ARTICLE), 'utf8')).toBe(article)
    expect(existsSync(at(CONTENT_PAGE))).toBe(false)
  }, 120_000)
})

describe(`a site whose list 0.92 took, converted on a copy (story 541, ${dialectUnderTest})`, () => {
  test('lists only its files now, and a workspace opened on it changes a type and merges', async () => {
    const { root, dirs, at } = tomlSite()
    // Converted on a copy (530) and put in place, then started.
    applyConversion(planConversion(dirs, PAGES))
    write(root, { 'package.json': '{ "name": "site" }\n' })
    const h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir: dirs.schemaDir,
        componentsDir: dirs.componentsDir,
        componentsCacheDir: join(root, '.cache', 'components'),
        schemaWritable: true,
        workspaces: true,
      },
    })
    open.push(h)
    const db = h.server.db
    // The list as 0.92 took it, TOML and all.
    await new SiteFileRepository(db).take(new Map(Object.entries(TOML_SITE)))
    const toml = (paths: Iterable<string>) => [...paths].filter((p) => p.endsWith('.toml'))
    const recordedToml = async () =>
      toml(
        (await db.q.selectFrom('change_item').select('path').execute()).map((r) => String(r.path)),
      )

    const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
    const opened = await h.post(workspaces, { name: 'Spring sale' })
    expect(opened.status).toBe(201)
    const { key } = (await opened.json()) as { key: string }
    const workspace = (await new WorkspaceRepository(db).byKey(key)) as { id: number }
    const files = new WorkspaceFileRepository(db)
    expect(toml((await files.files(workspace.id)).keys())).toEqual([])
    expect([...(await files.files(workspace.id)).keys()]).toContain(CONVERTED_TYPE)
    expect(toml((await new SiteFileRepository(db).list()).keys())).toEqual([])
    expect(await recordedToml()).toEqual([])
    // Opening another records nothing more.
    const changes = async () =>
      (await db.q.selectFrom('content_transfer_run').select('id').execute()).length
    const before = await changes()
    expect((await h.post(workspaces, { name: 'Another' })).status).toBe(201)
    expect(await changes()).toBe(before)

    // A person's own, opened at their first change.
    const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
    const page = await h.call(`${V1}/document`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': 'mine' },
      body: JSON.stringify({
        documentType: { id: typeKey },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Hello' }],
        variants: [{ culture: null, segment: null, name: 'Hello' }],
      }),
    })
    expect(page.status, await page.clone().text()).toBe(201)
    const own = await db.q
      .selectFrom('workspace')
      .select('id')
      .where('name', 'like', 'Changes by %')
      .executeTakeFirstOrThrow()
    expect(toml((await files.files(Number(own.id))).keys())).toEqual([])

    // A type saved there merges into its file.
    const url = `${V1}/document-type/${typeKey}`
    const model = await h.json<Record<string, unknown>>(url)
    const saved = await h.call(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ ...model, name: 'Content page renamed' }),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const merged = await h.post(`${workspaces}/${key}/merge`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(readFileSync(at(CONVERTED_TYPE), 'utf8')).toContain('Content page renamed')
  }, 120_000)

  test('a workspace 0.95.2 opened with the TOML copies is put right by the command, keeping its change', async () => {
    const { root, dirs, at } = tomlSite()
    applyConversion(planConversion(dirs, PAGES))
    const db = await migratedDb()
    dbs.push(db)
    // As 0.95.2 opened it: the converted files and the TOML the list still named, its own change made.
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Changes by Proof Owner',
      ownerKey: crypto.randomUUID(),
      quiet: true,
    })
    const files = new WorkspaceFileRepository(db)
    const tomlFiles = Object.entries(TOML_SITE).filter(([p]) => p.endsWith('.toml'))
    const converted = [...new Bun.Glob('{schema,components}/**/*').scanSync({ cwd: root })]
    await files.snapshot(
      workspace.id,
      new Map([...tomlFiles, ...converted.map((p) => [p, readFileSync(at(p), 'utf8')] as const)]),
    )
    await files.write(
      workspace.id,
      CONVERTED_TEMPLATE,
      PAGE("<h2>{model.text('title')}</h2>"),
      'additive',
    )
    expect(await files.leftBehind()).toEqual([{ id: workspace.id, name: 'Changes by Proof Owner' }])

    const planned = await planWorkspaces(db, { siteDir: root, pages: PAGES, which: 'left behind' })
    expect(planned.refused).toEqual([])
    await applyWorkspaces(db, planned, [])
    expect(await files.leftBehind()).toEqual([])
    const held = [...(await files.files(workspace.id)).keys()]
    expect(held.filter((p) => p.endsWith('.toml'))).toEqual([])
    expect(held).toContain(CONVERTED_TYPE)
    expect((await files.changes(workspace.id)).map((c) => c.path)).toEqual([CONVERTED_TEMPLATE])
  }, 60_000)
})

describe('the command, on a site with open workspaces', () => {
  /** The local site's own SQLite file, migrated, with a workspace on it. */
  async function withWorkspaces() {
    const local = localSite('upgrade-workspaces')
    made.push(local.dir)
    rmSync(join(local.dir, 'schema', 'schema.ts'))
    const { dirs, at } = tomlSite(local.dir)
    made.pop()
    const db = await connect({ dialect: 'sqlite', file: local.config.sqliteFile })
    await migrate(db, cromboloPlan)
    const sale = await workspaceOn(db, 'Spring sale')
    await changeIn(db, sale.id)
    const broken = await workspaceOn(db, 'Broken')
    await new WorkspaceFileRepository(db).write(
      broken.id,
      CONTENT_PAGE,
      type('page', templated('contentPage')),
    )
    await db.close()
    return { local, dirs, at }
  }

  const reopened = async (file: string) => {
    const db = await connect({ dialect: 'sqlite', file })
    dbs.push(db)
    return db
  }

  test('stops on one it cannot convert, names it, and goes on only when told to discard it', async () => {
    const { local, at } = await withWorkspaces()

    const stopped = cli(local, ['upgrade', 'definitions', '--dry-run'])
    expect(stopped.code).not.toBe(0)
    expect(stopped.out).toContain('workspace Spring sale: converted with the site')
    expect(stopped.out).toContain('workspace Broken: cannot be converted')
    expect(stopped.out + stopped.err).toContain('--discard-workspace')

    const unknown = cli(local, ['upgrade', 'definitions', '--discard-workspace', 'Nobody'])
    expect(unknown.code).not.toBe(0)
    expect(unknown.out + unknown.err).toContain('No open workspace is called "Nobody"')

    const dry = cli(local, ['upgrade', 'definitions', '--dry-run', '--discard-workspace', 'Broken'])
    expect(dry.code, dry.out + dry.err).toBe(0)
    expect(dry.out).toContain('workspace Broken: discarded')
    expect(existsSync(at(CONTENT_PAGE))).toBe(true)
    // Read only: the workspaces are as they were.
    expect(
      (await new WorkspaceFileRepository(await reopened(local.config.sqliteFile)).leftBehind())
        .length,
    ).toBe(2)

    const run = cli(local, ['upgrade', 'definitions', '--discard-workspace', 'Broken'])
    expect(run.code, run.out + run.err).toBe(0)
    expect(existsSync(at(CONVERTED_TYPE))).toBe(true)
    const db = await reopened(local.config.sqliteFile)
    expect(await new WorkspaceFileRepository(db).leftBehind()).toEqual([])
    const changes = await new WorkspaceFileRepository(db).changes(
      Number(
        (
          await db.q
            .selectFrom('workspace')
            .select('id')
            .where('name', '=', 'Spring sale')
            .executeTakeFirst()
        )?.id,
      ),
    )
    expect(changes.map((c) => c.path)).toEqual([CONVERTED_TEMPLATE, CONVERTED_TYPE])
    expect(
      await db.q.selectFrom('workspace').select('id').where('name', '=', 'Broken').execute(),
    ).toEqual([])

    const again = cli(local, ['upgrade', 'definitions'])
    expect(again.out, again.err).toContain('Nothing to convert')
  }, 180_000)

  test('converts a copy without its workspaces, names the database, then the site converts them (story 530)', async () => {
    const { local, at } = await withWorkspaces()
    const database = local.config.sqliteFile

    const both = cli(local, [
      'upgrade',
      'definitions',
      '--no-workspaces',
      '--discard-workspace',
      'Broken',
    ])
    expect(both.code).not.toBe(0)
    expect(both.out + both.err).toContain('cannot be used together')

    const asked = cli(local, [
      'upgrade',
      'definitions',
      '--dry-run',
      '--no-workspaces',
      '-o',
      'json',
    ])
    expect(asked.code, asked.err).toBe(0)
    expect(JSON.parse(asked.out)).toMatchObject({
      written: false,
      database,
      workspacesOpen: 2,
      workspacesLeft: true,
    })

    const copy = cli(local, ['upgrade', 'definitions', '--no-workspaces'])
    expect(copy.code, copy.out + copy.err).toBe(0)
    expect(copy.out).toContain(
      `database ${database}: not opened for writing (--no-workspaces), 2 workspace(s) open`,
    )
    expect(copy.out).toContain('run `crombolo upgrade definitions` there')
    expect(existsSync(at(CONVERTED_TYPE))).toBe(true)
    // The files are converted; the workspaces are as they were.
    expect(
      (await new WorkspaceFileRepository(await reopened(database)).leftBehind()).map((w) => w.name),
    ).toEqual(['Broken', 'Spring sale'])

    const dry = cli(local, ['upgrade', 'definitions', '--dry-run', '--discard-workspace', 'Broken'])
    expect(dry.code, dry.out + dry.err).toBe(0)
    expect(dry.out).toContain(`database ${database}: 2 workspace(s) open`)

    const site = cli(local, ['upgrade', 'definitions', '--discard-workspace', 'Broken'])
    expect(site.code, site.out + site.err).toBe(0)
    expect(site.out).toContain(`database ${database}: 1 workspace(s) rewritten`)
    expect(await new WorkspaceFileRepository(await reopened(database)).leftBehind()).toEqual([])
  }, 180_000)
})

describe('the database the command names (story 530)', () => {
  test('is a Postgres host and database, never its password', () => {
    const named = describeDatabase(
      { dialect: 'postgres', sqliteFile: '' },
      'postgres://site:s3cret-word@db.internal:5432/crombolo',
    )
    expect(named).toBe('postgres db.internal:5432/crombolo')
    expect(named).not.toContain('s3cret')
  })
})
