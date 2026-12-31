/**
 * Story 596: words that mean the same in site search: the rules about them, the file they
 * travel in, the API, what the search service is sent and when, and `crombolo synonyms` and
 * `crombolo index`, here and hosted.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SynonymGroup } from '@crombolo/core'
import {
  AuditLog,
  ChangeRepository,
  LanguageRepository,
  SETTINGS_SYNONYMS_FILE,
  SearchSynonymRepository,
  sendSynonyms,
  synonymWord,
} from '@crombolo/data'
import {
  cultureSays,
  foldWord,
  groupFor,
  noSynonyms,
  shown,
  synonymsNotice,
  withWord,
} from '../packages/backoffice-host/plugin/synonyms-model.js'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { databaseFileText, mergeDatabaseFile } from '../packages/server/src/database-files.ts'
import {
  mergeSynonyms,
  readSynonyms,
  writeSynonyms,
} from '../packages/server/src/settings-files.ts'
import { synonymWords } from '../packages/server/src/synonyms.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signedInServer, signInAsGroup } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { memorySearch } from './support/memory-search.ts'
import { commandBesideLive } from './support/published.ts'
import { typesenseStandIn } from './support/typesense.ts'

setDefaultTimeout(60_000)

const API = `${BACKOFFICE}/crombolo/api/synonyms`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const group = (n: number, words: string[], culture: string | null = null): SynonymGroup => ({
  id: id(n),
  words,
  culture,
})
const wordsIn = (text: string | null) => readSynonyms(text).map((g) => g.words)

interface Listed {
  takes: boolean
  answering: boolean
  locked: boolean
  languages: string[]
  items: SynonymGroup[]
}

/** A provider that takes synonyms, and what it was last sent. */
function taking() {
  const memory = memorySearch()
  const sent: Array<{ groups: readonly SynonymGroup[]; cultures: readonly string[] }> = []
  const state = { memory, sent, failing: false }
  memory.site.synonyms = async (groups, cultures) => {
    if (state.failing) throw new Error('no answer')
    sent.push({ groups, cultures })
  }
  memory.site.synonymsDiffer = async (groups) => {
    if (state.failing) throw new Error('no answer')
    const held = new Set((sent.at(-1)?.groups ?? []).map((g) => JSON.stringify(g)))
    return {
      missing: groups.filter((g) => !held.has(JSON.stringify(g))).map((g) => g.id),
      extra: [],
    }
  }
  return state
}

