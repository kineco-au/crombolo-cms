/**
 * Story 793, "From another site": what arrives in a workspace from another copy of the site goes
 * live here only as it was live there. A page that was not is staged down and named, never
 * dropped, a whole site moved through a workspace included.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import type { ChangeBundle } from '@crombolo/transfer'
import { packChange } from '../packages/server/src/remote-changes.ts'
import { exportSite } from '../packages/server/src/site-file.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { timesLeft } from './support/page-times.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { untar } from './support/tar.ts'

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
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const EN = 'en-US'
const DA = 'da-DK'

const type = (
  alias: string,
  n: number,
  varies: boolean,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  key: '6f1d3c2a-0793-4a1e-9b2f-1c0d7000000${n}',
  name: '${alias}',
  allowAtRoot: true,
  variesByCulture: ${varies},
  properties: { title: { type: textstring, name: 'Title', variesByCulture: ${varies} } },
})
`

type Words = string | Record<string, string>
type Bytes = Uint8Array<ArrayBuffer>
interface Staged {
  workspace: string
  conflicts: Array<{ says: string }>
  notes?: Array<{ says: string }>
  code?: string
  title?: string
  message?: string
}

const entries = (words: Words) =>
  typeof words === 'string'
    ? [[null, words] as const]
    : Object.entries(words).map(([culture, word]) => [culture, word] as const)

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'from-another-site-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': type('contentPage', 1, false),
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/languagePage.type.ts': type('languagePage', 2, true),
    'components/content-types/languagePage.tsx': 'export default () => <main />\n',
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
    },
    keepDatabase: false,
  })
  open.push(h)
  const db = h.server.db
  const send = async (
    method: string,
    path: string,
    body?: unknown,
    workspace?: string,
    status = 200,
  ) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.status, `${method} ${path} ${await response.clone().text()}`).toBe(status)
    return response
  }
  await send(
    'POST',
    `${V1}/language`,
    { isoCode: DA, name: 'Danish', isDefault: false, isMandatory: false, fallbackIsoCode: null },
    undefined,
    201,
  )
  await send('PUT', `${V1}/language/${EN}`, {
    name: 'English',
    isDefault: true,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const types = new ContentTypeRepository(db)
  const model = (words: Words) => ({
    values: entries(words).map(([culture, value]) => ({
      alias: 'title',
      culture,
      segment: null,
      value,
    })),
    variants: entries(words).map(([culture, name]) => ({ culture, segment: null, name })),
  })
  const publish = (key: string, cultures: ReadonlyArray<string | null> = [null]) =>
    send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
  const page = async (words: Words, live: ReadonlyArray<string | null> = [null], ws?: string) => {
    const alias = typeof words === 'string' ? 'contentPage' : 'languagePage'
    const made = await send(
      'POST',
      `${V1}/document`,
      { documentType: { id: (await types.byAlias(alias))?.key }, parent: null, ...model(words) },
      ws,
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    if (live.length > 0 && !ws) await publish(key, live)
    return key
  }
  const save = (key: string, words: Words, ws?: string) =>
    send('PUT', `${V1}/document/${key}`, model(words), ws)
  const unpublish = (key: string, ws?: string) =>
    send('PUT', `${V1}/document/${key}/unpublish`, { cultures: null }, ws)
  const opened = async (name: string) =>
    ((await (await send('POST', WORKSPACES, { name }, undefined, 201)).json()) as { key: string })
      .key
  /** Merged with everything it asks accepted; what it says goes where, by name. */
  const merge = async (ws: string) => {
    const plan = (await (await send('GET', `${WORKSPACES}/${ws}/publish`)).json()) as {
      pages: Array<{ name: string; publish: unknown; stays: unknown; arrives?: true }>
      findings: Array<{ id: string }>
    }
    await send('POST', `${WORKSPACES}/${ws}/publish`, { accept: plan.findings.map((f) => f.id) })
    return plan.pages
  }
  const docs = () => new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const live = async (key: string) => {
    const found = (await docs().loadPublished()).find((p) => p.key === key)
    return (
      found &&
      Object.fromEntries(
        found.values.filter((v) => v.alias === 'title').map((v) => [v.culture ?? 'all', v.value]),
      )
    )
  }
  const saved = async (key: string) =>
    Object.fromEntries(
      ((await docs().byKey(key))?.values ?? []).map((v) => [v.culture ?? 'all', v.value]),
    )
  const whole = async (drafts = false) => {
    const out = join(mkdtempSync(join(root, 'out-')), 'site.tgz')
    await exportSite(db, h.server.config, { out, media: false, ...(drafts ? { drafts } : {}) })
    return new Uint8Array(readFileSync(out)) as Bytes
  }
  const put = async (path: string, bytes: Bytes, status = 200) => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: 'PUT',
        body: bytes,
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
          authorization: `Bearer ${await h.bearer()}`,
        },
      }),
    )
    expect(response.status, await response.clone().text()).toBe(status)
    return (await response.json()) as Staged
  }
  /** A change's bundle, the last one's unless named. */
  const change = async (id?: string) => {
    const { items } = (await (await send('GET', CHANGES)).json()) as {
      items: Array<{ id: string }>
    }
    const taken = await h.server.fetch(
      new Request(`${ORIGIN}${CHANGES}/${id ?? items[0]?.id}/bundle`, {
        headers: { authorization: `Bearer ${await h.bearer()}` },
      }),
    )
    expect(taken.status, await taken.clone().text()).toBe(200)
    return new Uint8Array(await taken.arrayBuffer()) as Bytes
  }
  return {
    h,
    send,
    publish,
    page,
    save,
    unpublish,
    opened,
    merge,
    docs,
    live,
    saved,
    whole,
    put,
    change,
  }
}

