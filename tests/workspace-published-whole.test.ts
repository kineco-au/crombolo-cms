/**
 * Story 793: a workspace is published whole. What becomes of each page a merge takes, each
 * language by itself and Library items as pages, and who may make it live, on each path.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions as D } from '@crombolo/core'
import {
  ContentTypeRepository,
  cromboloPlan,
  DocumentRepository,
  migrate,
  valuesAsTheyAreMigration,
  workspaceNowLiveMigration,
  workspacesNowLive,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { bringBack } from './support/bring-back.ts'
import { dialectUnderTest, undoWorkspaceNowLive } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { timeHeldInWorkspace } from './support/page-times.ts'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PUBLISHING = `${BACKOFFICE}/crombolo/api/publishing`
const REMOTE = `${REMOTE_API_PATH}/environments/production`
const EN = 'en-US'
const DA = 'da-DK'

const type = (
  alias: string,
  varies: boolean,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  variesByCulture: ${varies},
  properties: { title: { type: textstring, name: 'Title', variesByCulture: ${varies} } },
})
`

const PROMO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const promo = blockType({
  name: 'Promo',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

interface Plan {
  pages: Array<{
    name: string
    publish: { cultures: string[] | null } | null
    unpublish: { cultures: string[] | null } | null
    stays: { cultures: string[] | null } | null
    scheduled: { cultures: string[] | null } | null
  }>
  findings: Array<{ id: string }>
  refusals: string[]
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'published-whole-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': type('contentPage', false),
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/languagePage.type.ts': type('languagePage', true),
    'components/content-types/languagePage.tsx': 'export default () => <main />\n',
    'components/content-types/promo.type.ts': PROMO,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(h)
  const db = h.server.db
  const send = async (
    method: string,
    path: string,
    body?: unknown,
    options: { workspace?: string; status?: number; as?: Harness } = {},
  ) => {
    const response = await (options.as ?? h).call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(options.workspace ? { 'crombolo-workspace': options.workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.status, `${method} ${path} ${await response.clone().text()}`).toBe(
      options.status ?? 200,
    )
    return response
  }
  await send(
    'POST',
    `${V1}/language`,
    { isoCode: DA, name: 'Danish', isDefault: false, isMandatory: false, fallbackIsoCode: null },
    { status: 201 },
  )
  await send('PUT', `${V1}/language/${EN}`, {
    name: 'English',
    isDefault: true,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const types = new ContentTypeRepository(db)
  const keyOf = async (alias: string) => (await types.byAlias(alias))?.key as string
  const contentPage = await keyOf('contentPage')
  const languagePage = await keyOf('languagePage')
  const promo = await keyOf('promo')
  type At = { workspace?: string; parent?: string; as?: Harness }
  const cultures = (words: Record<string, string> | string) =>
    typeof words === 'string'
      ? [[null, words] as const]
      : Object.entries(words).map(([culture, word]) => [culture, word] as const)
  const model = (words: Record<string, string> | string) => ({
    values: cultures(words).map(([culture, value]) => ({
      alias: 'title',
      culture,
      segment: null,
      value,
    })),
    variants: cultures(words).map(([culture, name]) => ({ culture, segment: null, name })),
  })
  const made = async (
    path: string,
    typeKey: string,
    words: Record<string, string> | string,
    at: At,
  ) =>
    (
      await send(
        'POST',
        `${V1}/${path}`,
        {
          documentType: { id: typeKey },
          parent: at.parent ? { id: at.parent } : null,
          ...model(words),
        },
        { ...at, status: 201 },
      )
    ).headers.get('umb-generated-resource') as string
  /** A page made, one in languages where its words are; live at once in Main. */
  const page = async (words: Record<string, string> | string, at: At = {}, live = true) => {
    const key = await made(
      'document',
      typeof words === 'string' ? contentPage : languagePage,
      words,
      at,
    )
    if (live && !at.workspace)
      await send('PUT', `${V1}/document/${key}/publish`, {
        publishSchedules: cultures(words).map(([culture]) => ({ culture })),
      })
    return key
  }
  const item = async (name: string, at: At = {}) => {
    const key = await made('element', promo, name, at)
    if (!at.workspace)
      await send('PUT', `${V1}/element/${key}/publish`, { publishSchedules: [{ culture: null }] })
    return key
  }
  const save = (
    key: string,
    words: Record<string, string> | string,
    at: At = {},
    path = 'document',
  ) => send('PUT', `${V1}/${path}/${key}`, model(words), at)
  const unpublish = (key: string, at: At = {}, languages: string[] | null = null) =>
    send('PUT', `${V1}/document/${key}/unpublish`, { cultures: languages }, at)
  const opened = async (name = 'Spring sale') =>
    ((await (await send('POST', WORKSPACES, { name }, { status: 201 })).json()) as { key: string })
      .key
  const plan = async (workspace: string, as?: Harness) =>
    (await (
      await send('GET', `${WORKSPACES}/${workspace}/publish`, undefined, { ...(as ? { as } : {}) })
    ).json()) as Plan
  const merge = async (workspace: string, accept: string[] = []) =>
    (await (await send('POST', `${WORKSPACES}/${workspace}/publish`, { accept })).json()) as {
      changeId?: string
      done?: unknown
    }
  const docs = () => new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  /** What is live: a page's titles by language, or undefined where it is down. */
  const live = async (key: string, kind: 'document' | 'element' = 'document') => {
    const found = (await docs().ofKind(kind).loadPublished()).find((p) => p.key === key)
    return (
      found &&
      Object.fromEntries(
        found.values.filter((v) => v.alias === 'title').map((v) => [v.culture ?? 'all', v.value]),
      )
    )
  }
  /** Whether a page has a draft newer than what is live: never so once a workspace took it. */
  const behind = async (key: string, kind: 'document' | 'element' = 'document') => {
    const found = await docs().ofKind(kind).byKey(key)
    return found?.published === true && found.edited
  }
  const member = async (who: Harness, workspace: string) =>
    send('POST', `${WORKSPACES}/${workspace}/members`, {
      userKey: (await who.json<{ id: string }>(`${V1}/user/current`)).id,
    })
  /** Someone of a group with these permissions on pages, a member of the workspace. */
  const person = async (alias: string, verbs: string[], workspace: string) => {
    await send(
      'POST',
      `${V1}/user-group`,
      {
        name: alias,
        alias,
        sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: true,
        documentStartNode: null,
        mediaRootAccess: false,
        mediaStartNode: null,
        elementRootAccess: false,
        elementStartNode: null,
        fallbackPermissions: verbs,
        permissions: [],
      },
      { status: 201 },
    )
    const who = await signInAsGroup(h, alias)
    open.push(who)
    await member(who, workspace)
    return who
  }
  return {
    h,
    db,
    send,
    page,
    item,
    save,
    unpublish,
    opened,
    plan,
    merge,
    docs,
    live,
    behind,
    member,
    person,
  }
}