async function site(config: Record<string, unknown> = {}) {
  const provider = taking()
  const h = await signedInServer({
    config: { workspaces: true, search: { site: () => provider.memory.site }, ...config } as never,
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  h.server.jobs.stop()
  const send = (method: string, path = '', body?: unknown, workspace?: string) =>
    h.call(`${API}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  /** A change made in a workspace of its own, then published. */
  const live = (method: string, path = '', body?: unknown) =>
    inMain(h, (main) => send(method, path, body, main.workspace))
  const listed = async (workspace?: string) =>
    (await (await send('GET', '', undefined, workspace)).json()) as Listed
  const added = async (words: string[], workspace?: string) => {
    const made = workspace
      ? await send('POST', '', { words }, workspace)
      : await live('POST', '', { words })
    expect(made.status, await made.clone().text()).toBe(200)
    return (await made.json()) as SynonymGroup
  }
  return { h, provider, send, live, listed, added }
}

describe('the words', () => {
  test('are tidied, not repeated, and refused where they cannot be searched for', () => {
    expect(synonymWords(['  Gift   card ', 'voucher', 'VOUCHER'])).toEqual(['Gift card', 'voucher'])
    expect(synonymWords(['café', 'cafe'])).toContain('two words or more')
    expect(synonymWords(['one'])).toContain('two words or more')
    expect(synonymWords(['one', '!!'])).toContain('no letters or numbers')
    expect(synonymWords(['one', 'x'.repeat(101)])).toContain('100 characters')
    expect(synonymWords(Array.from({ length: 51 }, (_, i) => `word${i}`))).toContain('At most 50')
    expect(synonymWords('one, two')).toContain('a list')
    expect(synonymWords([1, 2])).toContain('a list')
  })
})

describe('the file', () => {
  const base = writeSynonyms([group(1, ['delivery', 'shipping'])])

  test('merges by group', () => {
    const mine = writeSynonyms([group(1, ['delivery', 'shipping']), group(2, ['tour', 'visit'])])
    const theirs = writeSynonyms([group(1, ['delivery', 'shipping', 'postage'])])
    expect(wordsIn(mergeSynonyms(base, mine, theirs)?.text ?? null)).toEqual([
      ['delivery', 'shipping', 'postage'],
      ['tour', 'visit'],
    ])
    expect(
      mergeSynonyms(base, writeSynonyms([group(1, ['delivery', 'courier'])]), theirs),
    ).toBeNull()
  })

  test('a word two sides put in different groups is a conflict, or mine where mine wins', () => {
    const mine = writeSynonyms([group(2, ['gift box', 'voucher'])])
    const theirs = writeSynonyms([group(3, ['gift card', 'Voucher', 'token'])])
    expect(mergeDatabaseFile(SETTINGS_SYNONYMS_FILE, null, mine, theirs)).toBeNull()
    const won = mergeSynonyms(null, mine, theirs, { prefer: 'mine' })
    expect(wordsIn(won?.text ?? null)).toEqual([
      ['gift box', 'voucher'],
      ['gift card', 'token'],
    ])
  })
})

describe(`on a site (${dialectUnderTest})`, () => {
  test('are added, changed and removed, each recorded, and a word is in one group only', async () => {
    const { h, send, live, listed, added } = await site()
    expect(await listed()).toMatchObject({ takes: true, answering: true, locked: false, items: [] })
    const made = await added(['voucher', 'gift card'])
    await added(['delivery', 'shipping'])
    expect((await listed()).items.map((g) => g.words)).toEqual([
      ['delivery', 'shipping'],
      ['voucher', 'gift card'],
    ])

    const { key: other } = (await (await h.post(WORKSPACES, { name: 'Refused' })).json()) as {
      key: string
    }
    const taken = await send('POST', '', { words: ['gift box', 'Voucher'] }, other)
    expect(taken.status).toBe(409)
    expect(await taken.json()).toMatchObject({
      code: 'word-taken',
      title: '“Voucher” is already with gift card.',
    })
    expect((await send('POST', '', { words: ['one'] }, other)).status).toBe(400)
    expect((await send('POST', '', { words: ['a', 'b'], culture: 'xx' }, other)).status).toBe(400)

    const language = (await new LanguageRepository(h.server.db).all())[0]?.isoCode as string
    const saved = await live('PUT', `/${made.id}`, {
      words: ['voucher', 'gift card', 'gift box'],
      culture: language.toUpperCase(),
    })
    expect(await saved.json()).toEqual({
      id: made.id,
      words: ['voucher', 'gift card', 'gift box'],
      culture: language,
    })
    expect((await send('PUT', `/${id(9)}`, { words: ['a', 'b'] }, other)).status).toBe(404)
    expect((await live('DELETE', `/${made.id}`)).status).toBe(200)
    expect((await send('DELETE', `/${made.id}`, undefined, other)).status).toBe(404)
    expect((await listed()).items).toHaveLength(1)
    expect(await new SearchSynonymRepository(h.server.db).all()).toHaveLength(1)

    const { items } = await new AuditLog(h.server.db).page({}, { limit: 50 })
    expect(
      items.filter((e) => e.entityType === 'Synonyms').map((e) => [e.action, e.entityName]),
    ).toEqual([
      ['Remove', 'voucher, gift card, gift box'],
      ['Save', 'voucher, gift card, gift box'],
      ['Add', 'delivery, shipping'],
      ['Add', 'voucher, gift card'],
    ])
    const changes = new ChangeRepository(h.server.db)
    const paths = []
    for (const change of (await changes.list()).items)
      for (const item of await changes.itemsOf(change.id)) paths.push(item.path)
    expect(paths).toContain(SETTINGS_SYNONYMS_FILE)
  })

  test('two added at once are both kept, and the same word twice is refused', async () => {
    const { h, send, listed } = await site()
    const { key } = (await (await h.post(WORKSPACES, { name: 'Tours' })).json()) as { key: string }
    const answers = await Promise.all([
      send('POST', '', { words: ['tour', 'visit'] }, key),
      send('POST', '', { words: ['peated', 'smoky'] }, key),
      send('POST', '', { words: ['tour', 'tasting'] }, key),
    ])
    expect(answers.map((a) => a.status).sort()).toEqual([200, 200, 409])
    expect((await listed(key)).items).toHaveLength(2)
  })

  test('one made in a workspace is held there, sent nowhere, and merged into Main', async () => {
    const { h, provider, listed, added } = await site()
    await added(['delivery', 'shipping'])
    const opened = await h.post(WORKSPACES, { name: 'Gifts' })
    const { key } = (await opened.json()) as { key: string }
    await added(['voucher', 'gift card'], key)
    expect((await listed(key)).items).toHaveLength(2)
    expect((await listed()).items).toHaveLength(1)
    await h.server.jobs.runSearchIndexing()
    expect(provider.sent.at(-1)?.groups).toHaveLength(1)

    const merged = await h.post(`${WORKSPACES}/${key}/publish`, {})
    expect(merged.status, await merged.clone().text()).toBeLessThan(300)
    expect((await listed()).items).toHaveLength(2)
    expect(wordsIn(await databaseFileText(h.server.db, SETTINGS_SYNONYMS_FILE))).toHaveLength(2)
    await h.server.jobs.runSearchIndexing()
    expect(provider.sent.at(-1)?.groups).toHaveLength(2)
  })

  test('a locked site shows them and refuses a change', async () => {
    const { send, listed } = await site({
      contentEditing: 'locked',
      contentEditedAt: 'https://edit.example.test/crombolo',
    })
    expect(await listed()).toMatchObject({ takes: true, locked: true })
    const refused = await send('POST', '', { words: ['a', 'b'] })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ editedAt: 'https://edit.example.test/crombolo' })
  })

  test('a site whose search takes none says so, and only Settings may see them', async () => {
    const { h, send, listed } = await site({ search: {} })
    expect(await listed()).toEqual({ takes: false } as never)
    const { key } = (await (await h.post(WORKSPACES, { name: 'None' })).json()) as { key: string }
    expect(await (await send('POST', '', { words: ['a', 'b'] }, key)).json()).toMatchObject({
      code: 'no-synonyms',
    })
    expect((await send('GET', '/check')).status).toBe(400)
    expect((await send('GET', '/nowhere/else')).status).toBe(404)
    const writer = await signInAsGroup(h, 'writer', 'kit@example.com')
    expect((await writer.call(API)).status).toBe(403)
    expect((await writer.post(API, { words: ['a', 'b'] })).status).toBe(403)
    expect((await h.server.fetch(new Request(`http://localhost${API}`))).status).toBe(401)
  })
})