type Site = Awaited<ReturnType<typeof site>>
const said = (staged: Staged) => (staged.notes ?? []).map((n) => n.says).join('\n')

/** Every page of a site: live, down, live with a newer draft, and in languages. */
async function filled(s: Site) {
  const keys = {
    home: await s.page('Home'),
    down: await s.page('Down', []),
    newer: await s.page('Newer'),
    words: await s.page({ [EN]: 'Words', [DA]: 'Ord' }, [EN]),
  }
  await s.save(keys.newer, 'Not yet')
  return { keys }
}

const STAGE = '?source=live&into=Restore&base=now'

describe(`a whole site through a workspace (${dialectUnderTest}, story 793)`, () => {
  for (const prune of [false, true])
    test(`each page arrives as it was, none dropped, in each language${prune ? ', in place of the site here' : ''}`, async () => {
      aboutMain('1123')
      const source = await site()
      const { keys } = await filled(source)
      const bytes = await source.whole()
      const target = await site()
      const own = await target.page('Own')
      const staged = await target.put(
        `${CHANGES}/from-site${STAGE}${prune ? '&prune=true' : ''}`,
        bytes,
      )
      expect(staged.conflicts).toEqual([])
      expect(said(staged)).toContain('arrive')
      expect(said(staged)).toContain('Down')
      const pages = await target.merge(staged.workspace)
      expect(pages.find((p) => p.name === 'Down')).toMatchObject({ publish: null, arrives: true })

      expect(await target.live(keys.home)).toEqual({ all: 'Home' })
      expect(await target.live(keys.down)).toBeUndefined()
      expect(await target.saved(keys.down)).toEqual({ all: 'Down' })
      // Its newer draft stays where it is: what was live is what goes live.
      expect(await target.live(keys.newer)).toEqual({ all: 'Newer' })
      expect((await target.docs().byKey(keys.newer))?.edited).toBe(false)
      expect(await target.live(keys.words)).toEqual({ [EN]: 'Words' })
      expect(await target.saved(keys.words)).toEqual({ [EN]: 'Words', [DA]: 'Ord' })
      expect((await target.live(own)) === undefined).toBe(prune)
    }, 90_000)

  test('a file of drafts carries what is live beside them, and never puts a draft live', async () => {
    aboutMain('1123')
    const source = await site()
    const { keys } = await filled(source)
    const bytes = await source.whole(true)
    const target = await site()
    const staged = await target.put(`${CHANGES}/from-site${STAGE}&prune=true`, bytes)
    await target.merge(staged.workspace)
    expect(await target.live(keys.newer)).toEqual({ all: 'Newer' })
    expect(await target.live(keys.down)).toBeUndefined()
  }, 90_000)
})

