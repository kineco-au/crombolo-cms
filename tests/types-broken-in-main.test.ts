/**
 * Story 1285: a type that is broken in Main, or has no file there, stops no other type being saved
 * in a workspace or published, is named as it is left out, and is mended by being saved.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { besideBroken, keyedProblems } from '../packages/server/src/definitions-beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const fileOf = (alias: string) => `components/content-types/${alias}.type.ts`
const type = (alias: string, call: string, more = '', imports = '') => ({
  [fileOf(alias)]:
    `import { ${['textstring', call].sort().join(', ')} } from '@crombolo/crombolo/schema'
${imports}
export const ${alias} = ${call}({
  name: '${alias}',${more}
  properties: { ${alias}Words: { type: textstring, name: 'Words' } },
})
`,
})
const ofHero = ['\n  compositions: [hero],', "import { hero } from './hero.type.ts'\n"] as const
const FILES: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  ...type('news', 'pageType', ...ofHero),
  ...type('story', 'pageType'),
  ...type('card', 'blockType'),
  ...type('hero', 'composition'),
  ...type('asked', 'formType'),
}
/** Two that are broken, by alias: one that can't be read, and a form's type of a page. */
const BROKEN: Record<string, string> = {
  hero: 'export const hero = composition({\n',
  asked: type(
    'asked',
    'formType',
    '\n  compositions: [story],',
    "import { story } from './story.type.ts'\n",
  )[fileOf('asked')] as string,
}