describe(`what the search service is sent (${dialectUnderTest})`, () => {
  test('all of them as it starts, then only what changed, a language included', async () => {
    const { h, provider, send, added } = await site()
    const { db, jobs } = h.server
    await jobs.runSearchIndexing()
    expect(provider.sent).toHaveLength(1)
    await jobs.runSearchIndexing()
    expect(provider.sent).toHaveLength(1)
    await added(['delivery', 'shipping'])
    expect(await (await send('GET', '/check')).json()).toMatchObject({
      same: false,
      missing: [{ words: ['delivery', 'shipping'] }],
    })
    await jobs.runSearchIndexing()
    expect(provider.sent).toHaveLength(2)
    expect(await (await send('GET', '/check')).json()).toMatchObject({ same: true, missing: [] })

    await new LanguageRepository(db).save({
      isoCode: 'da-DK',
      cultureName: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect(await sendSynonyms(db)).toBe(true)
    expect(provider.sent.at(-1)?.cultures).toContain('da-DK')

    await db.q.deleteFrom('key_value').where('key', '=', 'Crombolo.SynonymsSent').execute()
    expect(await sendSynonyms(db)).toBe(true)
    expect(await sendSynonyms(db)).toBe(false)
    expect(await sendSynonyms(db, { again: true })).toBe(true)
  })

  test('a change while it is down is kept, and sent once it is back', async () => {
    const { h, provider, send, added } = await site()
    const { db } = h.server
    provider.failing = true
    await added(['delivery', 'shipping'])
    await expect(sendSynonyms(db)).rejects.toThrow('no answer')
    expect((await send('GET', '/check')).status).toBe(503)
    provider.failing = false
    expect(await sendSynonyms(db)).toBe(true)
    expect(provider.sent.at(-1)?.groups).toMatchObject([{ words: ['delivery', 'shipping'] }])
  })
})

/** The command line run without blocking this process, which answers it. */
async function run(dir: string, env: Record<string, string>, args: string[]) {
  return commandBesideLive(args, { cwd: dir, env })
}

describe('crombolo synonyms and index', () => {
  test('here: each command, its refusals and exit codes', async () => {
    const standIn = typesenseStandIn()
    const service = Bun.serve({
      port: 0,
      fetch: (request) => standIn.fetch(request).catch(() => new Response(null, { status: 503 })),
    })
    cleanup.push(() => service.stop(true))
    const here: LocalSite = localSite('synonyms-cli')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    const crombolo = (...args: string[]) => run(here.dir, here.env(), args)
    expect((await crombolo('types', 'sync')).code).toBe(0)

    const none = await crombolo('synonyms', 'list')
    expect(none.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(none.err).toContain('does not take synonyms')

    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `import { typesenseSiteSearch } from '@crombolo/typesense'
export default { search: { site: () => typesenseSiteSearch({ url: 'http://localhost:${service.port}', key: '${standIn.key}' }) } }
`,
    )
    const json = async (...args: string[]) => {
      const { out, err, code } = await crombolo(...args, '-o', 'json')
      expect(code, err).toBe(0)
      return JSON.parse(out)
    }
    expect((await json('synonyms', 'list')).items).toEqual([])
    expect(await json('synonyms', 'add', 'delivery', 'gift card')).toMatchObject({
      words: ['delivery', 'gift card'],
      culture: null,
    })
    expect((await crombolo('synonyms', 'add', 'one')).code).toBe(ERROR_KINDS.usage.exitCode)
    const taken = await crombolo('synonyms', 'add', 'Delivery', 'courier')
    expect(taken.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(taken.err).toContain('“Delivery” is already with gift card.')
    expect((await crombolo('synonyms', 'add', 'a', 'b', '--culture', 'xx')).code).toBe(
      ERROR_KINDS.refused.exitCode,
    )

    expect((await crombolo('synonyms', 'update', 'delivery')).code).toBe(ERROR_KINDS.usage.exitCode)
    expect((await crombolo('synonyms', 'update', 'nothing', '--add', 'x')).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    expect((await crombolo('synonyms', 'update', 'delivery', '--take-out', 'nothing')).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    expect(
      await json('synonyms', 'update', 'delivery', '--add', 'shipping', '--take-out', 'gift card'),
    ).toMatchObject({ words: ['delivery', 'shipping'] })

    const checked = await crombolo('synonyms', 'check', '-o', 'json')
    expect(checked.code).toBe(OUTCOMES.problems_found.code)
    expect(JSON.parse(checked.out)).toMatchObject({
      provider: 'Typesense',
      same: false,
      missing: [{ words: ['delivery', 'shipping'] }],
    })

    expect((await crombolo('synonyms', 'remove', 'shipping')).code).toBe(
      ERROR_KINDS.confirmation_required.exitCode,
    )
    expect(await json('synonyms', 'remove', 'shipping', '--yes')).toMatchObject({
      words: ['delivery', 'shipping'],
    })
    expect(await json('synonyms', 'check')).toMatchObject({ same: true, extra: 0 })

    expect(await json('index', 'list')).toMatchObject({
      items: [
        { name: 'InternalIndex', provider: 'the database', answering: true },
        { name: 'MembersIndex', provider: 'the database' },
      ],
      siteSearch: { provider: 'Typesense' },
    })
    standIn.state.down = true
    expect((await json('index', 'list')).siteSearch.status).toBe('down')
    expect((await crombolo('synonyms', 'check')).code).toBe(ERROR_KINDS.unavailable.exitCode)
    expect((await json('synonyms', 'add', 'kept', 'while down')).words).toHaveLength(2)
  }, 240_000)

  test('a hosted site, with --profile, and in a workspace there', async () => {
    const { h, listed } = await site({
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        oidcIssuers: [],
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'synonyms-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const made = await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'synonyms' })
    const { token } = (await made.json()) as { token: string }
    const there = async (...args: string[]) => {
      const { out, err, code } = await run(
        dir,
        {
          ...(process.env as Record<string, string>),
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
        [...args, '--profile', 'prod', '--env', 'production', '-o', 'json'],
      )
      expect(code, err).toBe(0)
      return JSON.parse(out)
    }
    await there('synonyms', 'add', 'delivery', 'shipping')
    const opened = await h.post(WORKSPACES, { name: 'Gifts' })
    expect(opened.status).toBe(201)
    await there('synonyms', 'add', 'voucher', 'gift card', '--workspace', 'Gifts')
    expect((await there('synonyms', 'list', '--workspace', 'Gifts')).items).toHaveLength(2)
    expect((await listed()).items).toHaveLength(1)
    await there('synonyms', 'update', 'delivery', '--add', 'postage')
    await h.server.jobs.runSearchIndexing()
    expect(await there('synonyms', 'check')).toMatchObject({ same: true })
    await there('synonyms', 'remove', 'postage', '--yes')
    expect((await there('synonyms', 'list')).items).toEqual([])

    expect(await there('index', 'list')).toMatchObject({
      items: [{ answering: true }, { answering: true }],
      siteSearch: { provider: 'memory' },
    })
    expect(await there('index', 'rebuild', 'InternalIndex')).toMatchObject({
      indexes: ['InternalIndex'],
      queued: true,
    })
    const { items } = await new AuditLog(h.server.db).page({ action: 'RebuildIndex' }, { limit: 5 })
    expect(items).toHaveLength(1)
  }, 240_000)
})

describe('the screens', () => {
  const groups = [group(1, ['gift card', 'Voucher']), group(2, ['envíos', 'reparto'], 'es')]

  test('a word typed is added once, and refused where another group has it', () => {
    expect(withWord(['gift box'], '  Token ', groups)).toEqual({ words: ['gift box', 'Token'] })
    expect(withWord(['gift box'], 'GIFT BOX', groups)).toEqual({ words: ['gift box'] })
    expect(withWord(['gift box'], ' ', groups)).toEqual({ words: ['gift box'] })
    expect(withWord([], '!!', groups).problem).toBe('Type a word or a phrase.')
    expect(withWord([], 'voucher', groups)).toEqual({
      words: [],
      problem: '“voucher” is already with gift card.',
    })
    expect(withWord(groups[0]?.words ?? [], 'voucher', groups, id(1)).problem).toBeUndefined()
  })

  test('compare words as the server does', () => {
    for (const word of ['Envíos', 'gift  card', 'Ｖｏｕｃｈｅｒ', 'e-mail', 'ŒUVRE', '東京'])
      expect(foldWord(word), word).toBe(synonymWord(word))
  })

  test('a phrase searched for opens its group, or a new one in its language', () => {
    const found = { items: groups, languages: ['en-GB', 'es'] }
    expect(groupFor('envios', 'es', found)).toBe(groups[1] as never)
    expect(groupFor('gift box', 'en-gb', found)).toEqual({ words: ['gift box'], culture: 'en-GB' })
    expect(groupFor('gift box', 'da-DK', found)).toEqual({ words: ['gift box'], culture: null })
  })

  test('say what is shown', () => {
    expect(shown(groups, 'VOUCH')).toHaveLength(1)
    expect(noSynonyms([])).toBe('No synonyms yet.')
    expect(noSynonyms(groups)).toBe('No synonyms match.')
    expect(cultureSays(null)).toBe('All languages')
    expect(synonymsNotice({ locked: false, answering: true })).toBeUndefined()
    expect(synonymsNotice({ locked: false, answering: false })?.text).toContain('isn’t responding')
    expect(synonymsNotice({ locked: true, answering: false })?.text).toContain('locked')
  })
})
