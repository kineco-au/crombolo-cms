/**
 * Story 399: a site bundle staged into a workspace as a change, measured from a base.
 * The first staging from a source names its base; a merged staging becomes the
 * source's next base, so an editor's later edit to an item the bundle left alone is
 * kept, and one to an item it changed is a conflict. Nothing is deleted unless asked.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions, typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  MediaAccessRepository,
  PublicAccessRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { ChangeBundle, ChangeBundlePage } from '@crombolo/transfer'
import { dictionaryUdtOf, packCheckout } from '../packages/cli/src/support/site-bundle.ts'
import { fileClass } from '../packages/server/src/adapters/change-recording.ts'
import {
  fitDictionary,
  siteFileKey,
  siteStateOf,
  stagedDictionary,
} from '../packages/server/src/change-transfer.ts'
import { packChange } from '../packages/server/src/remote-changes.ts'
import { exportSite } from '../packages/server/src/site-file.ts'
import { answeredBy } from './support/as-jobs.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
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

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

/** The site's schema, one page type and its template, under `root`. */
const writeSite = (root: string, pageType = PAGE_TYPE) =>
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': pageType,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })

const DICTIONARY = (greeting: string) =>
  `import { dictionary } from '@crombolo/crombolo/content'\n\nexport default dictionary(${greeting})\n`

const FROM_SITE = `${BACKOFFICE}/crombolo/api/changes/from-site`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

interface Staged {
  workspace: string | null
  conflicts: Array<{ says: string }>
  pages: Array<{ key: string; name: string; action: string }>
  files: Array<{ path: string; class: string }>
  leftOut: string[]
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-staging-'))
  dirs.push(root)
  writeSite(root)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const send = (method: string, path: string, body?: unknown) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const publish = async (key: string) => {
    const response = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(response.status, await response.clone().text()).toBe(200)
  }
  const page = async (name: string, title: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: componentKey },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: title }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    await publish(key)
    return key
  }
  const read = async (key: string) =>
    (await (await h.call(`${V1}/document/${key}`)).json()) as {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ name: string }>
    }
  /** Sets a page's title or name in Main and publishes it, as an editor would. */
  const edit = async (key: string, change: { title?: string; name?: string }) => {
    const copy = await h.call(`${V1}/document/${key}`)
    const document = (await copy.json()) as {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ name: string }>
    }
    const saved = await send('PUT', `${V1}/document/${key}`, {
      ...document,
      values: change.title
        ? [{ alias: 'title', culture: null, segment: null, value: change.title }]
        : document.values,
      variants: document.variants.map((v) => ({ ...v, name: change.name ?? v.name })),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    await publish(key)
  }
  /** The site as a checkout would hold it now: a whole-site bundle. */
  const checkout = async () => {
    const out = join(mkdtempSync(join(root, 'out-')), 'site.tgz')
    await exportSite(db, h.server.config, { out, media: false })
    return new Uint8Array(readFileSync(out))
  }
  /** With `job`, asked for as the job of that key. */
  const stage = async (bytes: Uint8Array, query: string, token?: string, job?: string) => {
    const response = await answeredBy(
      h.server,
      new Request(`${ORIGIN}${FROM_SITE}?${query}`, {
        method: 'PUT',
        body: bytes as BodyInit,
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
          authorization: `Bearer ${token ?? (await h.bearer())}`,
        },
      }),
      job,
    )
    return {
      status: response.status,
      body: (await response.json()) as Staged & { message?: string },
    }
  }
  const merge = async (workspace: string) => {
    const merged = await send('POST', `${WORKSPACES}/${workspace}/publish`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
  }
  /** A change, packed, sent as a host sends one. */
  const putChange = async (change: ChangeBundle, query: string, token?: string) => {
    const bytes = packChange(change, new Map())
    const response = await answeredBy(
      h.server,
      new Request(`${ORIGIN}${BACKOFFICE}/crombolo/api/changes?${query}`, {
        method: 'PUT',
        body: bytes as BodyInit,
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
          authorization: `Bearer ${token ?? (await h.bearer())}`,
        },
      }),
    )
    return {
      status: response.status,
      body: (await response.json()) as {
        workspace?: string | null
        conflicts: Array<{ says: string }>
      },
    }
  }
  return { h, root, page, read, edit, checkout, stage, merge, putChange, typeKey, componentKey }
}