describe(`what a merge makes of each page (${dialectUnderTest}, story 793)`, () => {
  test('made, changed, taken down, down and changed, down and brought back', async () => {
    const s = await site()
    const home = await s.page('Home')
    const about = await s.page('About')
    const old = await s.page('Old')
    const back = await s.page('Back')
    await s.unpublish(old)
    await s.unpublish(back)
    const ws = await s.opened()
    const at = { workspace: ws }
    await s.save(home, 'Home new', at)
    await s.unpublish(about, at)
    await s.save(old, 'Old new', at)
    await s.save(back, 'Back new', at)
    await bringBack(s.h, back, ws)
    const offers = await s.page('Offers', at)
    const below = await s.page('Below', { ...at, parent: offers })

    const { pages, refusals } = await s.plan(ws)
    expect(refusals).toEqual([])
    const goes = (which: 'publish' | 'unpublish' | 'stays') =>
      pages
        .filter((p) => p[which])
        .map((p) => p.name)
        .sort()
    expect(goes('publish')).toEqual(['Back new', 'Below', 'Home new', 'Offers'])
    expect(goes('unpublish')).toEqual(['About'])
    expect(goes('stays')).toEqual(['Old new'])

    const { changeId } = await s.merge(ws)
    expect(await s.live(home)).toEqual({ all: 'Home new' })
    expect(await s.live(about)).toBeUndefined()
    expect(await s.live(old)).toBeUndefined()
    expect((await s.docs().byKey(old))?.values[0]?.value).toBe('Old new')
    expect(await s.live(back)).toEqual({ all: 'Back new' })
    expect(await s.live(offers)).toEqual({ all: 'Offers' })
    expect(await s.live(below)).toEqual({ all: 'Below' })
    for (const key of [home, about, old, back, offers, below])
      expect(await s.behind(key)).toBe(false)

    const change = (await (
      await s.send('GET', `${BACKOFFICE}/crombolo/api/changes/${changeId}`)
    ).json()) as { pageChanges: Array<{ key: string; live: boolean; wasLive: boolean }> }
    const said = new Map(change.pageChanges.map((p) => [p.key.toLowerCase(), p]))
    expect(said.get(home.toLowerCase())).toMatchObject({ live: true, wasLive: true })
    expect(said.get(about.toLowerCase())).toMatchObject({ live: false, wasLive: true })
    expect(said.get(old.toLowerCase())).toMatchObject({ live: false, wasLive: false })
    expect(said.get(offers.toLowerCase())).toMatchObject({ live: true, wasLive: false })
  }, 60_000)

  test('each language by itself', async () => {
    const s = await site()
    const changed = await s.page({ [EN]: 'One', [DA]: 'En' })
    const down = await s.page({ [EN]: 'Two', [DA]: 'To' })
    await s.unpublish(down, {}, [DA])
    const added = await s.page({ [EN]: 'Three' })
    const taken = await s.page({ [EN]: 'Four', [DA]: 'Fire' })
    const back = await s.page({ [EN]: 'Five', [DA]: 'Fem' })
    await s.unpublish(back, {}, [DA])
    const ws = await s.opened()
    const at = { workspace: ws }
    await s.save(changed, { [EN]: 'One', [DA]: 'En ny' }, at)
    await s.save(down, { [EN]: 'Two new', [DA]: 'To ny' }, at)
    await s.save(added, { [EN]: 'Three', [DA]: 'Tre' }, at)
    await s.unpublish(taken, at, [DA])
    const answer = await s.send(
      'POST',
      `${PUBLISHING}/bring-back`,
      { page: back, cultures: [DA] },
      at,
    )
    expect(await answer.json()).toMatchObject({ outcome: 'done' })
    const fresh = await s.page({ [EN]: 'Six', [DA]: 'Seks' }, at)
    await s.merge(ws)
    expect(await s.live(changed)).toEqual({ [EN]: 'One', [DA]: 'En ny' })
    expect(await s.live(down)).toEqual({ [EN]: 'Two new' })
    expect(await s.live(added)).toEqual({ [EN]: 'Three', [DA]: 'Tre' })
    expect(await s.live(taken)).toEqual({ [EN]: 'Four' })
    expect(await s.live(back)).toEqual({ [EN]: 'Five', [DA]: 'Fem' })
    expect(await s.live(fresh)).toEqual({ [EN]: 'Six', [DA]: 'Seks' })
  }, 60_000)

  test('a language brought back is held up by a draft in Main alone, also once another is published', async () => {
    const s = await site()
    const back = await s.page({ [EN]: 'Five', [DA]: 'Fem' })
    await s.unpublish(back, {}, [DA])
    await s.save(back, { [EN]: 'Five', [DA]: 'Fem ny' })
    await s.send('PUT', `${V1}/document/${back}/publish`, { publishSchedules: [{ culture: EN }] })
    const ws = await s.opened()
    await s.send(
      'POST',
      `${PUBLISHING}/bring-back`,
      { page: back, cultures: [DA] },
      { workspace: ws },
    )
    expect((await s.plan(ws)).findings.map(({ id }) => id)).toEqual([
      `publishes-shared-draft:${back}`,
    ])
  }, 60_000)

  test('a Library item as a page', async () => {
    const s = await site()
    const banner = await s.item('Banner')
    const old = await s.item('Old')
    await s.send('PUT', `${V1}/element/${old}/unpublish`, { cultures: null })
    const back = await s.item('Back')
    await s.send('PUT', `${V1}/element/${back}/unpublish`, { cultures: null })
    const ws = await s.opened()
    const at = { workspace: ws }
    await s.save(banner, 'Banner new', at, 'element')
    await s.save(old, 'Old new', at, 'element')
    await bringBack(s.h, back, ws)
    const made = await s.item('Made', at)
    for (const key of [banner, made])
      await s.send(
        'PUT',
        `${V1}/element/${key}/publish`,
        { publishSchedules: [{ culture: null }] },
        { ...at, status: 409 },
      )
    await s.send(
      'PUT',
      `${V1}/element/${made}/unpublish`,
      { cultures: null },
      { ...at, status: 409 },
    )
    await s.merge(ws)
    expect(await s.live(banner, 'element')).toEqual({ all: 'Banner new' })
    expect(await s.live(old, 'element')).toBeUndefined()
    expect(await s.live(back, 'element')).toEqual({ all: 'Back' })
    expect(await s.live(made, 'element')).toEqual({ all: 'Made' })
    expect(await s.behind(banner, 'element')).toBe(false)
  }, 60_000)

  test('a page only moved, one trashed, one put back and one under a page that is down', async () => {
    aboutMain('1123')
    const s = await site()
    const home = await s.page('Home')
    const moved = await s.page('Moved')
    const binned = await s.page('Binned')
    const undone = await s.page('Undone')
    const parent = await s.page('Parent')
    const child = await s.page('Child', { parent })
    await s.unpublish(parent)
    const draft = await s.page('Draft', {}, false)
    const ws = await s.opened()
    const at = { workspace: ws }
    await s.send('PUT', `${V1}/document/${moved}/move`, { target: { id: home } }, at)
    await s.send('PUT', `${V1}/document/${draft}/move`, { target: { id: home } }, at)
    await s.save(binned, 'Binned new', at)
    await s.send('PUT', `${V1}/document/${binned}/move-to-recycle-bin`, {}, at)
    await s.save(undone, 'Undone new', at)
    await s.send('DELETE', `${WORKSPACES}/${ws}/changes`, { page: undone })
    await s.save(child, 'Child new', at)
    const { findings } = await s.plan(ws)
    await s.merge(
      ws,
      findings.map((f) => f.id),
    )
    expect(await s.live(moved)).toEqual({ all: 'Moved' })
    expect((await s.docs().byKey(draft))?.published).toBe(false)
    expect((await s.docs().byKey(binned))?.published).toBe(false)
    expect(await s.live(undone)).toEqual({ all: 'Undone' })
    // Live and unseen, as before it was changed, until the one above it is.
    expect(await s.docs().byKey(child)).toMatchObject({ published: true, edited: false })
    expect((await s.docs().byKey(parent))?.published).toBe(false)
  }, 60_000)

  test('a page with a time of its own waits for it, and is said as scheduled', async () => {
    const s = await site()
    const ws = await s.opened()
    const at = { workspace: ws }
    const offers = await s.page('Offers', at)
    const publishTime = new Date(Date.now() + 3_600_000).toISOString()
    await timeHeldInWorkspace(s.h.server.db, ws, offers, publishTime)
    expect((await s.plan(ws)).pages).toEqual([
      expect.objectContaining({ name: 'Offers', publish: null, scheduled: { cultures: null } }),
    ])
    await s.merge(ws)
    expect((await s.docs().byKey(offers))?.published).toBe(false)
    expect((await s.docs().schedules(offers)).map((e) => e.date.toISOString())).toEqual([
      publishTime,
    ])
  }, 60_000)

  test('several workspaces merged as one follow the same rule', async () => {
    const s = await site()
    const home = await s.page('Home')
    const down = await s.page('Down')
    await s.unpublish(down)
    const one = await s.opened('One')
    const two = await s.opened('Two')
    await s.save(home, 'Home new', { workspace: one })
    await s.save(down, 'Down new', { workspace: two })
    const made = await s.page('Made', { workspace: two })
    await s.send('POST', `${WORKSPACES}/publish`, { workspaces: [one, two] })
    expect(await s.live(home)).toEqual({ all: 'Home new' })
    expect(await s.live(made)).toEqual({ all: 'Made' })
    expect(await s.live(down)).toBeUndefined()
  }, 60_000)

  test('a draft Main holds is still asked about, where the merge would publish over it', async () => {
    aboutMain('1123')
    const s = await site()
    const home = await s.page('Home')
    await s.save(home, 'Draft in Main')
    const ws = await s.opened()
    await s.save(home, 'Home new', { workspace: ws })
    // It began from the draft, so it holds it.
    const { findings } = await s.plan(ws)
    expect(findings.map((f) => f.id)).toEqual([`publishes-shared-draft:${home}`])
    await s.send('POST', `${WORKSPACES}/${ws}/publish`, {}, { status: 409 })
    await s.merge(ws, ['publishes-shared-draft'])
    expect(await s.live(home)).toEqual({ all: 'Home new' })
  }, 60_000)
})

