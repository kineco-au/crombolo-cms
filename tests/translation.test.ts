/**
 * Story 585: pages and dictionary items sent for translation, as the Translations screen and
 * the command line have them: what is behind, the jobs, their files, the workspace what comes
 * back is reviewed in, and what its merge records. Nothing reaches Shared before that merge.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, TranslationRepository, UserGroupRepository } from '@crombolo/data'
import type { JobDetail, JobView, PageTranslations, Sent } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api`
const JOBS = `${API}/translation/jobs`
const CARD = 'c1000000-0000-4000-8000-000000000001'

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/data-types/cards.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { cardBlock } from '../content-types/cardBlock.type.ts'

export const cards = dataType({
  name: 'Cards',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: cardBlock }],
})
`,
  'components/content-types/cardBlock.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const cardBlock = blockType({
  name: 'Card',
  variesByCulture: true,
  properties: { heading: { type: textstring, name: 'Heading', variesByCulture: true } },
})
`,
  'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { cards } from '../data-types/cards.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    summary: { type: textstring, name: 'Summary', variesByCulture: true },
    code: { type: textstring, name: 'Code' },
    cards: { type: cards, name: 'Cards' },
  },
})
`,
  'components/content-types/contentPage.tsx': 'export default () => <main />\n',
}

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

/** A file as a translator gives it back: each text in capitals, marked with its language. */
const translated = (file: string, mark: string, change = (text: string) => text.toUpperCase()) =>
  file.replace(
    /<source[^>]*>([\s\S]*?)<\/source>/g,
    (source, text: string) => `${source}<target>${mark} ${change(text)}</target>`,
  )

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'translation-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const typeKey = (await types.byAlias('contentPage'))?.key as string
  const cardKey = (await types.byAlias('cardBlock'))?.key as string
  const send = (method: string, path: string, body?: unknown, workspace?: string, by = h) =>
    by.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async <T>(answer: Promise<Response>): Promise<T> => {
    const response = await answer
    expect(response.status, await response.clone().text()).toBeLessThan(300)
    const text = await response.text()
    return (text ? JSON.parse(text) : undefined) as T
  }
  const says = async (status: number, answer: Promise<Response>): Promise<string> => {
    const response = await answer
    const text = await response.text()
    expect(response.status, text).toBe(status)
    return (JSON.parse(text) as { message: string }).message
  }
  const languages =
    config.contentEditing === 'locked'
      ? []
      : [
          ['fr-FR', 'French'],
          ['de-DE', 'German'],
        ]
  for (const [isoCode, name] of languages)
    await ok(
      send('POST', `${V1}/language`, {
        isoCode,
        name,
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )

  const cards = (heading: string) => ({
    layout: { 'Umbraco.BlockList': [{ contentKey: CARD }] },
    contentData: [
      {
        key: CARD,
        contentTypeKey: cardKey,
        values: [{ alias: 'heading', culture: 'en-US', segment: null, value: heading }],
      },
    ],
    settingsData: [],
    expose: [{ contentKey: CARD, culture: 'en-US', segment: null }],
  })
  const value = (alias: string, text: unknown, culture: string | null = 'en-US') => ({
    alias,
    culture,
    segment: null,
    value: text,
  })
  const page = async (name: string, title: string, parent?: string) => {
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: parent ? { id: parent } : null,
      values: [
        value('title', title),
        value('summary', 'A summary'),
        value('code', 'C1', null),
        value('cards', cards('Sail'), null),
      ],
      variants: [{ culture: 'en-US', segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  interface Read {
    values: Array<{ alias: string; culture: string | null; segment: null; value: unknown }>
    variants: Array<{ culture: string | null; segment: null; name: string }>
  }
  const read = (key: string, workspace?: string) =>
    ok<Read>(send('GET', `${V1}/document/${key}`, undefined, workspace))
  const text = async (key: string, alias: string, culture: string, workspace?: string) =>
    (await read(key, workspace)).values.find((v) => v.alias === alias && v.culture === culture)
      ?.value
  const heading = async (key: string, culture: string, workspace?: string) => {
    const held = (await read(key, workspace)).values.find((v) => v.alias === 'cards')?.value
    return (held as ReturnType<typeof cards>).contentData[0]?.values.find(
      (v) => v.culture === culture,
    )?.value
  }
  /** One value of a page changed, the rest sent as they are. */
  const edit = async (
    key: string,
    alias: string,
    next: unknown,
    culture = 'en-US',
    workspace?: string,
  ) => {
    const now = await read(key, workspace)
    const others = now.values.filter((v) => v.alias !== alias || v.culture !== culture)
    await ok(
      send(
        'PUT',
        `${V1}/document/${key}`,
        {
          values: [...others, value(alias, next, culture)].map(
            ({ alias, culture, segment, value }) => ({ alias, culture, segment, value }),
          ),
          variants: now.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
          template: null,
        },
        workspace,
      ),
    )
  }
  const status = async (key: string, language = 'fr-FR') => {
    const found = await ok<PageTranslations>(send('GET', `${API}/translation/page?page=${key}`))
    const one = found.languages.find((l) => l.language === language)
    return { ...one, behind: one?.behind.map((b) => `${b.label} ${b.change}`) }
  }
  const order = (body: Record<string, unknown>) => ok<Sent>(send('POST', JOBS, body))
  const job = async (body: Record<string, unknown>) => (await order(body)).jobs[0] as JobView
  const file = async (id: string) => {
    const response = await send('GET', `${JOBS}/${id}/file`)
    expect(response.status).toBe(200)
    return response.text()
  }
  const give = (id: string, text: string, by = h) =>
    send('POST', `${JOBS}/${id}/file`, { file: text }, undefined, by)
  const back = async (id: string, mark: string) =>
    ok<JobDetail>(give(id, translated(await file(id), mark)))
  const show = (id: string) => ok<JobDetail>(send('GET', `${JOBS}/${id}`))
  const merge = (workspace: string, body: object = {}) =>
    send('POST', `${API}/workspaces/${workspace}/merge`, body)
  return {
    ...{ h, send, ok, says, page, read, text, heading, edit, status },
    ...{ order, job, file, give, back, show, merge },
  }
}

describe(`a page sent for translation (${dialectUnderTest})`, () => {
  test('out as a file, back into a workspace, and up to date once that is merged', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    expect(await s.status(key)).toMatchObject({ state: 'none', exists: false, job: null })

    const job = await s.job({ pages: [key], to: ['fr-FR'] })
    expect(job).toMatchObject({ state: 'sent', language: 'fr-FR', name: 'Ferries, French' })
    expect((await s.status(key)).job?.id).toBe(job.id)
    const file = await s.file(job.id)
    for (const word of ['Harbour', 'A summary', 'Sail', 'Ferries']) expect(file).toContain(word)
    expect(file).not.toContain('C1')

    const came = await s.back(job.id, 'FR')
    expect(came).toMatchObject({
      state: 'review',
      items: [{ texts: 4, returned: 4, problems: [] }],
    })
    const workspace = came.workspace?.key as string
    expect(await s.text(key, 'title', 'fr-FR', workspace)).toBe('FR HARBOUR')
    expect(await s.heading(key, 'fr-FR', workspace)).toBe('FR SAIL')
    expect(await s.text(key, 'title', 'fr-FR')).toBeUndefined()
    expect((await s.status(key)).state).toBe('none')

    // Corrected in review, as in any workspace.
    await s.edit(key, 'summary', 'Un résumé', 'fr-FR', workspace)
    await s.ok(s.merge(workspace))
    expect(await s.text(key, 'title', 'fr-FR')).toBe('FR HARBOUR')
    expect(await s.text(key, 'summary', 'fr-FR')).toBe('Un résumé')
    expect(await s.text(key, 'title', 'en-US')).toBe('Harbour')
    expect(await s.show(job.id)).toMatchObject({ state: 'done' })
    expect(await s.status(key)).toMatchObject({ state: 'current', exists: true, job: null })

    // Later, only what changed goes, and the rest stays as it was corrected.
    await s.edit(key, 'title', 'Harbour ferries')
    expect(await s.status(key)).toMatchObject({ state: 'behind', behind: ['Title changed'] })
    const again = await s.job({ pages: [key], to: ['fr-FR'] })
    const second = await s.back(again.id, 'FR')
    expect(second.items).toMatchObject([{ texts: 1, returned: 1 }])
    await s.ok(s.merge(second.workspace?.key as string))
    expect(await s.text(key, 'title', 'fr-FR')).toBe('FR HARBOUR FERRIES')
    expect(await s.text(key, 'summary', 'fr-FR')).toBe('Un résumé')
    expect(await s.says(409, s.send('POST', JOBS, { pages: [key], to: ['fr-FR'] }))).toContain(
      'It is up to date.',
    )
    const whole = await s.job({ pages: [key], to: ['fr-FR'], all: true })
    expect((await s.show(whole.id)).items[0]?.texts).toBe(4)
  }, 60_000)

  test('two languages make two jobs, merged one after the other', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    const { jobs } = await s.order({ pages: [key], to: ['fr-FR', 'de-DE'] })
    expect(jobs.map((j) => j.language)).toEqual(['fr-FR', 'de-DE'])
    const [fr, de] = [
      await s.back(jobs[0]?.id as string, 'FR'),
      await s.back(jobs[1]?.id as string, 'DE'),
    ]
    await s.ok(s.merge(fr?.workspace?.key as string))
    await s.ok(s.merge(de?.workspace?.key as string))
    expect(await s.heading(key, 'fr-FR')).toBe('FR SAIL')
    expect(await s.heading(key, 'de-DE')).toBe('DE SAIL')
    expect(await s.heading(key, 'en-US')).toBe('Sail')
    expect((await s.status(key, 'fr-FR')).state).toBe('current')
    expect((await s.status(key, 'de-DE')).state).toBe('current')
  }, 60_000)

  test('a job found by its page and language, and a file by the job it names (story 640)', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    const find = (language: string, page = '/Ferries') =>
      s.send('GET', `${API}/translation/job?page=${encodeURIComponent(page)}&language=${language}`)
    expect(await s.says(404, find('fr-FR'))).toBe(
      'There is no open translation job for "Ferries" in French.',
    )
    expect(await s.says(400, find('xx-XX'))).toContain('There is no language "xx-XX"')
    expect(await s.says(404, find('fr-FR', '/Nowhere'))).toContain('There is no page')

    const job = await s.job({ pages: [key], to: ['fr-FR', 'de-DE'] })
    expect((await s.ok<JobDetail>(find('fr-FR'))).id).toBe(job.id)
    expect((await s.ok<JobDetail>(find('FR-fr', key))).id).toBe(job.id)

    const file = translated(await s.file(job.id), 'FR')
    const take = (text: string) => s.send('POST', `${API}/translation/file`, { file: text })
    expect(await s.says(400, take('not xml'))).toContain('could not be read')
    expect(await s.says(400, take(file.replaceAll(`crombolo:${job.id}/`, 'elsewhere/')))).toBe(
      'The file does not say which job it is for: name the job.',
    )
    const came = await s.ok<JobDetail>(take(file))
    expect(came).toMatchObject({ id: job.id, state: 'review' })
    expect((await s.ok<JobDetail>(find('fr-FR'))).id).toBe(job.id)
    await s.ok(s.merge(came.workspace?.key as string))
    expect(await s.says(409, take(file))).toBe('The file is for "Ferries, French", which is done.')
    expect(await s.says(404, find('fr-FR'))).toContain('There is no open translation job')

    // Two open jobs for one page and language are not made by sending, but are named if found.
    const store = new TranslationRepository(s.h.server.db)
    const twin = () =>
      store.create(
        { name: 'Twin', sourceLanguage: 'en-US', language: 'fr-FR', sentBy: job.sentBy },
        [{ kind: 'page', key, name: 'Ferries', units: [] }],
      )
    const [a, b] = [await twin(), await twin()]
    const two = await s.says(409, find('fr-FR'))
    expect(two).toContain(a.id)
    expect(two).toContain(b.id)
    expect(two).toContain('Name one by its id.')
  }, 60_000)

  test('a source changed since it was sent is flagged, and stays behind after the merge', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    const job = await s.job({ pages: [key], to: ['fr-FR'] })
    expect((await s.show(job.id)).items[0]?.sourceChanged).toBe(false)
    await s.edit(key, 'title', 'Harbour ferries')
    expect((await s.show(job.id)).items[0]?.sourceChanged).toBe(true)
    expect((await s.status(key)).job?.sourceChanged).toBe(true)
    const came = await s.back(job.id, 'FR')
    expect(came.items[0]).toMatchObject({ sourceChanged: true, returned: 4 })
    await s.ok(s.merge(came.workspace?.key as string))
    expect(await s.status(key)).toMatchObject({ state: 'behind', behind: ['Title changed'] })
  }, 60_000)

  test('a branch goes as one job, and what cannot go is named', async () => {
    const s = await site()
    const top = await s.page('News', 'News')
    await s.page('One', 'One', top)
    const two = await s.page('Two', 'Two', top)
    await s.job({ pages: [two], to: ['fr-FR'] })
    const sent = await s.order({ pages: [top], descendants: true, to: ['fr-FR'], name: 'News' })
    expect(sent.jobs[0]?.items.map((i) => i.name)).toEqual(['News', 'One'])
    expect(sent.skipped).toEqual([
      { name: 'Two', language: 'fr-FR', says: 'It is already out, in "Two, French".' },
    ])
    const listed = await s.ok<{ items: JobView[] }>(s.send('GET', JOBS))
    expect(listed.items).toHaveLength(2)
  }, 60_000)

  test('what does not fit is reported and the rest kept; a useless file changes nothing', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    const job = await s.job({ pages: [key], to: ['fr-FR'] })
    const file = await s.file(job.id)
    const workspaces = () =>
      s.ok<{ items: unknown[] }>(s.send('GET', `${API}/workspaces`)).then((w) => w.items.length)
    const before = await workspaces()
    expect(await s.says(400, s.give(job.id, file))).toContain('no translated text')
    expect(await s.says(400, s.give(job.id, 'not xml'))).toContain('could not be read')
    expect(await workspaces()).toBe(before)

    const other = await s.page('Other', 'Other')
    const second = await s.job({ pages: [other], to: ['fr-FR'] })
    expect(await s.says(400, s.give(second.id, translated(file, 'FR')))).toContain('another job')

    // The card goes after the job was sent.
    const now = await s.read(key)
    const value = now.values.find((v) => v.alias === 'cards')?.value as object
    await s.ok(
      s.send('PUT', `${V1}/document/${key}`, {
        values: now.values.map(({ alias, culture, segment, value: v }) => ({
          alias,
          culture,
          segment,
          value:
            alias === 'cards'
              ? { ...value, layout: { 'Umbraco.BlockList': [] }, contentData: [], expose: [] }
              : v,
        })),
        variants: now.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
        template: null,
      }),
    )
    const came = await s.back(job.id, 'FR')
    expect(came.items[0]?.returned).toBe(3)
    expect(came.items[0]?.problems).toEqual([
      { label: expect.stringContaining('Heading'), says: 'It is no longer on the page.' },
    ])
    expect(await s.says(409, s.give(job.id, translated(file, 'FR')))).toContain(
      'already in a workspace',
    )

    // Discarded, the job waits again.
    await s.ok(s.send('DELETE', `${API}/workspaces/${came.workspace?.key}`))
    expect(await s.show(job.id)).toMatchObject({ state: 'sent', workspace: null })
    expect(await s.ok<JobDetail>(s.send('POST', `${JOBS}/${job.id}/cancel`))).toMatchObject({
      state: 'cancelled',
    })
    expect(await s.says(409, s.give(job.id, translated(file, 'FR')))).toContain('already closed')
    expect((await s.status(key)).job).toBeNull()
  }, 60_000)

  test('a language made by hand is marked up to date, and shows later changes', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    const mark = () =>
      s.send('POST', `${API}/translation/page/mark`, { page: key, language: 'fr-FR' })
    expect(await s.says(409, mark())).toContain('not in French yet')
    const now = await s.read(key)
    await s.ok(
      s.send('PUT', `${V1}/document/${key}`, {
        values: now.values.map(({ alias, culture, segment, value }) => ({
          ...{ alias, culture, segment, value },
        })),
        variants: [
          { culture: 'en-US', segment: null, name: 'Ferries' },
          { culture: 'fr-FR', segment: null, name: 'Les ferries' },
        ],
        template: null,
      }),
    )
    expect(await s.status(key)).toMatchObject({ state: 'none', exists: true })
    await s.ok(mark())
    expect((await s.status(key)).state).toBe('current')
    await s.edit(key, 'summary', 'Another')
    expect((await s.status(key)).behind).toEqual(['Summary changed'])
  }, 60_000)

  test('only who works in the language sends into it or opens its jobs', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    const groups = new UserGroupRepository(s.h.server.db)
    const writer = await groups.byAlias('writer')
    if (!writer) throw new Error('no writer group')
    const english = (
      await s.ok<{ items: Array<{ isoCode: string; id?: number }> }>(
        s.send('GET', `${V1}/language`),
      )
    ).items.find((l) => l.isoCode === 'en-US')
    expect(english).toBeDefined()
    await groups.save({ ...writer, hasAccessToAllLanguages: false, languages: ['en-US'] })
    const sam = await signInAsGroup(s.h, 'writer', 'sam@example.com')
    const ask = { pages: [key], to: ['fr-FR'] }
    expect(await s.says(403, s.send('POST', JOBS, ask, undefined, sam))).toContain('French')
    const job = await s.job(ask)
    expect(
      (await s.ok<{ items: JobView[] }>(s.send('GET', JOBS, undefined, undefined, sam))).items,
    ).toEqual([])
    await s.says(404, s.send('GET', `${JOBS}/${job.id}`, undefined, undefined, sam))
    await s.says(404, s.give(job.id, 'x', sam))
    await s.says(403, s.send('POST', JOBS, { dictionary: ['x'], to: ['fr-FR'] }, undefined, sam))
  }, 60_000)

  test('is refused without workspaces, and where content is locked', async () => {
    const off = await site({ workspaces: false })
    const key = await off.page('Ferries', 'Harbour')
    expect(await off.says(409, off.send('POST', JOBS, { pages: [key], to: ['fr-FR'] }))).toContain(
      'needs workspaces',
    )
    const found = await off.ok<PageTranslations>(
      off.send('GET', `${API}/translation/page?page=${key}`),
    )
    expect(found.maySend).toBe(false)
    const locked = await site({ contentEditing: 'locked' })
    const refused = await locked.send('POST', JOBS, { allDictionary: true, to: ['fr-FR'] })
    expect(refused.status).toBe(409)
  }, 60_000)
})