const titleOf = (doc: { values: Array<{ alias: string; value: unknown }> }) =>
  doc.values.find((v) => v.alias === 'title')?.value

describe(`a site bundle staged as a change (${dialectUnderTest})`, () => {
  test('measured from the source’s last merge: what the bundle left alone keeps the editor’s edit', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const first = await s.checkout()

    // The first staging from a source names its base.
    const refused = await s.stage(first, 'source=ci&into=CI')
    expect(refused.status).toBe(409)
    expect(refused.body.message).toContain('Nothing has been published from ci yet')

    await s.edit(home, { title: 'Draft' })
    const staged = await s.stage(first, 'source=ci&into=CI&base=now')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.pages).toEqual([{ key: home, name: 'Home', action: 'update' }])
    await s.merge(staged.body.workspace as string)
    expect(titleOf(await s.read(home))).toBe('Welcome')

    // The checkout changes the title; meanwhile an editor renames the page in Main.
    await s.edit(home, { title: 'Checkout' })
    const second = await s.checkout()
    await s.edit(home, { title: 'Welcome' })
    await s.edit(home, { name: 'Start' })
    const again = await s.stage(second, 'source=ci&into=CI')
    expect(again.status, JSON.stringify(again.body)).toBe(200)
    await s.merge(again.body.workspace as string)
    const now = await s.read(home)
    expect(titleOf(now)).toBe('Checkout')
    expect(now.variants[0]?.name).toBe('Start')

    // Both changed the title since the base: a conflict, and Main is left as it was.
    await s.edit(home, { title: 'Third' })
    const third = await s.checkout()
    await s.edit(home, { title: 'Editor' })
    const clash = await s.stage(third, 'source=ci&into=CI')
    expect(clash.status).toBe(409)
    expect(clash.body.conflicts.length).toBeGreaterThan(0)
    expect(titleOf(await s.read(home))).toBe('Editor')
  }, 60_000)

  test('waited for as a job, it is staged, refused and checked as it is without one (story 1257)', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const bundle = await s.checkout()
    await s.edit(home, { title: 'Draft' })
    const kinds: unknown[] = []
    for (const [query, status] of [
      ['source=ci&into=CI', 409],
      ['source=ci&into=CI&base=now&check=true', 200],
      ['source=ci&into=CI&base=now', 200],
    ] as const) {
      const job = await s.stage(bundle, query, undefined, `staging-${kinds.length}-job`)
      expect(job.status, JSON.stringify(job.body)).toBe(status)
      if (status === 200)
        expect(job.body.pages).toEqual([{ key: home, name: 'Home', action: 'update' }])
      kinds.push(job.body.workspace ?? null)
    }
    const { items } = await s.h.json<{
      items: Array<{ key: string; kind: string; state: string; workspace?: string }>
    }>(`${BACKOFFICE}/crombolo/api/changes/jobs`)
    expect(items.find(({ key }) => key === 'staging-2-job')).toMatchObject({
      kind: 'stage',
      state: 'done',
      workspace: kinds[2],
    })
    expect(items.find(({ key }) => key === 'staging-1-job')?.workspace).toBeUndefined()
  }, 60_000)

  test('a check says what it would do and changes nothing; only prune deletes', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const bundle = await s.checkout()
    const about = await s.page('About', 'About us')

    const kept = await s.stage(bundle, 'source=ci&into=CI&base=now&check=true')
    expect(kept.status, JSON.stringify(kept.body)).toBe(200)
    expect(kept.body.workspace).toBeNull()
    expect(kept.body.pages.some((p) => p.key === about)).toBe(false)

    const pruned = await s.stage(bundle, 'source=ci&into=CI&base=now&check=true&prune=true')
    expect(pruned.body.pages).toContainEqual({ key: about, name: 'About', action: 'delete' })
    const listed = (await (await s.h.call(WORKSPACES)).json()) as {
      items: Array<{ main?: boolean; state?: string }>
    }
    // Story 447: Main is listed first; no workspace was staged.
    expect(listed.items.filter((w) => !w.main && w.state !== 'published')).toEqual([])
  }, 60_000)

  test('a check names a page left public here, and with prune one that is not there any more (stories 1043 and 1045)', async () => {
    const s = await site()
    const [down, gone] = [await s.page('Down', 'Down'), await s.page('Gone', 'Gone')]
    const put = async (path: string, body: object) => {
      const done = await s.h.call(`${V1}/${path}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(done.status, await done.clone().text()).toBe(200)
    }
    await put(`document/${down}/unpublish`, { cultures: null })
    await put(`document/${gone}/move-to-recycle-bin`, {})
    const bundle = await s.checkout()
    await put(`recycle-bin/document/${gone}/restore`, { target: null })
    await s.edit(down, {})
    await s.edit(gone, {})

    const said = await s.stage(bundle, 'source=ci&into=CI&base=now&check=true&prune=true')
    expect(said.status, JSON.stringify(said.body)).toBe(200)
    expect(said.body.pages).toContainEqual({ key: down, name: 'Down', action: 'update' })
    expect(said.body.pages).toContainEqual({ key: gone, name: 'Gone', action: 'delete' })
  }, 60_000)

  test('carries who may see a page, set and taken away (story 604)', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const login = await s.page('Login', 'Sign in')
    const access = new PublicAccessRepository(s.h.server.db)
    const rule = { loginNode: login, errorNode: login, memberGroups: ['Gold'], memberUserNames: [] }
    await access.put(home, rule)
    await s.edit(login, { name: 'Members' })
    const closed = await s.checkout()
    const same = await s.stage(closed, 'source=ci&into=CI&base=now&check=true')
    expect(same.body.pages).toEqual([])
    expect(same.body.leftOut).toContain('earlier addresses of "Members"')

    await access.put(home, null)
    const open = await s.checkout()
    const staged = await s.stage(closed, 'source=ci&into=CI&base=now')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    await s.merge(staged.body.workspace as string)
    expect(await access.ruleOf(home)).toEqual(rule)

    // The source's next one has none: it is taken away here too.
    const next = await s.stage(open, 'source=ci&into=CI')
    expect(next.status, JSON.stringify(next.body)).toBe(200)
    await s.merge(next.body.workspace as string)
    expect(await access.ruleOf(home)).toBeNull()
  }, 60_000)

  test('carries who may see a media item, and leaves what it does not say (story 1222)', async () => {
    const s = await site()
    const { db } = s.h.server
    const types = new ContentTypeRepository(db, { kind: 'media' })
    const contentTypeKey = (await types.byAlias('Folder'))?.key as string
    const media = new DocumentRepository(db, {
      kind: 'media',
      nodeState: s.h.server.schema.nodeState,
    })
    const album = async (name: string) =>
      (
        await media.create({
          key: crypto.randomUUID(),
          contentTypeKey,
          parentKey: null,
          values: [],
          variants: [{ culture: null, segment: null, name }],
        })
      ).key
    const [shut, other] = [await album('Shut'), await album('Other')]
    const access = new MediaAccessRepository(db)
    const rule = (group: string) => ({
      publicRead: false,
      groups: [{ name: group, read: true, write: false }],
      newRead: null,
      newWrite: null,
    })
    await access.save({ nodeKey: shut, ...rule('Gold') })
    const bundle = await s.checkout()
    await access.remove(shut)
    await access.save({ nodeKey: other, ...rule('Silver') })
    const staged = await s.stage(bundle, 'source=ci&into=CI&base=now')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.leftOut).toEqual([])
    await s.merge(staged.body.workspace as string)
    const groups = async (key: string) =>
      (await access.byNodeKey(key))?.groups.map(({ name }) => name)
    expect(await groups(shut)).toEqual(['Gold'])
    expect(await groups(other)).toEqual(['Silver'])
    // The same again changes nothing, and with prune takes away nothing it doesn't name.
    const again = await s.stage(bundle, 'source=ci&into=CI&prune=true&check=true')
    expect(again.status, JSON.stringify(again.body)).toBe(200)
    expect(again.body.files).toEqual([])
    expect(await groups(other)).toEqual(['Silver'])
  }, 60_000)

  test('a checkout with no database is staged as its files: a definition changed, no page touched', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const checkout = mkdtempSync(join(s.root, 'checkout-'))
    writeSite(checkout, PAGE_TYPE.replace("name: 'Page'", "name: 'Plain page'"))
    const bundle = packCheckout(checkout, 'riverside')
    // A page type is a file under components/, carried with Install code (story 509).
    const refused = await s.stage(bundle, 'source=ci&into=CI&base=now')
    expect(refused.status).toBe(403)
    await giveAdminsInstallCode(s.h)
    const staged = await s.stage(bundle, 'source=ci&into=CI&base=now')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.pages).toEqual([])
    expect(staged.body.files.map((f) => f.path)).toEqual([
      'components/content-types/contentPage.type.ts',
    ])
    expect(staged.body.workspace).toEqual(expect.any(String))
  }, 60_000)

  test('an item the bundle lacks is kept unless prune (story 402)', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const make = async (name: string, translation: string) => {
      const made = await s.h.post(`${V1}/dictionary`, {
        name,
        parent: null,
        translations: [{ isoCode: 'en-US', translation }],
      })
      expect(made.status).toBe(201)
      return made.headers.get('umb-generated-resource') as string
    }
    const greeting = await make('Greeting', 'Hello')
    const bundle = await s.checkout()
    expect(
      (
        await s.h.put(`${V1}/dictionary/${greeting}`, {
          name: 'Greeting',
          translations: [{ isoCode: 'en-US', translation: 'Hi' }],
        })
      ).status,
    ).toBe(200)
    const footer = await make('Footer', 'Made here')

    const kept = await s.stage(bundle, 'source=ci&into=CI&base=now')
    expect(kept.status, JSON.stringify(kept.body)).toBe(200)
    await s.merge(kept.body.workspace as string)
    expect((await s.h.call(`${V1}/dictionary/${footer}`)).status).toBe(200)
    const back = (await (await s.h.call(`${V1}/dictionary/${greeting}`)).json()) as {
      translations: Array<{ translation: string }>
    }
    expect(back.translations[0]?.translation).toBe('Hello')

    const pruned = await s.stage(bundle, 'source=ci&into=CI&base=now&prune=true')
    expect(pruned.body.files.map((f) => f.path)).toEqual(['content/dictionary.jsonl'])
    const merge = (accept: string[]) =>
      s.h.call(`${WORKSPACES}/${pruned.body.workspace}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accept }),
      })
    const refused = await merge([])
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('dictionary-item-removed:Footer')
    expect((await merge(['dictionary-item-removed:Footer'])).status).toBe(200)
    expect((await s.h.call(`${V1}/dictionary/${footer}`)).status).toBe(404)
  }, 60_000)

  test("a checkout's dictionary is matched by name, and a language the site lacks is left out", async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const made = await s.h.post(`${V1}/dictionary`, {
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Hello' }],
    })
    const greeting = made.headers.get('umb-generated-resource') as string
    const checkout = mkdtempSync(join(s.root, 'checkout-'))
    writeSite(checkout)
    writeFileSync(
      join(checkout, 'dictionary.ts'),
      DICTIONARY("{ Greeting: { 'en-US': 'Hi there', 'fr-FR': 'Bonjour' } }"),
    )
    const staged = await s.stage(packCheckout(checkout, 'riverside'), 'source=ci&into=CI&base=now')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.leftOut).toContain('dictionary: Greeting (fr-FR)')
    await s.merge(staged.body.workspace as string)
    const items = (await (await s.h.call(`${V1}/dictionary?skip=0&take=50`)).json()) as {
      items: Array<{ id: string; name: string }>
    }
    expect(items.items.filter((i) => i.name === 'Greeting').map((i) => i.id)).toEqual([greeting])
    const now = (await (await s.h.call(`${V1}/dictionary/${greeting}`)).json()) as {
      translations: Array<{ isoCode: string; translation: string }>
    }
    expect(now.translations).toEqual([{ isoCode: 'en-US', translation: 'Hi there' }])

    writeFileSync(join(checkout, 'dictionary.ts'), DICTIONARY("{ Greeting: 'not a table' }"))
    expect(() => packCheckout(checkout, 'riverside')).toThrow('dictionary.ts cannot be read')
  }, 60_000)

  test('its dictionary is staged as the workspace keeps one, and merged by item', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const made = await s.h.post(`${V1}/dictionary`, {
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Hello' }],
    })
    expect(made.status).toBe(201)
    const item = made.headers.get('umb-generated-resource') as string
    const bundle = await s.checkout()
    const unchanged = await s.stage(bundle, 'source=ci&into=CI&base=now&check=true')
    expect(unchanged.body.files).toEqual([])
    expect(unchanged.body.leftOut).not.toContain('dictionary.udt')

    const changed = await s.h.put(`${V1}/dictionary/${item}`, {
      name: 'Greeting',
      translations: [{ isoCode: 'en-US', translation: 'Hi' }],
    })
    expect(changed.status).toBe(200)
    const staged = await s.stage(bundle, 'source=ci&into=CI&base=now')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.files.map((f) => f.path)).toEqual(['content/dictionary.jsonl'])
    await s.merge(staged.body.workspace as string)
    const now = (await (await s.h.call(`${V1}/dictionary/${item}`)).json()) as {
      translations: Array<{ isoCode: string; translation: string }>
    }
    expect(now.translations).toEqual([{ isoCode: 'en-US', translation: 'Hello' }])
  }, 60_000)

  test('one that changes a component needs Install code', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const bundle = await s.checkout()
    writeFileSync(
      join(s.root, 'components', 'content-types', 'contentPage.tsx'),
      'export default () => <main>v2</main>\n',
    )
    const refused = await s.stage(bundle, 'source=ci&into=CI&base=now')
    expect(refused.status).toBe(403)
    expect(refused.body.message).toBe('You may not stage this site here')
    expect(JSON.stringify(refused.body)).toContain('which an administrator gives to a group')
    expect(JSON.stringify(refused.body)).not.toContain('Crombolo.Remote')
  }, 60_000)
  test('a file no change may carry refuses the whole site, a value migration or a group file in any casing (story 657)', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    for (const [path, text] of [
      [
        'schema/migrations/0001-run.ts',
        "import { run } from './run.ts'\n\nexport default run([])\n",
      ],
      ['schema/User-Groups/admins.ts', 'export default {}\n'],
    ] as const) {
      const checkout = mkdtempSync(join(s.root, 'checkout-'))
      writeFiles(checkout, {
        'schema/schema.ts': SCHEMA_TS,
        [path]: text,
      })
      const refused = await s.stage(
        packCheckout(checkout, 'riverside'),
        'source=ci&into=CI&base=now',
      )
      expect(refused.status, `${path}: ${JSON.stringify(refused.body)}`).toBe(400)
      expect(JSON.stringify(refused.body), path).toContain(path)
      const listed = (await (await s.h.call(WORKSPACES)).json()) as {
        items: Array<{ name: string }>
      }
      expect(listed.items.map((w) => w.name)).not.toContain('CI')
    }
  }, 60_000)
})