async function site(more: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'types-broken-'))
  made.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      ...more,
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const at = (alias: string) => join(root, fileOf(alias))
  const opened = async (name = 'Cards') => {
    const answer = await h.post(WORKSPACES, { name })
    expect(answer.status).toBe(201)
    const { key } = (await answer.json()) as { key: string }
    const send = (method: string, path: string, body?: unknown) =>
      h.call(`${V1}${path}`, {
        method,
        headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    return {
      send,
      make: (alias: string) =>
        send('POST', '/document-type', {
          id: crypto.randomUUID(),
          alias,
          name: alias,
          icon: 'icon-document',
          allowedAsRoot: false,
          variesByCulture: false,
          variesBySegment: false,
          isElement: false,
          containers: [],
          properties: [],
          compositions: [],
          allowedDocumentTypes: [],
          cleanup: { preventCleanup: false },
          allowedTemplates: [],
        }),
      /** A type saved with these changed of it. */
      save: async (id: string, more: Record<string, unknown> = {}) =>
        send('PUT', `/document-type/${id}`, {
          ...((await (await send('GET', `/document-type/${id}`)).json()) as object),
          ...more,
        }),
      publish: async (accepted: string[] = []) => {
        const answer = await h.post(`${WORKSPACES}/${key}/publish`, { accepted })
        return {
          status: answer.status,
          said: (await answer.json()) as { warnings?: string[]; blockers?: string[] },
        }
      },
    }
  }
  const keyOf = async (alias: string) => (await types.byAlias(alias))?.key as string
  const problems = () => loadSchemaDirectory(join(root, 'schema')).problems
  const broken = (alias: string) => writeFiles(root, { [fileOf(alias)]: BROKEN[alias] as string })
  return { h, root, types, at, opened, keyOf, problems, broken }
}

const ok = async (answer: Response | Promise<Response>, status = 201) => {
  const done = await answer
  expect(done.status, await done.clone().text()).toBe(status)
  return done
}
/** What an answer tells the person beside what it was asked. */
const told = (answer: Response) =>
  (JSON.parse(answer.headers.get('umb-notifications') ?? '[]') as Array<{ message: string }>)
    .map(({ message }) => message)
    .join(' ')

describe(`a type broken in Main (${dialectUnderTest}, story 1285)`, () => {
  for (const [alias, what] of [
    ['hero', 'one that can’t be read'],
    ['asked', 'a form’s of a page'],
  ] as const) {
    test(`${what} stops no other being saved or published, and is named`, async () => {
      const s = await site()
      s.broken(alias)
      const cards = await s.opened()
      const saved = await ok(cards.make('elsewhere'))
      expect(told(saved)).toContain(fileOf(alias))
      const { status, said } = await cards.publish()
      expect(status, JSON.stringify(said)).toBe(200)
      expect(said.warnings?.join(' ')).toContain(fileOf(alias))
      expect(existsSync(s.at('elsewhere'))).toBe(true)
      // The broken one is as Main had it, its file as somebody left it.
      expect(readFileSync(s.at(alias), 'utf8')).toBe(BROKEN[alias] as string)
      const row = await s.types.byAlias(alias)
      expect(row?.properties.map((p) => p.alias)).toEqual([`${alias}Words`])
      expect((await s.types.byAlias('news'))?.compositions).toHaveLength(1)
    })

    test(`${what} is mended by being saved in a workspace, and published`, async () => {
      const s = await site()
      s.broken(alias)
      const cards = await s.opened()
      const mended = await ok(cards.save(await s.keyOf(alias), { name: 'Mended' }), 200)
      // One that can't be read is written afresh, without its comments; another is changed in place.
      const afresh = `${fileOf(alias)} couldn’t be read, so it was written again from what you saved.`
      if (alias === 'hero') expect(told(mended)).toContain(afresh)
      else expect(told(mended)).not.toContain('Comments in the file')
      const { status, said } = await cards.publish()
      expect(status, JSON.stringify(said)).toBe(200)
      expect(said.warnings).toBeUndefined()
      expect(s.problems()).toEqual([])
      expect((await s.types.byAlias(alias))?.name).toBe('Mended')
    })

    test(`${what}: a workspace opened before it was mended on disk goes on`, async () => {
      const s = await site()
      const sound = readFileSync(s.at(alias), 'utf8')
      s.broken(alias)
      const cards = await s.opened()
      writeFiles(s.root, { [fileOf(alias)]: sound })
      await ok(cards.make('elsewhere'))
      const { status, said } = await cards.publish()
      expect(status, JSON.stringify(said)).toBe(200)
      expect(readFileSync(s.at(alias), 'utf8')).toBe(sound)
      expect(said.warnings).toBeUndefined()
    })
  }

  test('a type composed of it is saved and published too', async () => {
    const s = await site()
    s.broken('hero')
    const cards = await s.opened()
    await ok(cards.save(await s.keyOf('news'), { name: 'Tidings' }), 200)
    const { status, said } = await cards.publish()
    expect(status, JSON.stringify(said)).toBe(200)
    expect((await s.types.byAlias('news'))?.name).toBe('Tidings')
    expect(readFileSync(s.at('news'), 'utf8')).toContain('compositions: [hero]')
  })

  test('a save that breaks a type is refused beside it, and holds nothing else back', async () => {
    const s = await site()
    s.broken('hero')
    const cards = await s.opened()
    const story = { documentType: { id: await s.keyOf('story') }, compositionType: 'Composition' }
    const refused = await cards.save(await s.keyOf('asked'), { compositions: [story] })
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(await refused.text()).toContain('story')
    await ok(cards.make('elsewhere'))
    expect((await cards.publish()).status).toBe(200)
    expect((await s.types.byAlias('asked'))?.compositions).toEqual([])
  })
})

test('what is taken in beside a type that was broken, and what stops it (story 1285)', () => {
  const root = mkdtempSync(join(process.cwd(), 'output', 'types-beside-'))
  made.push(root)
  const loadedWith = (files: Record<string, string>) => {
    rmSync(join(root, 'components'), { recursive: true, force: true })
    writeFiles(root, { ...FILES, ...files })
    const loaded = loadSchemaDirectory(join(root, 'schema'), {
      componentsDir: join(root, 'components'),
    })
    return { loaded, keyOf: (file: string) => relative(root, file) }
  }
  const stored = loadedWith({}).loaded.set
  const asked = { [fileOf('asked')]: BROKEN.asked as string }
  const was = keyedProblems(loadedWith(asked))
  const beside = (files: Record<string, string>, written: string[]) => {
    const found = besideBroken(loadedWith(files), was, new Set(written.map(fileOf)), stored)
    return {
      stops: [...new Set(found.stops.map(({ file }) => file))],
      left: [...new Set(found.left.map(({ file }) => file))],
      asked: found.loaded.set.contentTypes.find((t) => t.alias === 'asked')?.compositions ?? [],
    }
  }
  const sound = { ...asked, ...type('card', 'blockType') }
  expect(beside(sound, ['card'])).toEqual({ stops: [], left: [fileOf('asked')], asked: [] })
  // One more problem in the broken file, which the change doesn't write.
  const worse = {
    [fileOf('asked')]: (BROKEN.asked as string)
      .replace('[story]', '[story, news]')
      .replace('import { story }', "import { news } from './news.type.ts'\nimport { story }"),
  }
  expect(beside(worse, ['card'])).toMatchObject({ stops: [fileOf('asked')], left: [] })
  const breaks = type(
    'card',
    'formType',
    '\n  compositions: [story],',
    "import { story } from './story.type.ts'\n",
  )
  expect(beside({ ...asked, ...breaks }, ['card'])).toMatchObject({ stops: [fileOf('card')] })
  expect(beside(asked, ['asked'])).toMatchObject({ stops: [fileOf('asked')] })
})

describe(`a type with no file (${dialectUnderTest}, story 1285)`, () => {
  /** `story`, as an earlier release could leave it: used or not, its row and no file. */
  const unfiled = async (used: boolean) => {
    // In development a file deleted while the site runs takes its type with it.
    const s = await site({ development: false })
    if (used) {
      const pages = await s.opened('Pages')
      const story = await s.keyOf('story')
      await ok(pages.save(story, { allowedAsRoot: true }), 200)
      await ok(
        pages.send('POST', '/document', {
          documentType: { id: story },
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name: 'One' }],
        }),
      )
      const live = await pages.publish()
      expect(live.status, JSON.stringify(live.said)).toBe(200)
    }
    rmSync(s.at('story'))
    return s
  }

  for (const used of [true, false])
    test(`${used ? 'in use' : 'that nothing uses'}: another is saved and published, and it stays`, async () => {
      const s = await unfiled(used)
      const key = await s.keyOf('story')
      expect(key).toBeString()
      const cards = await s.opened()
      await ok(cards.make('elsewhere'))
      const { status, said } = await cards.publish()
      expect(status, JSON.stringify(said)).toBe(200)
      expect(await s.keyOf('story')).toBe(key)
      expect(existsSync(s.at('story'))).toBe(false)
    })

  test('it is given its file as it is saved and published', async () => {
    const s = await unfiled(true)
    const cards = await s.opened()
    await ok(cards.save(await s.keyOf('story'), { name: 'Tale' }), 200)
    const { status, said } = await cards.publish()
    expect(status, JSON.stringify(said)).toBe(200)
    expect(readFileSync(s.at('story'), 'utf8')).toContain("name: 'Tale'")
    expect(s.problems()).toEqual([])
  })

  test('one deleted in a workspace is deleted', async () => {
    const s = await unfiled(false)
    const cards = await s.opened()
    await ok(cards.send('DELETE', `/document-type/${await s.keyOf('story')}`), 200)
    const { status, said } = await cards.publish(['type-removed', 'type-retired'])
    expect(status, JSON.stringify(said)).toBe(200)
    expect(await s.types.byAlias('story')).toBeUndefined()
  })
})