describe(`dictionary items sent for translation (${dialectUnderTest})`, () => {
  test('come back into the workspace’s dictionary, corrected there, and merge by language', async () => {
    const s = await site()
    const words = (id: string, texts: Record<string, string>) => ({
      id,
      name: 'greeting',
      parent: null,
      translations: Object.entries(texts).map(([isoCode, translation]) => ({
        isoCode,
        translation,
      })),
    })
    const id = crypto.randomUUID()
    await s.ok(s.send('POST', `${V1}/dictionary`, words(id, { 'en-US': 'Hello' })))
    const said = async (workspace?: string) =>
      Object.fromEntries(
        (
          await s.ok<{ translations: Array<{ isoCode: string; translation: string }> }>(
            s.send('GET', `${V1}/dictionary/${id}`, undefined, workspace),
          )
        ).translations.map((t) => [t.isoCode, t.translation]),
      )
    const { jobs } = await s.order({ dictionary: ['greeting'], to: ['fr-FR', 'de-DE'] })
    const fr = await s.back(jobs[0]?.id as string, 'FR')
    const de = await s.back(jobs[1]?.id as string, 'DE')
    const review = fr.workspace?.key as string
    expect((await said(review))['fr-FR']).toBe('FR HELLO')
    expect((await said())['fr-FR']).toBeFalsy()

    await s.ok(
      s.send(
        'PUT',
        `${V1}/dictionary/${id}`,
        words(id, { 'en-US': 'Hello', 'fr-FR': 'Bonjour' }),
        review,
      ),
    )
    await s.ok(s.merge(review))
    await s.ok(s.merge(de.workspace?.key as string))
    expect(await said()).toMatchObject({
      'en-US': 'Hello',
      'fr-FR': 'Bonjour',
      'de-DE': 'DE HELLO',
    })
    expect(
      await s.says(409, s.send('POST', JOBS, { dictionary: ['greeting'], to: ['fr-FR'] })),
    ).toContain('It is up to date.')
  }, 60_000)
})