describe(`a site's own member types, staged (story 680, ${dialectUnderTest})`, () => {
  const MEMBER_TYPE = (name: string) =>
    `import { memberType, textstring } from '@crombolo/crombolo/schema'\n\nexport const member = memberType({\n  name: '${name}',\n  properties: { nickname: { type: textstring, name: 'Nickname' } },\n})\n`

  test('are left out and named, and the rest staged', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const checkout = mkdtempSync(join(s.root, 'checkout-'))
    writeSite(checkout)
    writeFiles(checkout, {
      'schema/member-types/fan.type.ts': MEMBER_TYPE('Fan'),
      'schema/member-types/supporters/patron.type.ts': MEMBER_TYPE('Patron'),
    })
    writeFileSync(join(checkout, 'dictionary.ts'), DICTIONARY("{ Greeting: { 'en-US': 'Hi' } }"))
    const bundle = packCheckout(checkout, 'riverside')
    const line = "Member types can't be staged, so these were left out: Fan, Patron."
    for (const query of ['source=ci&into=CI&base=now&check=true', 'source=ci&into=CI&base=now']) {
      const staged = await s.stage(bundle, query)
      expect(staged.status, JSON.stringify(staged.body)).toBe(200)
      const body = staged.body as Staged & {
        memberTypes: string[]
        notes?: Array<{ says: string }>
      }
      expect(body.memberTypes, query).toEqual(['Fan', 'Patron'])
      expect(
        body.notes?.map((n) => n.says),
        query,
      ).toContain(line)
      expect(body.files.length, query).toBeGreaterThan(0)
      expect(
        body.files.some((f) => f.path.includes('member-types')),
        query,
      ).toBe(false)
      expect(
        body.leftOut.some((p) => p.includes('member-types')),
        query,
      ).toBe(false)
    }
    const workspace = (
      (await (await s.h.call(WORKSPACES)).json()) as { items: Array<{ key: string; name: string }> }
    ).items.find((w) => w.name === 'CI')?.key as string
    await s.merge(workspace)
    expect(existsSync(join(s.root, 'schema', 'member-types'))).toBe(false)
  }, 60_000)

  test('a packed change carrying one is taken without it, naming it (story 1204)', async () => {
    const s = await site()
    const path = 'schema/member-types/fan.type.ts'
    const taken = await s.putChange(
      {
        key: crypto.randomUUID(),
        name: 'From elsewhere',
        kind: 'merge',
        madeBy: null,
        createdAt: new Date().toISOString(),
        source: 'elsewhere',
        depends: [],
        files: [
          {
            path,
            kind: 'definition',
            class: fileClass(path, null, MEMBER_TYPE('Fan')),
            before: null,
            after: MEMBER_TYPE('Fan'),
            lastChange: null,
          },
        ],
        media: [],
        pages: [],
      } as ChangeBundle,
      'stage=true',
    )
    expect(taken.status, JSON.stringify(taken.body)).toBe(200)
    expect(taken.body).toMatchObject({ workspace: null, nothingToDo: true, leftOut: [path] })
    expect(JSON.stringify(taken.body)).toContain(`${path}\\" is a member type`)
    expect(existsSync(join(s.root, path))).toBe(false)
    const listed = (await (await s.h.call(WORKSPACES)).json()) as {
      items: Array<{ name: string; state: string }>
    }
    expect(listed.items.filter((w) => w.state === 'open').map((w) => w.name)).not.toContain(
      'From elsewhere',
    )
  }, 60_000)
})