describe(`publishing one page in a workspace is refused (${dialectUnderTest}, story 793)`, () => {
  test('through the Management API, the remote protocol and the publishing request', async () => {
    const s = await site()
    const home = await s.page('Home')
    const ws = await s.opened()
    const at = { workspace: ws }
    const made = await s.page('Made', at)
    const says = async (response: Response) => JSON.stringify(await response.json())
    const publish = { publishSchedules: [{ culture: null }] }
    for (const key of [home, made])
      expect(
        await says(
          await s.send('PUT', `${V1}/document/${key}/publish`, publish, { ...at, status: 409 }),
        ),
      ).toContain("A workspace's pages go live when it is published.")
    await s.send(
      'PUT',
      `${V1}/document/${home}/publish-with-descendants`,
      { includeUnpublishedDescendants: true, cultures: [] },
      { ...at, status: 409 },
    )
    expect(
      await says(
        await s.send('PUT', `${V1}/document/${made}/unpublish`, {}, { ...at, status: 409 }),
      ),
    ).toContain('made in the workspace')
    for (const path of [PUBLISHING, `${REMOTE}/publishing`]) {
      const answered = await s.h.call(`${path}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': ws, origin: ORIGIN },
        body: JSON.stringify({ page: home }),
      })
      expect(await answered.json()).toMatchObject({ outcome: 'refused' })
      const down = await s.h.call(`${path}/unpublish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': ws, origin: ORIGIN },
        body: JSON.stringify({ page: made }),
      })
      expect(await down.json()).toMatchObject({ outcome: 'refused' })
    }
    expect((await s.plan(ws)).pages.map((p) => p.name)).toEqual(['Made'])
  }, 60_000)

  test('Main, where it can be changed directly, is as it is', async () => {
    aboutMain('1123')
    const s = await site()
    const home = await s.page('Home')
    await s.save(home, 'Draft')
    expect(await s.live(home)).toEqual({ all: 'Home' })
    expect(await s.behind(home)).toBe(true)
    await s.send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })
    expect(await s.live(home)).toEqual({ all: 'Draft' })
    const refused = await s.send('POST', `${PUBLISHING}/bring-back`, { page: home })
    expect(await refused.json()).toMatchObject({ outcome: 'refused' })
  }, 60_000)
})