describe(`translation on a hosted site, with --profile (${dialectUnderTest})`, () => {
  test('each command answers and refuses as it does in the site’s folder', async () => {
    const s = await site({
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'all',
      },
    })
    const key = await s.page('Ferries', 'Harbour')
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'translation-hosted-'))
    dirs.push(dir)
    try {
      writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
      const { token } = await s.ok<{ token: string }>(
        s.send('POST', `${API}/cli-tokens`, { name: 'translation' }),
      )
      const run = async (...args: string[]) => {
        const proc = Bun.spawn(
          [
            ...['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), 'translation', ...args],
            ...['--profile', 'prod', '-o', 'json'],
          ],
          {
            cwd: dir,
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
            env: {
              ...(process.env as Record<string, string>),
              CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
              CROMBOLO_TOKEN: token,
            },
          },
        )
        const [out, err, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        return { out, err, code }
      }
      const json = async (...args: string[]) => {
        const ran = await run(...args)
        expect(ran.code, ran.err).toBe(0)
        return JSON.parse(ran.out)
      }
      const { jobs } = await json('send', key, '--to', 'fr-FR', '--to', 'de-DE')
      const [fr, de] = jobs.map((j: JobView) => j.id)
      expect((await json('list', '--open')).jobs).toHaveLength(2)
      expect((await json('show', fr)).job.items[0].texts).toBe(4)
      expect((await json('cancel', de)).job.state).toBe('cancelled')
      const file = join(dir, 'fr.xlf')
      await json('export', key, '--to', 'fr-FR', '--out', file)
      writeFileSync(file, translated(readFileSync(file, 'utf8'), 'FR'))
      const { job } = await json('import', file)
      expect(job).toMatchObject({ id: fr, state: 'review', items: [{ returned: 4 }] })
      expect((await json('merge', key, '--to', 'fr-FR', '--yes')).merged).toBe(true)
      const { languages } = await json('status', key)
      expect(languages.find((l: { language: string }) => l.language === 'fr-FR').state).toBe(
        'current',
      )
      expect((await json('mark', key, '--language', 'fr-FR')).source).toBe('en-US')
      const { conflict, not_found } = ERROR_KINDS
      expect((await run('import', fr, file)).code).toBe(conflict.exitCode)
      expect((await run('status', crypto.randomUUID())).code).toBe(not_found.exitCode)
    } finally {
      listening.stop(true)
    }
  }, 120_000)
})