describe(`a staged change needing what the site lacks (story 403, ${dialectUnderTest})`, () => {
  const made = (
    page: Partial<ChangeBundlePage> & { contentTypeKey: string; contentTypeAlias: string },
  ) =>
    ({
      key: crypto.randomUUID(),
      name: 'From elsewhere',
      kind: 'merge',
      madeBy: null,
      createdAt: new Date().toISOString(),
      source: 'elsewhere',
      depends: [],
      files: [],
      media: [],
      pages: [
        {
          key: crypto.randomUUID(),
          kind: 'document',
          action: 'create',
          parentKey: null,
          before: null,
          after: { name: 'Gig', values: [], published: false },
          rule: null,
          lastChange: null,
          ...page,
        },
      ],
    }) as ChangeBundle

  test('is refused with a 409 naming it, staged or checked, and nothing is staged', async () => {
    const s = await site()
    const change = made({ contentTypeKey: crypto.randomUUID(), contentTypeAlias: 'event' })
    for (const query of ['stage=true', 'check=true', '']) {
      const refused = await s.putChange(change, query)
      expect(refused.status, query).toBe(409)
      expect(JSON.stringify(refused.body), query).toContain(
        '\\"Gig\\" needs the document type \\"event\\", which this site does not have.',
      )
    }
    const listed = (await (await s.h.call(WORKSPACES)).json()) as {
      items: Array<{ main?: boolean; state?: string }>
    }
    // Story 447: Main is listed first; no workspace was staged.
    expect(listed.items.filter((w) => !w.main && w.state !== 'published')).toEqual([])
  }, 60_000)

  test('a block element type the site lacks is refused too', async () => {
    const s = await site()
    const block = crypto.randomUUID()
    const blocks = await s.putChange(
      made({
        contentTypeKey: s.typeKey,
        contentTypeAlias: 'contentPage',
        after: {
          name: 'Gig',
          published: false,
          values: [
            {
              alias: 'title',
              culture: null,
              segment: null,
              value: JSON.stringify({ contentData: [{ contentTypeKey: block }] }),
            },
          ],
        },
      }),
      'stage=true',
    )
    expect(blocks.status).toBe(409)
    expect(JSON.stringify(blocks.body)).toContain(`a block's element type (${block})`)
  }, 60_000)

  test('a type this site has by its alias, under another key, is staged with this site’s', async () => {
    const s = await site()
    const staged = await s.putChange(
      made({ contentTypeKey: crypto.randomUUID(), contentTypeAlias: 'contentPage' }),
      'stage=true',
    )
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    expect(staged.body.workspace).toEqual(expect.any(String))
  }, 60_000)
})

