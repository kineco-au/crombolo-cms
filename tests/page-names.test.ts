/**
 * Story 739: two pages of one name beside each other. A site never takes a change that a copy
 * of it with the same history must refuse, so a page made, renamed or moved beside one of its
 * name takes a free one. Two sites cannot share one Postgres schema in a test, so the source
 * runs first and its changes are taken as bytes. Before 0.108.0 the second of two merged on one
 * site kept its name, and its change was refused on a copy: `calledAsBefore` makes such a pair.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  DocumentRepository,
  namesOnArrival,
  pagesOfOneName,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { exportBundle, importBundle } from '@crombolo/transfer'
import { unpackChange } from '../packages/server/src/remote-changes.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}, 30_000)

interface Bytes {
  bytes: Uint8Array
  sha: string
}
interface Staged {
  workspace: string | null
  conflicts: Array<{ says: string }>
}

/** One copy of the site, with no pages. */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'page-names-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      publicDir: join(root, 'public'),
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
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.ok, `${method} ${path} ${await response.clone().text()}`).toBe(true)
    return response
  }
  const remote = async (path: string, init: RequestInit = {}) => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
    return response
  }
  const make = (
    name: string,
    options: { workspace?: string; parent?: string; title?: string; live?: boolean } = {},
  ) => {
    const id = crypto.randomUUID()
    return send(
      'POST',
      `${V1}/document`,
      {
        id,
        documentType: { id: typeKey },
        parent: options.parent ? { id: options.parent } : null,
        values: options.title
          ? [{ alias: 'title', culture: null, segment: null, value: options.title }]
          : [],
        variants: [{ culture: null, segment: null, name }],
      },
      options.workspace,
    ).then(async (response) => {
      if (options.live !== false) await publish(id, options.workspace)
      return { id, response }
    })
  }
  const publish = (id: string, workspace?: string) =>
    send(
      'PUT',
      `${V1}/document/${id}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
  const read = async (id: string, workspace?: string) =>
    (await (await send('GET', `${V1}/document/${id}`, undefined, workspace)).json()) as {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ culture: string | null; name: string; state: string }>
    }
  const nameOf = async (id: string, workspace?: string) =>
    (await read(id, workspace)).variants[0]?.name
  const rename = async (id: string, name: string, workspace?: string) => {
    const page = await read(id, workspace)
    return send(
      'PUT',
      `${V1}/document/${id}`,
      { ...page, variants: page.variants.map(({ culture }) => ({ culture, segment: null, name })) },
      workspace,
    )
  }
  const save = async (id: string, title: string, workspace?: string) => {
    const page = await read(id, workspace)
    const values = [{ alias: 'title', culture: null, segment: null, value: title }]
    return send('PUT', `${V1}/document/${id}`, { ...page, values }, workspace)
  }
  const move = (id: string, target: string | null, workspace?: string) =>
    send('PUT', `${V1}/document/${id}/move`, { target: target ? { id: target } : null }, workspace)
  const opened = async (name: string) =>
    ((await (await send('POST', WORKSPACES, { name })).json()) as { key: string }).key
  const mergeAnswer = (key: string, accept: string[] = []) =>
    h.post(`${WORKSPACES}/${key}/merge`, { accept })
  const merge = async (key: string, accept: string[] = []) => {
    const response = await mergeAnswer(key, accept)
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json()) as {
      changeId: string
      merged: Array<{ key: string; name: string }>
      warnings?: string[]
    }
  }
  /** The change that made a page here, by its id. */
  const changeOf = async (page: string) =>
    (
      await db.q
        .selectFrom('content_transfer_change')
        .select('run_id')
        .where('node_key', '=', page)
        .where('action', '=', 'create')
        .executeTakeFirst()
    )?.run_id
  /** A change made here, as its bundle's bytes. */
  const take = async (id: string): Promise<Bytes> => {
    const response = await remote(`changes/${id}/bundle`)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sha: response.headers.get('crombolo-sha256') as string,
    }
  }
  const stage = async (change: Bytes, into?: string): Promise<Staged> => {
    const response = await remote(`changes?stage=true${into ? `&into=${into}` : ''}`, {
      method: 'PUT',
      body: change.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': change.sha, 'content-type': 'application/gzip' },
    })
    return (await response.json()) as Staged
  }
  const documents = new DocumentRepository(db)
  /** The names below a page, or at the top level, in order. */
  const below = async (parent: string | null = null) =>
    (await documents.children(parent, 0, 100)).items.map((node) => node.text)
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  return {
    h,
    db,
    documents,
    typeKey,
    send,
    remote,
    make,
    publish,
    read,
    nameOf,
    rename,
    save,
    move,
    opened,
    merge,
    mergeAnswer,
    changeOf,
    take,
    stage,
    below,
    close,
  }
}

const toasts = (response: Response) =>
  (
    JSON.parse(response.headers.get('umb-notifications') ?? '[]') as Array<{
      type: string
      message: string
    }>
  ).flatMap((n) => (n.type === 'Warning' ? [n.message] : []))
const said = (asked: string, name: string) =>
  `There is already a page called "${asked}" there, so this one is called "${name}".`

type Site = Awaited<ReturnType<typeof site>>

/** A change's pages, read from its bundle. */
async function pagesIn({ bytes }: Bytes) {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'page-names-change-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'change.tgz'), bytes)
  return (await unpackChange(join(dir, 'change.tgz'))).change.pages
}

/** Pages made in a workspace of their own each and merged, as the changes they made. */
async function mergedOneByOne(source: Site, names: string[]) {
  const pages: string[] = []
  const changes: Bytes[] = []
  for (const [n, name] of names.entries()) {
    const workspace = await source.opened(`Workspace ${n + 1}`)
    pages.push((await source.make(name, { workspace })).id)
    changes.push(await source.take((await source.merge(workspace)).changeId))
  }
  return { pages, changes }
}

/** Two pages of one name as a site from before had them: the second's version says so too. */
async function calledAsBefore(source: Site, page: string, name: string) {
  const node = await source.documents.nodes.byKey(page)
  for (const table of ['node', 'content_version'] as const)
    await source.db.q
      .updateTable(table)
      .set({ text: name })
      .where(table === 'node' ? 'id' : 'node_id', '=', node?.id as number)
      .execute()
}

const arrive = async (target: Site, change: Bytes, into?: string) => {
  const staged = await target.stage(change, into)
  expect(staged.conflicts).toEqual([])
  if (!into) await target.merge(staged.workspace as string)
  return staged
}

describe(`a page beside one of its name (${dialectUnderTest})`, () => {
  test('made in Main or saved with its name, it takes a free one, and its answer says so', async () => {
    const here = await site()
    const first = await here.make('Team')
    const second = await here.make('team')
    expect(toasts(second.response)).toEqual([said('team', 'team (1)')])
    const third = await here.make('Team')
    expect(await here.below()).toEqual(['Team', 'team (1)', 'Team (2)'])
    expect(toasts(first.response)).toEqual([])

    const other = await here.make('Other')
    const renamed = await here.rename(other.id, 'Team')
    expect(toasts(renamed)).toEqual([said('Team', 'Team (3)')])
    // Asked for again by a form that still says so, it is the page's own.
    expect(toasts(await here.rename(other.id, 'Team'))).toEqual([said('Team', 'Team (3)')])
    expect(await here.nameOf(other.id)).toBe('Team (3)')
    await here.rename(first.id, 'Staff')
    expect(toasts(await here.rename(third.id, 'Team'))).toEqual([])
    // Elsewhere the name is free, and what is in the recycle bin has none.
    const below = await here.make('Team', { parent: first.id })
    expect(await here.nameOf(below.id)).toBe('Team')
    await here.send('PUT', `${V1}/document/${third.id}/move-to-recycle-bin`, {})
    expect(await here.nameOf((await here.make('Team')).id)).toBe('Team')
    const restored = await here.send('PUT', `${V1}/recycle-bin/document/${third.id}/restore`, {})
    expect(toasts(restored)).toEqual([said('Team', 'Team (2)')])
    expect(await here.nameOf(third.id)).toBe('Team (2)')
  }, 30_000)

  test('two there already keep their names, whatever else of them is saved', async () => {
    const here = await site()
    await here.make('Team')
    const second = await here.make('Staff')
    await calledAsBefore(here, second.id, 'Team')
    const saved = await here.save(second.id, 'A title')
    expect(toasts(saved)).toEqual([])
    await here.publish(second.id)
    await here.send('PUT', `${V1}/document/sort`, {
      parent: null,
      sorting: [{ id: second.id, sortOrder: 0 }],
    })
    expect((await here.below()).sort()).toEqual(['Team', 'Team'])
    const workspace = await here.opened('Spring')
    await here.save(second.id, 'Another', workspace)
    await here.merge(workspace)
    expect((await here.below()).sort()).toEqual(['Team', 'Team'])

    expect(await pagesOfOneName(here.db)).toEqual([
      { name: 'Team', culture: null, place: '/', pages: expect.any(Array) },
    ])
    await here.rename(second.id, 'Staff')
    expect(await pagesOfOneName(here.db)).toEqual([])
  }, 30_000)

  test('moved beside one, it takes a free name, live where it was live as it stood', async () => {
    const here = await site()
    const about = await here.make('About')
    await here.make('Team', { parent: about.id })
    const live = await here.make('Team')
    const moved = await here.move(live.id, about.id)
    expect(toasts(moved)).toEqual([said('Team', 'Team (1)')])
    expect((await here.read(live.id)).variants[0]).toMatchObject({
      name: 'Team (1)',
      state: 'Published',
    })
    // One with something unpublished keeps that to itself: its name waits with it.
    const edited = await here.make('Team')
    await here.save(edited.id, 'Not yet')
    await here.move(edited.id, about.id)
    expect((await here.read(edited.id)).variants[0]).toMatchObject({
      name: 'Team (2)',
      state: 'PublishedPendingChanges',
    })
    expect(await here.below(about.id)).toEqual(['Team', 'Team (1)', 'Team (2)'])
  }, 30_000)

  test('rolled back to a name a page there has since, it takes a free one', async () => {
    const here = await site()
    const page = await here.make('Team')
    const versions = (await here.documents.versions(page.id)).map((v) => v.id)
    await here.rename(page.id, 'Staff')
    await here.make('Team')
    const back = await here.send('POST', `${V1}/document-version/${versions[0]}/rollback`)
    expect(toasts(back)).toEqual([said('Team', 'Team (1)')])
    expect(await here.nameOf(page.id)).toBe('Team (1)')
    expect(await here.below()).toEqual(['Team (1)', 'Team'])
  }, 30_000)

  test('in a workspace, beside Main’s and its own as the workspace has them', async () => {
    const here = await site()
    const main = await here.make('Team')
    const workspace = await here.opened('Spring')
    const made = await here.make('Team', { workspace })
    expect(toasts(made.response)).toEqual([said('Team', 'Team (1)')])
    await here.rename(main.id, 'Staff', workspace)
    expect(await here.nameOf((await here.make('Team', { workspace })).id, workspace)).toBe('Team')
    expect(await here.nameOf((await here.make('Staff', { workspace })).id, workspace)).toBe(
      'Staff (1)',
    )
    // Moved away or waiting to go, a page of Main's is not beside it there.
    const about = await here.make('About', { workspace })
    await here.move(main.id, about.id, workspace)
    expect(await here.nameOf((await here.make('Staff', { workspace })).id, workspace)).toBe('Staff')
    expect(
      await here.nameOf((await here.make('Staff', { workspace, parent: about.id })).id, workspace),
    ).toBe('Staff (1)')
    const gone = await here.make('News')
    await here.send('PUT', `${V1}/document/${gone.id}/move-to-recycle-bin`, {}, workspace)
    expect(await here.nameOf((await here.make('News', { workspace })).id, workspace)).toBe('News')
    // None of it is Main's yet, and all of it is as the workspace had it once merged.
    expect(await here.nameOf(main.id)).toBe('Team')
    const merged = await here.merge(workspace, ['page-deleted'])
    expect(merged.warnings).toBeUndefined()
    expect((await here.below()).sort()).toEqual([
      'About',
      'News',
      'Staff',
      'Staff (1)',
      'Team',
      'Team (1)',
    ])
    expect((await here.below(about.id)).sort()).toEqual(['Staff', 'Staff (1)'])
  }, 60_000)

  test('at a merge, beside a page Main gained since, made, renamed and moved', async () => {
    const here = await site()
    const about = await here.make('About')
    const renamed = await here.make('One')
    const moved = await here.make('Contact')
    const workspace = await here.opened('Spring')
    const made = await here.make('Team', { workspace })
    const next = await here.make('Team (1)', { workspace })
    await here.rename(renamed.id, 'Offers', workspace)
    await here.move(moved.id, about.id, workspace)
    expect(await here.nameOf(made.id, workspace)).toBe('Team')
    await here.make('Team')
    await here.make('Offers')
    await here.make('Contact', { parent: about.id })

    const merged = await here.merge(workspace)
    expect(merged.warnings).toEqual([
      said('Offers', 'Offers (1)'),
      said('Team', 'Team (2)'),
      said('Contact', 'Contact (1)'),
    ])
    expect(merged.merged.find((m) => m.key === made.id)?.name).toBe('Team (2)')
    expect(await here.nameOf(next.id)).toBe('Team (1)')
    expect(await here.nameOf(renamed.id)).toBe('Offers (1)')
    expect((await here.read(moved.id)).variants[0]).toMatchObject({
      name: 'Contact (1)',
      state: 'Published',
    })
    // Its change carries the names saved.
    const carried = await pagesIn(await here.take(merged.changeId))
    const after = new Map(carried.map((p) => [p.key, p.after?.name]))
    expect(after.get(made.id)).toBe('Team (2)')
    expect(after.get(renamed.id)).toBe('Offers (1)')
    expect(after.get(moved.id)).toBe('Contact (1)')
  }, 60_000)

  test('undone, a change gives back a name a page has since as a free one', async () => {
    const here = await site()
    const page = await here.make('Team')
    const workspace = await here.opened('Spring')
    await here.rename(page.id, 'Staff', workspace)
    await here.publish(page.id, workspace)
    const { changeId } = await here.merge(workspace)
    await here.make('Team')
    await here.send('POST', `${BACKOFFICE}/crombolo/api/changes/${changeId}/revert`, {})
    expect((await here.read(page.id)).variants[0]).toMatchObject({
      name: 'Team (1)',
      state: 'Published',
    })
  }, 30_000)
})

describe(`between two copies of a site (${dialectUnderTest})`, () => {
  test('a name taken at the merge passes on, and the copy comes to the same', async () => {
    const source = await site()
    const { pages, changes } = await mergedOneByOne(source, ['Team', 'Team', 'About'])
    const workspace = await source.opened('Moves')
    await source.move(pages[0] as string, pages[2] as string, workspace)
    await source.make('Team', { workspace })
    changes.push(await source.take((await source.merge(workspace)).changeId))
    const back = await source.opened('Back')
    await source.move(pages[0] as string, null, back)
    changes.push(await source.take((await source.merge(back)).changeId))
    const names = async (at: Site) => ({ top: await at.below(), about: await at.below(pages[2]) })
    const there = await names(source)
    expect([...there.top].sort()).toEqual(['About', 'Team', 'Team (1)', 'Team (2)'])
    await source.close()

    const copy = await site()
    for (const change of changes) await arrive(copy, change)
    expect(await names(copy)).toEqual(there)
  }, 60_000)

  test('a page made where the same change renamed, moved or binned another arrives', async () => {
    const source = await site()
    const { pages, changes } = await mergedOneByOne(source, ['Team', 'News', 'Offers', 'About'])
    const workspace = await source.opened('Swap')
    for (const name of ['Team', 'News', 'Offers']) {
      const at = ['Team', 'News', 'Offers'].indexOf(name)
      const old = pages[at] as string
      if (at === 0) await source.rename(old, 'Staff', workspace)
      if (at === 1) await source.move(old, pages[3] as string, workspace)
      if (at === 2)
        await source.send('PUT', `${V1}/document/${old}/move-to-recycle-bin`, {}, workspace)
      expect(await source.nameOf((await source.make(name, { workspace })).id, workspace)).toBe(name)
    }
    const swapped = await source.merge(workspace, ['page-deleted'])
    expect(swapped.warnings).toBeUndefined()
    changes.push(await source.take(swapped.changeId))
    const there = (await source.below()).sort()
    expect(there).toEqual(['About', 'News', 'Offers', 'Staff', 'Team'])
    await source.close()

    const copy = await site()
    for (const change of changes.slice(0, -1)) await arrive(copy, change)
    const staged = await copy.stage(changes.at(-1) as Bytes)
    expect(staged.conflicts).toEqual([])
    await copy.merge(staged.workspace as string, ['page-deleted'])
    expect((await copy.below()).sort()).toEqual(there)
  }, 60_000)

  for (const which of ['older', 'newer'] as const)
    test(`two merged by an earlier release: the second passes on once staged with the rename of the ${which}`, async () => {
      const source = await site()
      const { pages, changes } = await mergedOneByOne(source, ['Team', 'Team'])
      const [first, second] = pages as [string, string]
      await calledAsBefore(source, second, 'Team')
      changes[1] = await source.take((await source.changeOf(second)) as string)
      const listed = await pagesOfOneName(source.db)
      expect(listed.map(({ pages: keys, ...rest }) => ({ ...rest, keys: keys.sort() }))).toEqual([
        { name: 'Team', culture: null, place: '/', keys: [first, second].sort() },
      ])
      const workspace = await source.opened('Rename')
      await source.rename(which === 'older' ? first : second, 'Staff', workspace)
      await source.publish(which === 'older' ? first : second, workspace)
      changes.push(await source.take((await source.merge(workspace)).changeId))
      const there = await source.below()
      expect(await pagesOfOneName(source.db)).toEqual([])
      await source.close()

      const copy = await site()
      await arrive(copy, changes[0] as Bytes)
      const staged = await copy.stage(changes[1] as Bytes)
      expect(staged.conflicts.map((c) => c.says).join()).toContain(
        '"Team" was made here too, as "Team", at the same address.',
      )
      // Merged as it is, the two copies would part: it waits for one to be renamed.
      const refused = await copy.mergeAnswer(staged.workspace as string)
      expect(refused.status).toBe(409)
      expect(((await refused.json()) as { blockers: string[] }).blockers).toEqual([
        '"Team" is at the address of another page here: rename one of them first.',
      ])
      await arrive(copy, changes[2] as Bytes, staged.workspace as string)
      await copy.merge(staged.workspace as string)
      expect(await copy.below()).toEqual(there)
      expect(await copy.nameOf(which === 'older' ? first : second)).toBe('Staff')
    }, 60_000)

  test('a copy taken with two of one name keeps both, and takes the rename made since', async () => {
    const source = await site()
    const { pages } = await mergedOneByOne(source, ['Team', 'Team'])
    const second = pages[1] as string
    await calledAsBefore(source, second, 'Team')
    const roots = await source.documents.nodes.byKeys(pages)
    const { set } = await exportBundle(source.db, {
      roots,
      asGiven: pages,
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    const workspace = await source.opened('Rename')
    await source.rename(second, 'Staff', workspace)
    const renamed = await source.take((await source.merge(workspace)).changeId)
    const there = (await source.below()).sort()
    await source.close()

    const copy = await site()
    await importBundle(copy.db, set)
    expect(await copy.below()).toEqual(['Team', 'Team'])
    await arrive(copy, renamed)
    expect((await copy.below()).sort()).toEqual(there)
  }, 60_000)

  test('a page the copy made of its own is a conflict; one it gained since takes a free name', async () => {
    const source = await site()
    const { pages, changes } = await mergedOneByOne(source, ['Team'])
    await source.close()

    const copy = await site()
    const staged = await copy.stage(changes[0] as Bytes)
    expect(staged.conflicts).toEqual([])
    await copy.make('Team')
    const merged = await copy.merge(staged.workspace as string)
    expect(merged.warnings).toEqual([said('Team', 'Team (1)')])
    expect(await copy.nameOf(pages[0] as string)).toBe('Team (1)')
    await copy.close()

    const own = await site()
    await own.make('Team')
    const refused = await own.stage(changes[0] as Bytes)
    expect(refused.conflicts[0]?.says).toContain('was made here too')
    // Settled in the workspace it waits in, it merges.
    await own.h.post(`${WORKSPACES}/${refused.workspace}/editable`, {})
    await own.rename(pages[0] as string, 'Their team', refused.workspace as string)
    await own.merge(refused.workspace as string)
    expect(await own.below()).toEqual(['Team', 'Their team'])
  }, 60_000)
})

test('two a file or a change brings together keep one name, and a third takes a free one', () => {
  const page = (key: string, name = 'Team') => ({
    key,
    parentKey: null,
    names: [{ culture: null, name }],
  })
  const given = (together: string[], there: string[] = []) =>
    [
      ...namesOnArrival(
        [page('a'), page('b'), page('c'), page('d', 'Team (1)')],
        () => there.map((name) => [{ culture: null, name }]),
        new Set(together),
      ).values(),
    ].map((names) => names[0]?.name)
  expect(given([])).toEqual(['Team', 'Team (2)', 'Team (3)', 'Team (1)'])
  expect(given(['a', 'b'])).toEqual(['Team', 'Team', 'Team (2)', 'Team (1)'])
  expect(given(['a', 'b'], ['team'])).toEqual(['Team (2)', 'Team (3)', 'Team (4)', 'Team (1)'])
})

describe(`names in languages (${dialectUnderTest})`, () => {
  test('a name is beside others in its own language, and one in none is beside them all', async () => {
    const s = await languageSite({ varies: true })
    try {
      const first = await s.create({ [EN]: 'Team', [DA]: 'Hold' }, { [EN]: 'A', [DA]: 'B' })
      const second = await s.create({ [EN]: 'Hold', [DA]: 'Hold' }, { [EN]: 'A', [DA]: 'B' })
      expect(await s.languages(second)).toEqual({
        [EN]: ['Hold', 'Draft'],
        [DA]: ['Hold (1)', 'Draft'],
      })
      await s.save(second, { [EN]: 'Team', [DA]: 'Hold (1)' }, { [EN]: 'A', [DA]: 'B' })
      expect((await s.languages(second))[EN]).toEqual(['Team (1)', 'Draft'])
      expect(await s.languages(first)).toEqual({
        [EN]: ['Team', 'Draft'],
        [DA]: ['Hold', 'Draft'],
      })
      const copy = (await s.repo().copy(first, null, { includeDescendants: false })) as string
      expect(await s.languages(copy)).toEqual({
        [EN]: ['Team (2)', 'Draft'],
        [DA]: ['Hold (2)', 'Draft'],
      })
      expect(await pagesOfOneName(s.db)).toEqual([])

      const workspace = await s.workspace()
      const key = crypto.randomUUID()
      await workspace.docs.make(s.input(key, { [EN]: 'News', [DA]: 'Nyt' }, { [EN]: 'A' }))
      await s.create({ [EN]: 'Other', [DA]: 'Nyt' }, { [EN]: 'A', [DA]: 'B' })
      const merged = await s.merge(workspace)
      expect(merged.ok && merged.warnings).toEqual([
        `There is already a page called "Nyt" there in ${DA}, so this one is called "Nyt (1)".`,
      ])
      expect(await s.languages(key)).toEqual({
        [EN]: ['News', 'Draft'],
        [DA]: ['Nyt (1)', 'Draft'],
      })
    } finally {
      await s.close()
    }
  }, 30_000)
})