describe(`who may publish a workspace (${dialectUnderTest}, story 793)`, () => {
  test('someone who may update and not publish is refused, naming the pages, on every path', async () => {
    const s = await site()
    const home = await s.page('News')
    const other = await s.page('Events')
    const down = await s.page('Down')
    await s.unpublish(down)
    const ws = await s.opened()
    const second = await s.opened('Second')
    await s.save(home, 'News', { workspace: ws })
    await s.save(home, 'News new', { workspace: ws })
    await s.save(other, 'Events new', { workspace: ws })
    await s.save(down, 'Down new', { workspace: ws })
    await s.page('Fresh', { workspace: second })
    const editor = await s.person('updaters', [D.Read, D.Create, D.Update], ws)
    await s.member(editor, second)
    const publisher = await s.person('publishers', [D.Read, D.Create, D.Update, D.Publish], ws)

    const said = 'You can’t publish '
    const { refusals } = await s.plan(ws, editor)
    expect(refusals).toHaveLength(1)
    expect(refusals[0]).toStartWith(said)
    expect(refusals[0]).toContain('Events new')
    expect(refusals[0]).toContain('News new')
    expect(refusals[0]).not.toContain('Down')
    const paths: Array<[string, string, unknown]> = [
      ['the merge', `${WORKSPACES}/${ws}/publish`, {}],
      ['its rehearsal', `${WORKSPACES}/${ws}/publish`, { rehearse: true }],
      ['the remote protocol', `${REMOTE}/workspaces/${ws}/publish`, {}],
      ['several together', `${WORKSPACES}/publish`, { workspaces: [ws, second] }],
    ]
    for (const [name, path, body] of paths) {
      const answer = await s.send('POST', path, body, { as: editor, status: 403 })
      expect(await answer.text(), name).toContain(said)
    }
    const asked = await s.send('POST', `${PUBLISHING}/workspace`, { workspace: ws }, { as: editor })
    expect(await asked.json()).toMatchObject({ outcome: 'refused' })
    expect(await s.live(home)).toEqual({ all: 'News' })
    // Nor may they bring one back, which would go live.
    const back = await s.send(
      'POST',
      `${PUBLISHING}/bring-back`,
      { page: down },
      { as: editor, workspace: ws },
    )
    expect(await back.json()).toMatchObject({ outcome: 'refused', kind: 'forbidden' })
    const stands = async (who: Harness, page: string) =>
      (
        (await (
          await s.send('GET', `${WORKSPACES}/${ws}/live/${page}`, undefined, { as: who })
        ).json()) as { may: unknown }
      ).may
    expect(await stands(editor, down)).toEqual({ unpublish: false, bringBack: false })
    expect(await stands(publisher, down)).toEqual({ unpublish: false, bringBack: true })

    expect((await s.plan(ws, publisher)).refusals).toEqual([])
    await s.send('POST', `${WORKSPACES}/${ws}/publish`, {}, { as: publisher })
    expect(await s.live(home)).toEqual({ all: 'News new' })
  }, 60_000)
})