describe("a bundle's dictionary, fitted and measured (story 402)", () => {
  const line = (key: string, name: string, translations: Record<string, string> = {}) =>
    JSON.stringify({
      key,
      name,
      parentKey: null,
      translations: Object.entries(translations).map(([isoCode, translation]) => ({
        isoCode,
        translation,
      })),
    })
  const A = '00000000-0000-4000-8000-00000000000a'
  const B = '00000000-0000-4000-8000-00000000000b'
  const C = '00000000-0000-4000-8000-00000000000c'

  test('an item is matched to the site’s by name, and a language it lacks is dropped', () => {
    const fitted = fitDictionary(
      `${line(A, 'Greeting', { 'en-US': 'Hi', 'fr-FR': 'Salut' })}\n`,
      [{ key: B, name: 'Greeting' }],
      new Set(['en-us']),
    )
    expect(fitted.dropped).toEqual(['dictionary: Greeting (fr-FR)'])
    expect(JSON.parse(fitted.lines.trim())).toMatchObject({ key: B, name: 'Greeting' })
  })

  test('what the base has and the bundle lacks is kept, unless prune', () => {
    const bundle = `${line(A, 'Greeting')}\n`
    const base = `${line(A, 'Greeting')}\n${line(C, 'Footer')}\n`
    expect(stagedDictionary(bundle, base, false)).toContain('Footer')
    expect(stagedDictionary(bundle, base, true)).not.toContain('Footer')
    expect(stagedDictionary(bundle, null, false)).toBe(bundle)
  })

  test("a checkout's dictionary becomes a bundle's, keyed by name", () => {
    expect(
      dictionaryUdtOf(DICTIONARY("{ Greeting: { 'en-US': 'Hello' } }"), 'dictionary.ts'),
    ).toContain('Greeting')
  })
})