describe(`a change from another site (${dialectUnderTest}, story 793)`, () => {
  test('a page made and not live there arrives down and named, live once brought back', async () => {
    aboutMain('1123')
    const source = await site()
    const draft = await source.page('Easter offers', [])
    const bytes = await source.change()
    const target = await site()
    const staged = await target.put(`${CHANGES}?stage=true&editable=true`, bytes)
    expect(said(staged)).toContain('not live: Easter offers')
    const answer = await target.send('GET', `${WORKSPACES}/${staged.workspace}/live/${draft}`)
    expect(await answer.json()).toMatchObject({ made: false, live: false, was: false })
    await target.merge(staged.workspace)
    expect(await target.live(draft)).toBeUndefined()

    const other = await site()
    const again = await other.put(`${CHANGES}?stage=true&editable=true`, bytes)
    const back = await other.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/publishing/bring-back`,
      { page: draft },
      again.workspace,
    )
    expect(await back.json()).toMatchObject({ outcome: 'done' })
    await other.merge(again.workspace)
    expect(await other.live(draft)).toEqual({ all: 'Easter offers' })
  }, 90_000)

  test('a page live there with a newer draft goes live as it was, and a take-down comes down', async () => {
    const source = await site()
    const ws = await source.opened('Made')
    const news = await source.page('News', [], ws)
    await source.merge(ws)
    const made = await source.change()
    const next = await source.opened('Next')
    await source.save(news, 'News two', next)
    await source.merge(next)
    // A draft saved in Main since is not part of what is live there.
    await source.save(news, 'Not yet')
    const { items } = (await (await source.send('GET', CHANGES)).json()) as {
      items: Array<{ id: string; name: string | null }>
    }
    const second = items.find((i) => (i.name ?? '').includes('Next'))?.id
    const updated = await source.change(second)
    const away = await source.opened('Away')
    await source.unpublish(news, away)
    await source.merge(away)
    const takenDown = await source.change()

    const target = await site()
    const first = await target.put(`${CHANGES}?stage=true`, made)
    await target.merge(first.workspace)
    expect(await target.live(news)).toEqual({ all: 'News' })
    const then = await target.put(`${CHANGES}?stage=true`, updated)
    await target.merge(then.workspace)
    expect(await target.live(news)).toEqual({ all: 'News two' })

    const down = await target.put(`${CHANGES}?stage=true`, takenDown)
    await target.merge(down.workspace)
    expect(await target.live(news)).toBeUndefined()
  }, 90_000)

  test('a time a change of 0.117.0 carries is left out and said, to come or passed (story 1122)', async () => {
    const source = await site()
    const ws = await source.opened('Launch')
    const launch = await source.page('Launch', [], ws)
    await source.merge(ws)
    const json = untar(await source.change()).get('change.json')
    const carried = JSON.parse(new TextDecoder().decode(json)) as ChangeBundle
    const page = carried.pages.find((p) => p.key === launch)
    expect(page?.after && 'schedule' in page.after).toBe(false)
    if (page?.after)
      page.after.schedule = [
        {
          culture: null,
          publishTime: '2020-03-01T09:00:00.000Z',
          unpublishTime: '2031-03-01T09:00:00.000Z',
        },
      ]
    const target = await site()
    const staged = await target.put(
      `${CHANGES}?stage=true`,
      new Uint8Array(packChange(carried, new Map())) as Bytes,
    )
    expect(said(staged)).toContain(
      '“Launch” was to go live on 2020-03-01 09:00 UTC. That has passed, so the time was left out.',
    )
    expect(said(staged)).toContain(
      '“Launch” was to come down on 2031-03-01 09:00 UTC. Schedule this change to keep that time.',
    )
    await target.merge(staged.workspace)
    expect(await target.live(launch)).toEqual({ all: 'Launch' })
    expect(await timesLeft(target.h.server.db)).toBe(0)
  }, 90_000)
})
