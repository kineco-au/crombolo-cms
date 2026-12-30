/**
 * Story 839: what a language's delete takes beside its pages and media: comments, translations,
 * approvals, text in shared blocks, and what workspaces keep.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { SchemaWorkflow } from '@crombolo/core'
import {
  ApprovalRepository,
  DocumentRepository,
  TranslationRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import {
  DE,
  EN,
  FR,
  type MediaLanguageSite,
  mediaLanguageSite,
  WORKSPACES,
} from './support/media-languages.ts'
import { closeSites, site as waiting } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)

const API = `${BACKOFFICE}/crombolo/api`
const LANGUAGES = `${API}/languages`
const FROM = "from '@crombolo/crombolo/schema'"

interface View {
  seen: string
  use: { schedules: number }
  heldBy: Array<{ name: string; state: string }>
}

let open: MediaLanguageSite[] = []
afterEach(async () => {
  for (const s of open) await s.close()
  open = []
  await closeSites()
})

/** A site with a page type whose title is each language's own, and whose blocks all share. */
async function site() {
  const s = await mediaLanguageSite({
    type: { varies: true },
    files: {
      'components/content-types/quote.type.ts': `import { blockType, textstring } ${FROM}

export const quote = blockType({
  name: 'Quote',
  variesByCulture: true,
  properties: { body: { type: textstring, name: 'Body', variesByCulture: true } },
})
`,
      'components/content-types/quote.tsx': 'export default () => <q />\n',
      'components/data-types/quotes.type.ts': `import { dataType } ${FROM}
import { quote } from '../../components/content-types/quote.type.ts'

export const quotes = dataType({
  name: 'Quotes',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: quote }],
})
`,
      'components/content-types/story.type.ts': `import { pageType, textstring } ${FROM}
import { quotes } from '../../components/data-types/quotes.type.ts'

export const story = pageType({
  name: 'Story',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [story]
  },
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    quotes: { type: quotes, name: 'Quotes' },
  },
})
`,
      'components/content-types/story.tsx': 'export default () => <main />\n',
    },
  })
  open.push(s)
  // The pages here are in whichever languages a test gives them.
  await s.done(
    await s.h.put(`${V1}/language/${EN}`, {
      name: 'English (United States)',
      isDefault: true,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
  )
  const type = await s.typeKey('story')
  const body = (cultures: readonly string[], more: unknown[] = []) => ({
    template: null,
    values: [
      ...cultures.map((culture) => ({
        alias: 'title',
        culture,
        segment: null,
        value: `Title ${culture}`,
      })),
      ...more,
    ],
    variants: cultures.map((culture) => ({ culture, segment: null, name: `Page ${culture}` })),
  })
  const page = async (
    cultures: readonly string[],
    {
      more = [],
      parent,
      workspace,
    }: { more?: unknown[]; parent?: string; workspace?: string } = {},
  ) => {
    const made = await s.done(
      await s.send(
        'POST',
        `${V1}/document`,
        {
          documentType: { id: type },
          parent: parent ? { id: parent } : null,
          ...body(cultures, more),
        },
        workspace ? { workspace } : {},
      ),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    if (!workspace) await publish(key, cultures)
    return key
  }
  const publish = async (key: string, cultures: readonly string[], unpublishTime?: string) =>
    s.done(
      await s.h.put(`${V1}/document/${key}/publish`, {
        publishSchedules: cultures.map((culture) => ({
          culture,
          ...(unpublishTime ? { schedule: { publishTime: null, unpublishTime } } : {}),
        })),
      }),
    )
  const look = async (iso = FR) =>
    (await (await s.done(await s.h.call(`${LANGUAGES}/${iso}/deletion`))).json()) as View
  const deleteFrench = async () =>
    s.done(await s.h.del(`${LANGUAGES}/${FR}?seen=${(await look()).seen}`))
  const idOf = async (workspace: string) =>
    (await new WorkspaceRepository(s.db).byKey(workspace))?.id as number
  return { ...s, page, publish, look, deleteFrench, idOf, body }
}

const later = (hours = 24) => new Date(Date.now() + hours * 3600_000).toISOString()

describe(`a language's delete, part by part (${dialectUnderTest})`, () => {
  test('comments on its fields go, with their answers; the others stay', async () => {
    const s = await site()
    const page = await s.page([EN, FR])
    const say = async (body: object) =>
      (await (await s.done(await s.h.post(`${API}/comments`, { page, ...body }))).json()) as {
        id: string
      }
    const french = await say({ property: 'title', culture: FR, text: 'Plus court ?' })
    await s.done(await s.h.post(`${API}/comments/threads/${french.id}/reply`, { text: 'Oui' }))
    const english = await say({ property: 'title', culture: EN, text: 'Shorter?' })
    const whole = await say({ text: 'Ready' })
    await s.deleteFrench()
    const { threads } = await s.h.json<{ threads: Array<{ id: string }> }>(
      `${API}/comments?page=${page}`,
    )
    expect(threads.map((t) => t.id).sort()).toEqual([english.id, whole.id].sort())
    const left = await s.db.q.selectFrom('page_comment').select('text').execute()
    expect(left.map((c) => c.text).sort()).toEqual(['Ready', 'Shorter?'])
  })

  test('translations from it and into it end; the others go on, and those finished stay', async () => {
    const s = await site()
    const page = await s.page([EN, DE, FR])
    const jobs = new TranslationRepository(s.db)
    await jobs.record(page, FR, EN, { title: 'a' })
    await jobs.record(page, DE, EN, { title: 'b' })
    const sentBy = { key: crypto.randomUUID(), name: 'Someone' }
    const job = async (sourceLanguage: string, language: string, service?: string) =>
      (
        await jobs.create(
          {
            name: `${sourceLanguage} ${language}`,
            sourceLanguage,
            language,
            sentBy,
            ...(service ? { service } : {}),
          },
          [{ kind: 'page', key: page, name: 'Page', units: [] }],
        )
      ).id
    const into = await job(EN, FR, 'service')
    const from = await job(FR, DE)
    const other = await job(EN, DE)
    const done = await job(EN, FR)
    const review = await job(EN, FR)
    const state = (id: string, to: string) =>
      s.db.q.updateTable('translation_job').set({ state: to }).where('id', '=', id).execute()
    await state(done, 'done')
    await state(review, 'review')
    await s.deleteFrench()
    expect([...(await jobs.sources([page])).keys()]).toEqual([`${page}|${DE.toLowerCase()}`])
    const now = async (id: string) => (await jobs.byId(id))?.state
    expect(await Promise.all([into, from, review, other, done].map(now))).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
      'sent',
      'done',
    ])
    expect((await jobs.byId(into))?.service?.nextTryAt).toBeNull()
    expect((await jobs.byId(into))?.closedAt).not.toBeNull()
  })

  test('a page’s approval waiting on it alone is withdrawn; with others, it waits on for them', async () => {
    const s = await site()
    const page = await s.page([EN, DE, FR])
    const approvals = new ApprovalRepository(s.db)
    const request = async (cultures: string[] | null, timed = false) =>
      approvals.create({
        nodeKey: page,
        cultures,
        action: 'publish',
        eventId: null,
        workflow: {
          alias: 'legal',
          name: 'Legal',
          appliesTo: {},
          stages: [],
        } as unknown as SchemaWorkflow,
        workflowVersion: '1',
        requestedBy: crypto.randomUUID(),
        schedule: timed
          ? (cultures ?? []).map((culture) => ({
              culture,
              publishTime: new Date(later()),
              unpublishTime: null,
            }))
          : null,
      })
    const alone = await request([FR])
    const both = await request([DE, FR], true)
    const others = await request([EN, DE])
    const whole = await request(null)
    const finished = await request([FR])
    await approvals.setState(finished.id, 'approved')
    await s.deleteFrench()
    const now = async (r: { id: number }) => {
      const found = await approvals.byId(r.id)
      return [found?.state, found?.cultures, found?.schedule?.map((e) => e.culture) ?? null]
    }
    expect(await now(alone)).toEqual(['withdrawn', [FR], null])
    expect(await now(both)).toEqual(['waiting', [DE], [DE]])
    expect(await now(others)).toEqual(['waiting', [EN, DE], null])
    expect(await now(whole)).toEqual(['waiting', null, null])
    expect(await now(finished)).toEqual(['approved', [FR], null])
  })

  test('its text leaves the blocks a page shares, in Main and a workspace, and no other’s does', async () => {
    const s = await site()
    const quote = await s.typeKey('quote')
    const [shared, frenchOnly] = [crypto.randomUUID(), crypto.randomUUID()]
    const text = (key: string, cultures: readonly string[]) => ({
      key,
      contentTypeKey: quote,
      values: cultures.map((culture) => ({
        alias: 'body',
        culture,
        segment: null,
        value: `Quote ${culture}`,
        editorAlias: 'Umbraco.TextBox',
      })),
    })
    const blocks = {
      alias: 'quotes',
      culture: null,
      segment: null,
      value: {
        layout: {
          'Umbraco.BlockList': [{ contentKey: shared }, { contentKey: frenchOnly }],
        },
        contentData: [text(shared, [EN, DE, FR]), text(frenchOnly, [FR])],
        settingsData: [],
        expose: [
          ...[EN, DE, FR].map((culture) => ({ contentKey: shared, culture, segment: null })),
          { contentKey: frenchOnly, culture: FR, segment: null },
        ],
      },
    }
    const page = await s.page([EN, DE, FR], { more: [blocks] })
    const workspace = await s.workspace()
    await s.done(
      await s.send('PUT', `${V1}/document/${page}`, s.body([EN, DE, FR], [blocks]), { workspace }),
    )
    const read = async (at?: string) => {
      const doc = (await (
        await s.done(
          await s.send('GET', `${V1}/document/${page}`, undefined, at ? { workspace: at } : {}),
        )
      ).json()) as { values: Array<{ alias: string; value: typeof blocks.value }> }
      return doc.values.find((v) => v.alias === 'quotes')?.value as typeof blocks.value
    }
    const words = (value: typeof blocks.value) =>
      value.contentData.map((d) => d.values.map((v) => v.culture))
    expect(words(await read())).toEqual([[EN, DE, FR], [FR]])
    await s.deleteFrench()
    for (const at of [undefined, workspace]) {
      const value = await read(at)
      expect(words(value)).toEqual([[EN, DE], []])
      expect(value.layout).toMatchObject(blocks.value.layout)
      expect(
        value.expose
          .filter((e) => e.contentKey === shared)
          .map((e) => e.culture)
          .sort(),
      ).toEqual([DE, EN])
      // Still named in it alone, so it shows in no other language.
      expect(value.expose.filter((e) => e.contentKey === frenchOnly)).toHaveLength(1)
    }
    const kept = await s.db.q
      .selectFrom('property_value')
      .select('id')
      .where('text_value', 'like', `%Quote ${FR}%`)
      .execute()
    expect(kept).toEqual([])
  })

  test('an open workspace’s schedules, Main’s as it found them, and staged changes lose it', async () => {
    aboutMain('1122')
    const s = await site()
    const page = await s.page([EN, FR])
    await s.publish(page, [EN, FR], later(48))
    const workspace = await s.workspace()
    const id = await s.idOf(workspace)
    // As a workspace of an earlier release holds one: this one schedules a workspace whole.
    await new DocumentRepository(s.db, {
      nodeState: s.h.server.schema.nodeState,
      workspace: id,
    }).setSchedule(
      page,
      [EN, FR].map((culture) => ({
        culture,
        publishTime: null,
        unpublishTime: new Date(later()),
      })),
    )
    const repo = new WorkspaceRepository(s.db)
    const entry = (culture: string) => ({ culture, publishTime: later(), unpublishTime: null })
    const change = (cultures: string[]) => ({
      key: 'c',
      name: 'Staged',
      schedules: [{ key: page, kind: 'document', entries: cultures.map(entry) }],
      bases: {
        [page]: Object.fromEntries([
          ...cultures.flatMap((c) => [
            [`@name:${c}`, c],
            [`title|${c}|`, c],
          ]),
          ['quotes||', null],
        ]),
      },
    })
    await repo.setStaged(id, [change([EN, FR])], false)
    await s.deleteFrench()
    const staged = (await repo.byKey(workspace))?.stagedChanges?.[0]
    expect(staged?.schedules?.[0]?.entries.map((e) => e.culture)).toEqual([EN])
    expect(staged?.bases?.[page]).toEqual(change([EN]).bases[page] as Record<string, unknown>)
    const base = await s.db.q
      .selectFrom('workspace_schedule')
      .select('base')
      .where('workspace_id', '=', id)
      .execute()
    expect(
      base.map((r) => (JSON.parse(r.base) as Array<{ culture: string }>).map((e) => e.culture)),
    ).toEqual([[EN]])
    const times = await s.db.q
      .selectFrom('content_schedule')
      .select('workspace_id')
      .where('node_id', 'in', (eb) =>
        eb.selectFrom('node').select('id').where('unique_id', '=', page.toLowerCase()),
      )
      .execute()
    expect(
      times.map((t) => (t.workspace_id === null ? null : Number(t.workspace_id))).sort(),
    ).toEqual([id, null].sort())
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] }))
  })

  test('a staged change scheduled holds it, by what it keeps beside its items', async () => {
    const s = await site()
    const workspace = await s.workspace('Staged')
    await s.page([EN], { workspace })
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { at: later() }))
    expect((await s.look()).heldBy).toEqual([])
    await new WorkspaceRepository(s.db).setStaged(await s.idOf(workspace), [
      {
        key: 'c',
        name: 'Staged',
        bases: { [crypto.randomUUID()]: { [`title|${FR}|`]: 'Bonjour' } },
      },
    ])
    expect((await s.look()).heldBy).toMatchObject([{ name: 'Staged', state: 'scheduled' }])
  })

  test('a scheduled workspace with nothing in it goes live still, on Main without it', async () => {
    aboutMain('1122')
    const s = await site()
    const [home, moving] = [await s.page([EN, FR]), await s.page([EN])]
    await s.publish(home, [EN, FR], later(48))
    const workspace = await s.workspace('English')
    await s.page([EN], { parent: home, workspace })
    await s.done(
      await s.send('PUT', `${V1}/document/${moving}/move`, { target: { id: home } }, { workspace }),
    )
    const at = later(3)
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { at }))
    const main = async () => (await new WorkspaceRepository(s.db).byKey(workspace))?.goLive?.main
    const items = Object.values((await main())?.items ?? {})
    expect(items.some((i) => i.cultures.includes(FR) && i.schedule)).toBe(true)
    expect((await s.look()).heldBy).toEqual([])
    await s.deleteFrench()
    const after = Object.values((await main())?.items ?? {})
    expect(after.flatMap((i) => i.cultures)).not.toContain(FR)
    expect(
      after.flatMap((i) => (i.schedule ? (JSON.parse(i.schedule) as unknown[]) : [])),
    ).toHaveLength(1)
    const ran = await s.h.server.runScheduledWorkspaces(new Date(Date.parse(at) + 1000))
    expect(ran.published).toEqual([workspace])
  })

  test('an approved workspace not published yet refuses it', async () => {
    const s = await waiting()
    const language = {
      isoCode: FR,
      name: 'French',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }
    await s.ok(await s.call(s.admin, 'POST', `${V1}/language`, language), 201)
    const words = (translation: string) => ({
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: FR, translation }],
    })
    const made = await s.ok(await s.call(s.admin, 'POST', `${V1}/dictionary`, words('Salut')), 201)
    const word = made.headers.get('umb-generated-resource') as string
    const policy = await s.page('policy', 'Policy')
    const { key } = (await (
      await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Sale' }), 201)
    ).json()) as { key: string }
    await s.ok(await s.edit(policy, 'Policy new', key, s.admin))
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/dictionary/${word}`, words('Bonjour'), key))
    const { findings } = await s.admin.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: findings.map((f) => f.id),
        at: later(3),
      }),
      201,
    )
    await s.approve(s.people.legal, key)
    const view = () => s.admin.json<View>(`${LANGUAGES}/${FR}/deletion`)
    expect((await view()).heldBy).toMatchObject([{ name: 'Sale', state: 'scheduled' }])
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/unschedule`, {}))
    const held = await view()
    expect(held.heldBy).toMatchObject([{ name: 'Sale', state: 'approved' }])
    const refused = await s.admin.del(`${LANGUAGES}/${FR}?seen=${held.seen}`)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('Sale')
    // What was approved is published as it was, and then nothing holds it.
    await s.ok(await s.merge(s.admin, key))
    const after = await view()
    expect(after.heldBy).toEqual([])
    await s.ok(await s.admin.del(`${LANGUAGES}/${FR}?seen=${after.seen}`))
  })
})