describe('a site bundle, read as a change', () => {
  test('its sections and start-up files are kept where a workspace keeps its files', () => {
    expect(siteFileKey('schema/schema.ts')).toBe('schema/schema.ts')
    expect(siteFileKey('components/content-types/contentPage.tsx')).toBe(
      'components/content-types/contentPage.tsx',
    )
    expect(siteFileKey('styles/site.css')).toBe('stylesheets/site.css')
    expect(siteFileKey('scripts/site.js')).toBe('scripts/site.js')
    expect(siteFileKey('code/server.ts')).toBe('site/server.ts')
    expect(siteFileKey('code/package.json')).toBe('site/package.json')
    for (const never of ['.env', 'src/.ENV.local', 'node_modules/a/index.js', 'Schema/a.ts'])
      expect(siteFileKey(`code/${never}`)).toBeUndefined()
    expect(siteFileKey('code/crombolo.config.ts')).toBe('site/crombolo.config.ts')
    expect(siteFileKey('code/routes/api/hello.ts')).toBe('site/routes/api/hello.ts')
    expect(siteFileKey('dictionary.udt')).toBeUndefined()
  })

  test('a node is the state a change carries: its names, values and whether it is live', () => {
    expect(
      siteStateOf({
        key: 'k',
        kind: 'document',
        contentType: { key: 't', alias: 'contentPage' },
        parent: null,
        sortOrder: 0,
        variants: [
          { culture: 'en-US', segment: null, name: 'Home', published: true },
          { culture: 'da-DK', segment: null, name: 'Hjem', published: false },
        ],
        values: [{ property: 'title', culture: 'en-US', segment: null, editor: 'x', value: 'Hi' }],
      }),
    ).toEqual({
      name: 'Home',
      names: { 'en-US': 'Home', 'da-DK': 'Hjem' },
      values: [{ alias: 'title', culture: 'en-US', segment: null, value: 'Hi' }],
      published: true,
      // Story 793: in the languages it is live in, where that is some of them.
      live: ['en-US'],
    })
  })
})

