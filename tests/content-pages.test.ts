/**
 * Story 253: pages written from the command line. Block aliases on their own —
 * a view's `byAlias`, the check a save makes — then `content new`, `content
 * update`, `content show` and `content block` through the CLI on a SQLite site,
 * and a page they made exported to a content file and read back.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deliveryValue, type OutputContext } from '@crombolo/api-delivery'
import { duplicateBlockAlias } from '@crombolo/content'
import { connect, type Db } from '@crombolo/data'
import { type BlockListValue, convertValue } from '@crombolo/render'
import { seedKey } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { command } from './support/command.ts'
import { ADMIN, BACKOFFICE, bootServer, ORIGIN, signIn } from './support/harness.ts'
import { timesInMain } from './support/main-draft.ts'
import { commandBesideLive, commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const blockValue = (...aliases: Array<string | undefined>) => ({
  layout: {
    'Umbraco.BlockList': aliases.map((alias, i) => ({
      contentKey: `k${i}`,
      ...(alias ? { alias } : {}),
    })),
  },
  contentData: aliases.map((_, i) => ({ key: `k${i}`, contentTypeKey: 't', values: [] })),
})

describe('block aliases', () => {
  test('a view picks a block out by its alias, in any case', () => {
    const list = convertValue('Umbraco.BlockList', blockValue('hero', undefined, 'footer'), {
      content: () => undefined,
      urlOf: () => '',
      contentTypeAlias: () => 'quote',
    }) as BlockListValue
    expect(list.map((b) => b.alias)).toEqual(['hero', null, 'footer'])
    expect(list.byAlias('Footer')?.contentKey).toBe('k2')
    expect(list.byAlias('nothing')).toBeUndefined()
  })

  test('the Delivery API gives a block its alias, only where it has one', async () => {
    const stored = blockValue('hero', undefined)
    const converted = convertValue('Umbraco.BlockList', stored, {
      content: () => undefined,
      urlOf: () => '',
      contentTypeAlias: () => 'quote',
    })
    const ctx = {
      route: () => undefined,
      content: () => undefined,
      allowedType: () => true,
      access: () => 'full',
    } as unknown as OutputContext
    const out = (await deliveryValue(
      {
        alias: 'blocks',
        editorAlias: 'Umbraco.BlockList',
        culture: null,
        segment: null,
        value: stored,
      },
      converted,
      ctx,
      undefined,
      undefined,
    )) as { items: Array<{ alias?: string }> }
    expect(out.items.map((i) => i.alias)).toEqual(['hero', undefined])
  })

  test('a save is refused when two blocks of one list share an alias', () => {
    const value = (v: unknown) => [{ alias: 'blocks', culture: null, segment: null, value: v }]
    expect(duplicateBlockAlias(value(blockValue('hero', 'footer')))).toBeUndefined()
    expect(duplicateBlockAlias(value(blockValue('hero', 'Hero')))).toEqual({
      property: 'blocks',
      alias: 'Hero',
    })
  })
})

describe('the commands, on a site with page types and a block list', () => {
  let site: string
  const env = () => ({
    ...process.env,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
    CROMBOLO_MEDIA_DIR: join(site, 'media'),
    CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
    CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
    CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_LOG_TO_CONSOLE: 'false',
  })
  const withDb = async (work: (db: Db) => Promise<void>) => {
    const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
    try {
      await work(db)
    } finally {
      await db.close()
    }
  }
  const cli = (...args: string[]) => {
    const proc = commandLive(args, { cwd: site, env: env() })
    return { code: proc.code, out: proc.out + proc.err }
  }
  const ok = (...args: string[]) => {
    const run = cli(...args)
    expect(run.code, run.out).toBe(0)
    return run
  }
  type Shown = {
    key: string
    variants: Array<{ name: string; state: string }>
    values: Array<{ property: string; value: unknown }>
  }
  const shown = (page: string) => JSON.parse(ok('content', 'show', page, '-o', 'json').out) as Shown
  const valueIn = (page: string, property: string) =>
    shown(page).values.find((v) => v.property === property)?.value
  const blocksOf = (page: string) =>
    (valueIn(page, 'blocks') ?? []) as Array<{
      type: string
      alias?: string
      key: string
      values: Record<string, unknown>
    }>

  beforeAll(() => {
    site = mkdtempSync(join(process.cwd(), 'output', 'content-pages-'))
    writeFiles(site, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/highlight.type.ts': `import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'

export const highlight = blockType({
  name: 'Highlight',
  properties: {
    heading: { type: textstring, name: 'Heading' },
    detail: { type: textarea, name: 'Detail' },
  },
})
`,
      'components/content-types/contentPage.type.ts': `import {
  contentPicker,
  pageType,
  richtext,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../components/data-types/pageBlocks.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    body: { type: richtext, name: 'Body' },
    related: { type: contentPicker, name: 'Related' },
    featured: { type: trueFalse, name: 'Featured' },
    blocks: { type: pageBlocks, name: 'Blocks' },
  },
})
`,
      'components/content-types/note.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const note = pageType({ name: 'Note' })
`,
      'components/data-types/pageBlocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { highlight } from '../../components/content-types/highlight.type.ts'

export const pageBlocks = dataType({
  name: 'Page blocks',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: highlight }],
})
`,
      'components/content-types/contentPage.tsx':
        "export default ({ model }) => <main><h1>{model.text('title')}</h1><p>{model.value('blocks')?.byAlias?.('sourdough')?.content.text('heading')}</p></main>\n",
    })
    ok('types', 'sync')
  }, 120_000)
  afterAll(() => rmSync(site, { recursive: true, force: true }))

  test('a page made with its values, live once published, with the key its content file would have', () => {
    const made = ok(
      'content',
      'new',
      '/Home',
      '--type',
      'contentPage',
      '--set',
      'title=Welcome',
      '--set',
      'body=Bread, **daily**.',
      '--set',
      'featured=true',
      '-o',
      'json',
    )
    expect(JSON.parse(made.out).key).toBe(seedKey('content/home'))
    const home = shown('/Home')
    expect(home.variants).toEqual([{ culture: null, name: 'Home', state: 'Published' } as never])
    expect(valueIn('/Home', 'title')).toBe('Welcome')
    expect(valueIn('/Home', 'body')).toEqual({
      html: '<p>Bread, <strong>daily</strong>.</p>\n',
    })
    expect(valueIn('/Home', 'featured')).toBe(true)
  }, 30_000)

  test('a page under another, and a picked page by its path', () => {
    ok('content', 'new', '/Home/Visit us', '--type', 'contentPage', '--set', 'related=/Home')
    expect(valueIn('/Home/Visit us', 'related')).toBe('/Home')
    expect(shown('/Home/Visit us').variants[0]?.state).toBe('Published')
  }, 30_000)

  test('content show --references: what uses the page (story 355)', () => {
    const text = ok('content', 'show', '/Home', '--references').out
    expect(text).toContain('Used by 1 page.')
    expect(text).toContain('page     /Home/Visit us  (contentPage)')
    const asJson = JSON.parse(ok('content', 'show', '/Home', '--references', '-o', 'json').out) as {
      references: { total: number; items: Array<{ kind: string; path: string; name: string }> }
    }
    expect(asJson.references.total).toBe(1)
    expect(asJson.references.items[0]).toMatchObject({ kind: 'page', path: '/Home/Visit us' })
    expect(ok('content', 'show', '/Home/Visit us', '--references').out).toContain(
      'Nothing uses it.',
    )
    expect(shown('/Home')).not.toHaveProperty('references')
  }, 30_000)

  test('refused, with nothing made: a place the type is not allowed, a bad value', () => {
    const refused = ERROR_KINDS.refused.exitCode
    // A name taken is not: it would be made under a free one.
    const beside = ok('content', 'new', '/Home/Visit us', '--type', 'contentPage', '--dry-run')
    expect(beside.out).toContain('would make  /Home/Visit us (1)')
    const placed = cli('content', 'new', '/Home/Aside', '--type', 'note')
    expect(placed.code).toBe(refused)
    expect(placed.out).toContain('--allow-child note')
    // The rule every page made or moved meets, said as the API says it.
    expect(placed.out).toContain(`isn't allowed under "Home"`)
    const bad = cli(
      'content',
      'new',
      '/Home/Gone',
      '--type',
      'contentPage',
      '--set',
      'related=/Nowhere',
    )
    expect(bad.code).toBe(refused)
    expect(bad.out).toContain('"/Nowhere" is not a page')
    expect(
      cli('content', 'new', '/Home/Gone', '--type', 'contentPage', '--set', 'nope=1').code,
    ).toBe(refused)
    const found = JSON.parse(ok('content', 'find', '-o', 'json').out) as { total: number }
    expect(found.total).toBe(2)
  }, 30_000)

  test('values changed and taken away, and the name; a dry run changes nothing', () => {
    ok('content', 'update', '/Home', '--set', 'title=Hello', '--unset', 'featured')
    expect(valueIn('/Home', 'title')).toBe('Hello')
    expect(valueIn('/Home', 'featured')).toBeUndefined()
    ok('content', 'update', '/Home', '--set', 'title=Not this', '--dry-run')
    expect(valueIn('/Home', 'title')).toBe('Hello')
    const draft = cli('content', 'update', '/Home', '--set', 'body=x', '--culture', 'fr-FR')
    expect(draft.code).toBe(ERROR_KINDS.refused.exitCode)
  }, 30_000)

  test('blocks added, named, changed, moved and taken off, each by its alias or key', () => {
    ok(
      'content',
      'block',
      'add',
      '/Home',
      'blocks',
      '--type',
      'highlight',
      '--alias',
      'sourdough',
      '--set',
      'heading=Sourdough',
    )
    const rye = JSON.parse(
      ok(
        'content',
        'block',
        'add',
        '/Home',
        'blocks',
        '--type',
        'highlight',
        '--first',
        '-o',
        'json',
      ).out,
    ) as { block: { key: string } }
    expect(blocksOf('/Home').map((b) => b.alias ?? b.key)).toEqual([rye.block.key, 'sourdough'])

    ok(
      'content',
      'block',
      'update',
      '/Home',
      'blocks',
      rye.block.key,
      '--alias',
      'rye',
      '--set',
      'heading=Rye',
    )
    ok('content', 'block', 'move', '/Home', 'blocks', 'rye', '--after', 'sourdough')
    ok('content', 'block', 'update', '/Home', 'blocks', 'Sourdough', '--set', 'detail=Three days.')
    expect(blocksOf('/Home')).toEqual([
      {
        type: 'highlight',
        alias: 'sourdough',
        key: expect.any(String),
        values: { heading: 'Sourdough', detail: 'Three days.' },
      },
      { type: 'highlight', alias: 'rye', key: rye.block.key, values: { heading: 'Rye' } },
    ])

    ok('content', 'block', 'remove', '/Home', 'blocks', 'rye')
    expect(blocksOf('/Home').map((b) => b.alias)).toEqual(['sourdough'])
  }, 30_000)

  test('a block refused: an alias another block has, a type the list does not offer, one not there', () => {
    const add = (...more: string[]) =>
      cli('content', 'block', 'add', '/Home', 'blocks', '--type', 'highlight', ...more)
    expect(add('--alias', 'SOURDOUGH').code).toBe(ERROR_KINDS.refused.exitCode)
    expect(add('--alias', '2nd').code).toBe(ERROR_KINDS.usage.exitCode)
    expect(cli('content', 'block', 'add', '/Home', 'blocks', '--type', 'contentPage').code).toBe(
      ERROR_KINDS.refused.exitCode,
    )
    expect(cli('content', 'block', 'remove', '/Home', 'blocks', 'nothing').code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    expect(cli('content', 'block', 'add', '/Home', 'title', '--type', 'highlight').code).toBe(
      ERROR_KINDS.refused.exitCode,
    )
  }, 30_000)

  test('blocks added, changed, moved and taken off in a workspace, the site keeping its own (story 627)', () => {
    ok('workspace', 'open', 'Rolls')
    const block = (...args: string[]) =>
      JSON.parse(
        ok('content', 'block', ...args, '--workspace', 'Rolls', '-o', 'json').out,
      ) as Record<string, unknown>
    const added = block('add', '/Home', 'blocks', '--type', 'highlight', '--alias', 'roll')
    expect(added.workspace).toBe('Rolls')
    block('update', '/Home', 'blocks', 'roll', '--set', 'heading=Rolls')
    block('move', '/Home', 'blocks', 'roll', '--first')
    block('remove', '/Home', 'blocks', 'sourdough')
    const there = JSON.parse(
      ok('content', 'show', '/Home', '--workspace', 'Rolls', '-o', 'json').out,
    ) as Shown
    expect(there.values.find((v) => v.property === 'blocks')?.value).toEqual([
      expect.objectContaining({ alias: 'roll', values: { heading: 'Rolls' } }),
    ])
    expect(blocksOf('/Home').map((b) => b.alias)).toEqual(['sourdough'])
    ok('workspace', 'discard', 'Rolls', '--yes')
  }, 60_000)

  test('exported as a content file, aliases and all, and read back the same', () => {
    ok('content', 'publish', '/Home')
    ok('content', 'export', '--root', '/Home')
    const file = readFileSync(join(site, 'content/pages/home.ts'), 'utf8')
    expect(file).toContain("alias: 'sourdough'")
    expect(file).not.toMatch(/^ {2}key: /m)
    ok('content', 'block', 'update', '/Home', 'blocks', 'sourdough', '--set', 'heading=Changed')
    // Changed here since: what the file puts in its place is named, and nothing is live yet.
    const waits = command(['site', 'apply'], { cwd: site, env: env() })
    expect(waits.code, waits.err).toBe(0)
    expect(waits.out + waits.err).toContain('"Home" has the bundle\'s')
    expect(blocksOf('/Home')[0]?.values).toMatchObject({ heading: 'Changed' })
    const id = /changes publish ([\w-]+)/.exec(waits.out)?.[1] as string
    ok('changes', 'publish', id, '--yes')
    expect(blocksOf('/Home')[0]).toMatchObject({
      alias: 'sourdough',
      values: { heading: 'Sourdough' },
    })
  }, 30_000)

  test('published, the page renders, its view picking its block out by alias', async () => {
    ok('content', 'publish', '/Home')
    const server = await bootServer({
      keepDatabase: true,
      config: {
        dialect: 'sqlite',
        sqliteFile: join(site, 'site.sqlite'),
        siteDir: site,
        schemaDir: join(site, 'schema'),
        componentsDir: join(site, 'components'),
        development: true,
      },
    })
    try {
      const html = await (await server.fetch(new Request(`${ORIGIN}/`))).text()
      expect(html).toContain('<h1>Hello</h1>')
      expect(html).toContain('<p>Sourdough</p>')
    } finally {
      await server.close()
    }
  }, 30_000)

  test('a schedule shown, and cleared all or in part, here and below (story 591)', async () => {
    const AT = '2030-01-01T09:00:00.000Z'
    const UNTIL = '2030-02-01T09:00:00.000Z'
    type Schedule = Array<{
      culture: string | null
      publishAt: string | null
      unpublishAt: string | null
    }>
    const scheduleOf = (page: string) =>
      (JSON.parse(ok('content', 'show', page, '-o', 'json').out) as { schedule: Schedule }).schedule
    const unschedule = (...args: string[]) =>
      JSON.parse(ok('content', 'unschedule', ...args, '-o', 'json').out) as {
        pages: Array<{ name: string; cleared: Schedule }>
        scheduledInMain: unknown[]
        changed: boolean
        workspace: string | null
      }
    ok('content', 'new', '/Home/Offers', '--type', 'contentPage')
    const { key } = shown('/Home/Offers')
    const schedule = (at: string, until?: string) =>
      withDb((db) => timesInMain(db, key, { at, until }))
    expect(scheduleOf('/Home/Offers')).toEqual([])
    await schedule(AT, UNTIL)
    expect(scheduleOf('/Home/Offers')).toEqual([
      { culture: null, publishAt: AT, unpublishAt: UNTIL },
    ])
    expect(ok('content', 'show', '/Home/Offers').out).toContain(
      `scheduled  publish ${AT}  unpublish ${UNTIL}`,
    )

    const dry = unschedule('/Home/Offers', '--only', 'publish', '--dry-run')
    expect(dry).toEqual({
      pages: [
        {
          key: expect.any(String),
          name: 'Offers',
          cleared: [{ culture: null, publishAt: AT, unpublishAt: null }],
        } as never,
      ],
      scheduledInMain: [],
      changed: false,
      workspace: null,
    })
    expect(scheduleOf('/Home/Offers')).toHaveLength(1)
    expect(unschedule('/Home/Offers', '--only', 'publish').changed).toBe(true)
    expect(scheduleOf('/Home/Offers')).toEqual([
      { culture: null, publishAt: null, unpublishAt: UNTIL },
    ])
    expect(unschedule('/Home/Offers', '--only', 'publish')).toEqual({
      pages: [],
      scheduledInMain: [],
      changed: false,
      workspace: null,
    })
    expect(ok('content', 'unschedule', '/Home/Offers', '--only', 'publish').out).toContain(
      'Nothing was scheduled.',
    )

    // From the page above, with --descendants, both times.
    await schedule(AT, UNTIL)
    expect(unschedule('/Home').pages).toEqual([])
    const below = unschedule('/Home', '--descendants')
    expect(below.pages.map((p) => p.name)).toEqual(['Offers'])
    expect(below.pages[0]?.cleared).toEqual([{ culture: null, publishAt: AT, unpublishAt: UNTIL }])
    expect(scheduleOf('/Home/Offers')).toEqual([])
    expect(shown('/Home/Offers').variants[0]?.state).toBe('Published')

    expect(cli('content', 'unschedule', '/Nowhere').code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(cli('content', 'unschedule', '/Home', '--only', 'soon').code).toBe(
      ERROR_KINDS.usage.exitCode,
    )
    await schedule(AT)
  }, 60_000)

  test('content show --profile: the page from a hosted site, as content show gives it here', async () => {
    const server = await bootServer({
      keepDatabase: true,
      config: {
        dialect: 'sqlite',
        sqliteFile: join(site, 'site.sqlite'),
        siteDir: site,
        schemaDir: join(site, 'schema'),
        componentsDir: join(site, 'components'),
        development: true,
        secretKey: 'a-test-secret-key-that-is-long-enough-to-use',
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          oidcIssuers: [],
        },
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => server.fetch(request) })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'content-show-hosted-'))
    try {
      const h = await signIn(server, ADMIN)
      const { token } = (await (
        await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'show' })
      ).json()) as { token: string }
      writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
      // Spawned, not spawnSync: the site answering it runs in this process.
      const hosted = async (...args: string[]) => {
        return commandBesideLive([...args, '--profile', 'prod'], {
          cwd: dir,
          env: {
            ...process.env,
            CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
            CROMBOLO_TOKEN: token,
          },
        })
      }
      const there = await hosted('content', 'show', '/Home', '--references', '-o', 'json')
      expect(there.code, there.err).toBe(0)
      const remote = JSON.parse(there.out) as Shown & { references: { total: number } }
      const local = JSON.parse(ok('content', 'show', '/Home', '--references', '-o', 'json').out)
      expect(remote).toEqual(local)
      expect(remote.references.total).toBe(1)
      const text = await hosted('content', 'show', '/Home/Visit us')
      expect(text.code, text.err).toBe(0)
      expect(text.out).toContain('/Home/Visit us  (Page, contentPage)')
      expect((await hosted('content', 'show', '/Nowhere')).code).toBe(
        ERROR_KINDS.not_found.exitCode,
      )
      expect((await hosted('content', 'show', 'library:/Menus/Footer')).code).toBe(
        ERROR_KINDS.refused.exitCode,
      )
      // Story 591: the schedule as here, and cleared there (story 831).
      const offers = await hosted('content', 'show', '/Home/Offers', '-o', 'json')
      expect(offers.code, offers.err).toBe(0)
      expect(JSON.parse(offers.out).schedule).toEqual([
        { culture: null, publishAt: '2030-01-01T09:00:00.000Z', unpublishAt: null },
      ])
      const clear = await hosted('content', 'unschedule', '/Home/Offers')
      expect(clear.code, clear.err).toBe(0)
      const cleared = await hosted('content', 'show', '/Home/Offers', '-o', 'json')
      expect(JSON.parse(cleared.out).schedule).toEqual([])
    } finally {
      await listening.stop(true)
      await server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)

  test('a content file whose blocks share an alias is refused', () => {
    writeFileSync(
      join(site, 'content/pages/twice.ts'),
      `import { page } from '@crombolo/crombolo/content'
import { highlight } from '../../components/content-types/highlight.type.ts'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  values: {
    blocks: [
      { type: highlight, alias: 'a', values: { heading: '1' } },
      { type: highlight, alias: 'A', values: { heading: '2' } },
    ],
  },
})
`,
    )
    const run = cli('site', 'apply')
    expect(run.code).not.toBe(0)
    expect(run.out).toContain('two blocks are called "A"')
    rmSync(join(site, 'content/pages/twice.ts'))
  }, 30_000)
})