describe(`migration 164 (${dialectUnderTest}, story 793)`, () => {
  test('names once, in each workspace open at the upgrade, the pages only saved in it', async () => {
    expect(workspaceNowLiveMigration).toMatchObject({
      name: 'AddWorkspaceNowLive',
      kind: 'expand',
      release: '0.111.0',
    })
    const s = await site()
    const home = await s.page('Home')
    const down = await s.page('Down')
    await s.unpublish(down)
    const ws = await s.opened()
    const empty = await s.opened('Empty')
    const at = { workspace: ws }
    await s.save(home, 'Home new', at)
    await s.save(down, 'Down new', at)
    await s.page('Offers', at)
    await undoWorkspaceNowLive(s.db)
    await s.db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      workspaceNowLiveMigration.from,
      valuesAsTheyAreMigration.to,
    ])
    // Counted before the upgrade, and the same after it.
    const names = ['Home', 'Offers']
    const [before] = await workspacesNowLive(s.db)
    expect(before?.workspace).toBe('Spring sale')
    expect(before?.pages.length).toBe(names.length)
    await migrate(s.db, cromboloPlan, { by: 'test' })
    expect((await workspacesNowLive(s.db)).map((w) => w.workspace)).toEqual(['Spring sale'])

    const said = async (key: string) =>
      (
        (await (await s.send('GET', `${WORKSPACES}/${key}/now-live`)).json()) as {
          pages: Array<{ name: string }>
        }
      ).pages
        .map((p) => p.name)
        .sort()
    expect(await said(ws)).toEqual(['Home new', 'Offers'])
    expect(await said(empty)).toEqual([])
    await s.send('POST', `${WORKSPACES}/${ws}/now-live`, undefined, { status: 204 })
    expect(await said(ws)).toEqual([])
    expect(await workspacesNowLive(s.db)).toEqual([])
    await s.merge(ws)
    expect(await s.live(home)).toEqual({ all: 'Home new' })
    expect(await s.live(down)).toBeUndefined()
  }, 60_000)
})