// Story 658: someone with Apply changes stages only into a workspace they are in.
describe(`a change staged into someone else's workspace (story 658, ${dialectUnderTest})`, () => {
  const change = (typeKey: string): ChangeBundle =>
    ({
      key: crypto.randomUUID(),
      name: 'From elsewhere',
      kind: 'merge',
      madeBy: null,
      createdAt: new Date().toISOString(),
      source: 'elsewhere',
      depends: [],
      files: [],
      media: [],
      pages: [
        {
          key: crypto.randomUUID(),
          kind: 'document',
          action: 'create',
          parentKey: null,
          before: null,
          after: { name: 'Gig', values: [], published: false },
          rule: null,
          lastChange: null,
          contentTypeKey: typeKey,
          contentTypeAlias: 'contentPage',
        },
      ],
    }) as ChangeBundle

  test('is not staged into it, does not discard it, and does not open it', async () => {
    const s = await site()
    await s.page('Home', 'Welcome')
    const groups = new UserGroupRepository(s.h.server.db)
    const editors = await groups.byAlias('editor')
    await groups.save({
      ...(editors as NonNullable<typeof editors>),
      permissions: [...(editors?.permissions ?? []), RemotePermissions.ApplyChanges],
    })
    const other = await (await signInAsGroup(s.h, 'editor')).bearer()
    const workspaces = new WorkspaceRepository(s.h.server.db)

    // A workspace of the administrator's own, open to work in.
    const made = await s.h.post(WORKSPACES, { name: 'Spring sale' })
    const { key: spring } = (await made.json()) as { key: string }
    const bundle = await s.checkout()
    const into = await s.stage(bundle, `source=ci&into=${spring}&base=now`, other)
    expect(into.status, JSON.stringify(into.body)).toBe(200)
    expect(into.body.workspace).not.toBe(spring)
    expect((await workspaces.byKey(spring))?.stagedChanges ?? null).toBeNull()

    // The administrator's own staging from a source is kept, and the other is staged beside it.
    const mine = await s.stage(bundle, 'source=nightly&into=Nightly&base=now')
    expect(mine.status, JSON.stringify(mine.body)).toBe(200)
    const beside = await s.stage(bundle, 'source=nightly&into=Nightly&base=now', other)
    expect(beside.status, JSON.stringify(beside.body)).toBe(200)
    expect((await workspaces.byKey(mine.body.workspace as string))?.state).toBe('open')
    expect(JSON.stringify(beside.body)).toContain('staged beside it')

    // A staged change of the administrator's is not added to, nor opened, by the other.
    const staged = await s.putChange(change(s.typeKey), 'stage=true')
    expect(staged.status, JSON.stringify(staged.body)).toBe(200)
    const theirs = staged.body.workspace as string
    const added = await s.putChange(
      change(s.typeKey),
      `stage=true&into=${theirs}&editable=true`,
      other,
    )
    expect(added.status).toBe(404)
    const after = await workspaces.byKey(theirs)
    expect(after?.stagedChanges).toHaveLength(1)
    expect(after?.stagedReadOnly).toBe(true)
  }, 60_000)
})
