/**
 * Story 877: an import into the workspace the last one went into keeps what people changed there,
 * compared with what that import staged and measured from Main as it is now; what it no longer
 * brings goes back to Main's, and one conflict refuses it whole. Each import's file has its own id.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import {
  ChangeSourceRepository,
  ContentTypeRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import type { ChangeBundlePage, ContentSet } from '@crombolo/transfer'
import type { ChangeTransferOptions } from '../packages/server/src/change-transfer.ts'
import { importStaged, importsJoined } from '../packages/server/src/staging-again.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  type Applied,
  CARD,
  type DeployingSite,
  deployingSite,
  deployment,
  FILES,
  LONE,
  OLD_ROUTE,
} from './support/deploying-site.ts'
import { signInAsGroup, V1 } from './support/harness.ts'

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    body: { type: textstring, name: 'Body' },
  },
})
`
const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export const pageCheck = workflow({
  name: 'Page check',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'review', name: 'Review', approvers: ['admin'], sendBack: 'editor' }],
})
`

/** Staged though nothing covers it: it names a file to delete, which this site has not. */
const STAGED = { deleteFiles: [{ path: 'components/shared/never.tsx', text: 'x' }] }

interface Named {
  kind: string
  key: string
  name: string
}
interface Keeping {
  opened: boolean
  replaced: boolean
  kept: Named[]
  backToMain: Named[]
}
type Answer = Applied & {
  notes?: string[]
  edits?: Keeping
  staging?: Keeping & { into: string | null; notes: string[] }
}
type Fields = Partial<Record<'title' | 'body', string>>

const open: DeployingSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

async function site(options: { workflow?: boolean; mainWorkspaceOnly?: boolean } = {}) {
  const s = await deployingSite({
    files: {
      'components/content-types/contentPage.type.ts': PAGE,
      ...(options.workflow ? { 'components/workflows/pageCheck.ts': WORKFLOW } : {}),
    },
    ...(options.mainWorkspaceOnly ? { config: { mainWorkspaceOnly: true } } : {}),
  })
  open.push(s)
  const db = s.h.server.db
  const workspaces = new WorkspaceRepository(db)
  const files = new WorkspaceFileRepository(db)
  const idOf = async (key: string) => (await workspaces.byKey(key))?.id as number
  const read = async (key: string, workspace?: string) => {
    const response = await s.send('GET', `${V1}/document/${key}`, undefined, workspace)
    if (!response.ok) return undefined
    const page = (await response.json()) as { values: Array<{ alias: string; value: unknown }> }
    return Object.fromEntries(page.values.map((v) => [v.alias, v.value])) as Fields
  }
  const edit = async (key: string, values: Fields, workspace?: string) => {
    const page = (await (
      await s.ok(await s.send('GET', `${V1}/document/${key}`, undefined, workspace))
    ).json()) as { values: Array<{ alias: string }> }
    await s.ok(
      await s.send(
        'PUT',
        `${V1}/document/${key}`,
        {
          ...page,
          values: [
            ...page.values.filter((v) => !(v.alias in values)),
            ...Object.entries(values).map(([alias, value]) => ({
              alias,
              culture: null,
              segment: null,
              value,
            })),
          ],
        },
        workspace,
      ),
    )
    if (!workspace)
      await s.ok(
        await s.send('PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        }),
      )
  }
  const make = async (name: string, values: Fields = {}) => {
    const key = await s.page('contentPage', name)
    await edit(key, { title: name, body: `${name} body`, ...values })
    return key
  }
  /** The repository's site: Main's, with these pages' fields, and any page made like another. */
  const file = (
    pages: Record<string, Fields | null> = {},
    texts: Record<string, string | null> = {},
    made: { like: string; key: string; name: string; type?: string }[] = [],
  ) =>
    deployment(s.h, (all, set: ContentSet) => {
      for (const { like, key, name, type } of made) {
        const node = structuredClone(set.nodes.find((n) => n.key === like))
        if (!node) throw new Error(`no ${like}`)
        set.nodes.push({
          ...node,
          key,
          sortOrder: 90,
          ...(type ? { contentType: { alias: 'contentPage', key: type } } : {}),
          variants: node.variants.map((v) => ({ ...v, name })),
        })
      }
      for (const [key, fields] of Object.entries(pages)) {
        if (fields === null) set.nodes = set.nodes.filter((n) => n.key !== key)
        for (const [alias, value] of Object.entries(fields ?? {})) {
          const held = set.nodes
            .find((n) => n.key === key)
            ?.values.find((v) => v.property === alias)
          if (!held) throw new Error(`no ${alias}`)
          held.value = value
        }
      }
      for (const [path, text] of Object.entries(texts))
        if (text === null) all.delete(path)
        else all.set(path, text)
    })
  const apply = async (bytes: Uint8Array, asked: Record<string, unknown> = {}, as = s.h) =>
    (await s.apply(bytes, asked, as)) as { status: number; body: Answer }
  const keeping = (bytes: Uint8Array, asked: Record<string, unknown> = {}, as = s.h) =>
    apply(bytes, { keepEdits: true, ...asked }, as)
  /** Everything a refusal, or a dry run, must leave as it was. */
  const whole = async (key: string) => {
    const id = await idOf(key)
    const rows = async (table: string) =>
      (
        await db.q
          .selectFrom(table as 'workspace_pending')
          .selectAll()
          .where('workspace_id', '=', id)
          .execute()
      )
        .map((r) => JSON.stringify(r))
        .sort()
    return {
      workspace: await workspaces.byId(id),
      files: await files.changes(id),
      pages: await rows('workspace_document'),
      versions: await rows('content_version'),
      values: await rows('property_value'),
      pending: await rows('workspace_pending'),
      staged: await rows('change_source_staged'),
    }
  }
  /** An import that opens a workspace, opened to work in. */
  const first = async (bytes: Uint8Array) => {
    const answered = await keeping(bytes)
    expect(answered.status, JSON.stringify(answered.body)).toBe(200)
    expect(answered.body.edits).toMatchObject({ opened: true, replaced: false })
    const key = answered.body.workspace?.key as string
    await s.editable(key)
    return key
  }
  /** One that updates it, after a dry run that says the same and writes nothing. */
  const updates = async (key: string, bytes: Uint8Array, asked: Record<string, unknown> = {}) => {
    const before = await whole(key)
    const dry = await keeping(bytes, { ...asked, dryRun: true })
    expect(dry.status, JSON.stringify(dry.body)).toBe(200)
    expect(await whole(key)).toEqual(before)
    const answered = await keeping(bytes, asked)
    expect(answered.status, JSON.stringify(answered.body)).toBe(200)
    expect(answered.body).toMatchObject({
      workspace: { key, name: 'Deploy' },
      request: null,
      edits: { opened: false, replaced: false },
    })
    expect(dry.body.staging).toEqual({
      ...(answered.body.edits as Keeping),
      into: 'Deploy',
      notes: answered.body.notes ?? [],
    })
    expect(dry.body.deletes).toEqual(answered.body.deletes)
    return answered.body
  }
  /** One refused, by its dry run too, leaving the workspace as it was. */
  const refused = async (
    key: string,
    bytes: Uint8Array,
    asked: Record<string, unknown> = {},
    as = s.h,
  ) => {
    const before = await whole(key)
    const dry = await keeping(bytes, { ...asked, dryRun: true }, as)
    const answered = await keeping(bytes, asked, as)
    expect(answered.status, JSON.stringify(answered.body)).toBe(409)
    expect([dry.status, dry.body.title, dry.body.items]).toEqual([
      409,
      answered.body.title,
      answered.body.items,
    ])
    expect(await whole(key)).toEqual(before)
    return answered.body
  }
  const openNames = async () =>
    (await workspaces.all()).filter((w) => w.state === 'open').map((w) => w.name)
  return {
    ...s,
    db,
    workspaces,
    /** The path the workspaces are answered at. */
    routes: s.workspaces,
    files,
    idOf,
    read,
    edit,
    make,
    file,
    apply,
    keeping,
    first,
    updates,
    refused,
    whole,
    openNames,
    write: async (key: string, path: string, text: string | null) =>
      files.write(await idOf(key), path, text, 'none'),
    text: async (key: string, path: string) => (await files.held(await idOf(key), path))?.text,
    published: async (key: string, accept: string[] = []) => {
      const done = await s.publish(key, accept)
      expect(done.status, done.says).toBe(200)
    },
  }
}
const named = (list: Named[] | undefined) => (list ?? []).map((one) => one.name).sort()

test('what two imports into one workspace left there: the later over the earlier, field by field', () => {
  const page = (fields: Record<string, unknown>) => ({
    name: 'A',
    kind: 'document' as const,
    fields,
  })
  expect(
    importsJoined(
      {
        files: { a: '1', b: '1' },
        pages: { x: page({ title: 1, body: 1 }), y: page({ body: 1 }) },
      },
      { files: { b: '2' }, pages: { x: page({ title: 2 }), y: page({ '@deleted': true }) } },
    ),
  ).toEqual({
    files: { a: '1', b: '2' },
    pages: { x: page({ title: 2, body: 1 }), y: page({ '@deleted': true }) },
  })
})

describe(`an import staged again, keeping edits (story 877, ${dialectUnderTest})`, () => {
  test('it updates a workspace someone opened: their edits are kept, the rest is the import’s', async () => {
    const s = await site()
    const [home, about] = [await s.make('Home'), await s.make('About')]
    const key = await s.first(
      await s.file({ [home]: { title: 'Import 1' } }, { [CARD]: `// one\n${FILES[CARD]}` }),
    )
    await s.edit(home, { body: 'Edited' }, key)
    await s.edit(about, { title: 'Edited' }, key)
    const body = await s.updates(
      key,
      await s.file(
        { [home]: { title: 'Import 2' }, [about]: { body: 'Import 2' } },
        { [CARD]: `// two\n${FILES[CARD]}` },
      ),
    )
    expect(named(body.edits?.kept)).toEqual(['About', 'Home'])
    expect(body.edits?.backToMain).toEqual([])
    expect(await s.read(home, key)).toEqual({ title: 'Import 2', body: 'Edited' })
    expect(await s.read(about, key)).toEqual({ title: 'Edited', body: 'Import 2' })
    expect(await s.text(key, CARD)).toStartWith('// two')
    // Main is as it was, and it may be sent and published once they have finished.
    expect(await s.read(home)).toEqual({ title: 'Home', body: 'Home body' })
    expect((await s.workspaces.byKey(key))?.stagedAsCame).toBe(false)

    // Again and again, measured from the last each time.
    const third = await s.updates(
      key,
      await s.file({ [home]: { title: 'Import 3' } }, { [CARD]: `// two\n${FILES[CARD]}` }),
    )
    expect(named(third.edits?.backToMain)).toEqual(['About'])
    expect(await s.read(about, key)).toEqual({ title: 'Edited', body: 'About body' })
    await s.published(key)
    expect(await s.read(home)).toEqual({ title: 'Import 3', body: 'Edited' })
    expect(await s.read(about)).toEqual({ title: 'Edited', body: 'About body' })

    // Published, what each import staged is not kept as a source's base would be.
    const kept = await s.db.q.selectFrom('change_source').selectAll().execute()
    expect(kept.map((row) => String(row.snapshot))).toEqual(['{}'])
  }, 180_000)

  test('what the last import brought and this one does not goes back to Main’s, unless it was edited', async () => {
    const s = await site()
    const [home, about] = [await s.make('Home'), await s.make('About')]
    const [left, used] = [crypto.randomUUID(), crypto.randomUUID()]
    const made = [
      { like: home, key: left, name: 'Left' },
      { like: home, key: used, name: 'Used' },
    ]
    const extra = 'components/shared/extra.tsx'
    const key = await s.first(
      await s.file(
        { [home]: { title: 'Import 1' }, [about]: { title: 'Import 1', body: 'Import 1' } },
        { [extra]: 'export const a = 1\n', [CARD]: `// one\n${FILES[CARD]}`, [LONE]: '// one\n' },
        made,
      ),
    )
    await s.edit(about, { body: 'Edited' }, key)
    await s.edit(used, { body: 'Edited' }, key)
    await s.write(key, LONE, '// edited\n')
    const body = await s.updates(key, await s.file())
    expect(named(body.edits?.backToMain)).toEqual(['About', 'Home', 'Left', CARD, extra].sort())
    expect(named(body.edits?.kept)).toEqual(['About', 'Used', LONE].sort())
    expect(body.notes).toContain(
      '"Used" is no longer changed by the import, and stays as it was edited in the workspace.',
    )
    expect(await s.read(home, key)).toEqual({ title: 'Home', body: 'Home body' })
    expect(await s.read(about, key)).toEqual({ title: 'About', body: 'Edited' })
    expect(await s.read(left, key)).toBeUndefined()
    expect((await s.read(used, key))?.body).toBe('Edited')
    expect((await s.diff(key)).files.map((f) => f.path)).toEqual([LONE])
    // A page left out of the file altogether is Main's too, as the import before had nothing of it.
    const without = await s.updates(key, await s.file({ [home]: null }))
    expect(without.edits?.backToMain).toEqual([])
    expect(await s.read(home, key)).toEqual({ title: 'Home', body: 'Home body' })
  }, 180_000)

  test('one conflict refuses it whole, naming each, and the workspace is as it was', async () => {
    const s = await site()
    const [home, about] = [await s.make('Home'), await s.make('About')]
    const key = await s.first(await s.file({ [home]: { title: 'Import 1' } }))
    await s.edit(home, { title: 'Edited' }, key)
    await s.write(key, LONE, '// edited\n')
    const body = await s.refused(
      key,
      await s.file(
        { [home]: { title: 'Import 2' }, [about]: { body: 'Import 2' } },
        { [LONE]: '// import\n' },
      ),
    )
    expect(body.items?.sort()).toEqual([
      '"Home": title was changed in both the workspace and the import.',
      `${LONE} was changed in both the workspace and the import.`,
    ])
    // The same change on both sides is none.
    await s.updates(key, await s.file({ [home]: { title: 'Edited' } }))
  }, 180_000)

  test('Main changed between two imports: each is measured from Main now, as a new one is', async () => {
    const s = await site()
    const pages = {
      home: await s.make('Home'),
      about: await s.make('About'),
      news: await s.make('News'),
      shop: await s.make('Shop'),
    }
    const { home, about, news, shop } = pages
    const key = await s.first(
      await s.file(
        {
          [home]: { title: 'Import 1' },
          [about]: { title: 'Import 1' },
          [news]: { title: 'Import 1' },
        },
        { [CARD]: '// import 1\n' },
      ),
    )
    await s.edit(news, { body: 'Edited' }, key)
    await s.edit(home, { title: 'Main', body: 'Main' })
    await s.edit(about, { title: 'Main' })
    await s.edit(news, { title: 'Main' })
    await s.edit(shop, { body: 'Main' })
    // The repository still has what these pages had before Main changed them, and none of `about`.
    const repository = {
      [home]: { title: 'Home', body: 'Home body' },
      [about]: null,
      [news]: { title: 'Import 1' },
      [shop]: { body: 'Shop body' },
    }
    const body = await s.updates(key, await s.file(repository))
    // Story 980: nothing was published yet, so nothing is remembered to compare with.
    expect(body.notes?.map((says) => says.split('"')[1]).sort()).toEqual(['Home', 'News', 'Shop'])
    expect(named(body.edits?.backToMain)).toEqual(['About', CARD].sort())
    expect(named(body.edits?.kept)).toEqual(['News'])
    expect(await s.read(home, key)).toEqual({ title: 'Home', body: 'Home body' })
    expect((await s.read(about, key))?.title).toBe('Main')

    // Again the same: nothing the last one brought is taken for an edit.
    const again = await s.updates(key, await s.file(repository))
    expect(named(again.edits?.kept)).toEqual(['News'])
    expect(again.edits?.backToMain).toEqual([])
    await s.published(key)
    expect(await s.read(home)).toEqual({ title: 'Home', body: 'Home body' })
    expect(await s.read(about)).toEqual({ title: 'Main', body: 'About body' })
    expect(await s.read(news)).toEqual({ title: 'Import 1', body: 'Edited' })
    expect(await s.read(shop)).toEqual({ title: 'Shop', body: 'Shop body' })
  }, 180_000)

  test('what an import put over Main’s later change goes back to Main’s when it is brought no longer', async () => {
    const s = await site()
    const home = await s.make('Home')
    const key = await s.first(await s.file({ [home]: { title: 'Import 1' } }))
    await s.edit(home, { title: 'Main' })
    await s.updates(key, await s.file({ [home]: { title: 'Home' } }))
    expect((await s.read(home, key))?.title).toBe('Home')
    const body = await s.updates(key, await s.file())
    expect(named(body.edits?.backToMain)).toEqual(['Home'])
    expect((await s.read(home, key))?.title).toBe('Main')
  }, 120_000)

  test('a file Main changed too: the import’s stands over it, and an edited one is still asked about', async () => {
    const s = await site()
    const card = (by: string) => `// ${by}\n${FILES[CARD]}`
    const lone = (by: string) => `// ${by}\n${FILES[LONE]}`
    const both = (by: string, or = by) => s.file({}, { [CARD]: card(by), [LONE]: lone(or) })
    const key = await s.first(await both('import 1'))
    await s.write(key, LONE, lone('edited'))
    const other = await s.keeping(await both('main'), { workspace: 'Other' })
    await s.published(other.body.workspace?.key as string)
    await s.updates(key, await both('import 2', 'import 1'))
    const changes = new Map((await s.files.changes(await s.idOf(key))).map((c) => [c.path, c]))
    expect(changes.get(CARD)).toMatchObject({ base: card('main'), now: card('import 2') })
    expect(changes.get(LONE)).toMatchObject({ base: FILES[LONE], now: lone('edited') })
  }, 120_000)

  test('one nobody has opened is replaced, and the new one is sent as today', async () => {
    const s = await site({ workflow: true })
    // A page a workflow covers is not made in Main: the import brings it.
    const [like, home] = [await s.page('notice', 'Like'), crypto.randomUUID()]
    const type = (await new ContentTypeRepository(s.db).byAlias('contentPage'))?.key as string
    const bringing = (title: string) =>
      s.file({ [home]: { title } }, {}, [{ like, key: home, name: 'Home', type }])
    const one = await s.keeping(await bringing('Import 1'), { dryRun: true })
    expect(one.body.staging).toMatchObject({ opened: true, replaced: false, into: 'Deploy' })
    expect(await s.openNames()).toEqual([])
    const sent = await s.keeping(await bringing('Import 1'))
    expect(sent.body).toMatchObject({
      request: { workflows: ['Page check'] },
      edits: { opened: true, replaced: false },
    })
    // Waiting for approval, it takes nothing.
    const key = sent.body.workspace?.key as string
    const next = await bringing('Import 2')
    expect((await s.refused(key, next)).items).toEqual([
      '"Deploy" is waiting for approval, so nothing was staged into it.',
    ])
    for (const [state, said] of [
      ['approved', 'is approved and not published yet, so nothing was staged into it.'],
      ['sent-back', 'is locked and was sent for approval before, so nothing was staged.'],
    ] as const) {
      await s.db.q
        .updateTable('workspace_request')
        .set({ state })
        .where('workspace_id', '=', await s.idOf(key))
        .execute()
      expect((await s.refused(key, next)).items?.join()).toContain(`"Deploy" ${said}`)
    }
    // Sent back and opened, it is updated and not sent again.
    await s.editable(key)
    await s.edit(home, { body: 'Edited' }, key)
    await s.updates(key, next)
    expect(await s.read(home, key)).toEqual({ title: 'Import 2', body: 'Edited' })
    const requests = await new WorkspaceRequestRepository(s.db).forWorkspace(await s.idOf(key), 9)
    expect(requests).toHaveLength(1)
  }, 180_000)

  test('nobody opened it and nothing was sent: replaced each time, whichever file it came from', async () => {
    const s = await site()
    const home = await s.make('Home')
    const one = await s.keeping(
      await s.file({ [home]: { title: 'Import 1' } }, { [CARD]: '// 1\n' }),
    )
    const old = one.body.workspace?.key as string
    // Unasked, it takes a second import as it did, added to the first; asked, both are replaced.
    const added = await s.apply(await s.file({ [home]: { body: 'Import 2' } }), STAGED)
    expect(added.body.workspace?.key).toBe(old)
    expect(added.body).not.toHaveProperty('edits')
    expect(await s.read(home, old)).toEqual({ title: 'Import 1', body: 'Import 2' })
    const three = await s.file({ [home]: { title: 'Import 3' } })
    const dry = await s.keeping(three, { dryRun: true })
    expect(dry.body.staging).toMatchObject({ opened: true, replaced: true, into: 'Deploy' })
    expect(await s.workspaces.byKey(old)).toBeDefined()
    const done = await s.keeping(three)
    expect(done.body.edits).toMatchObject({ opened: true, replaced: true, kept: [] })
    expect(named(done.body.edits?.backToMain)).toEqual(['Home', CARD].sort())
    const key = done.body.workspace?.key as string
    expect(done.body.workspace?.name).toBe('Deploy')
    expect(key).not.toBe(old)
    expect(await s.workspaces.byKey(old)).toBeUndefined()
    expect(await s.read(home, key)).toEqual({ title: 'Import 3', body: 'Home body' })
    const held = await s.workspaces.byKey(key)
    expect([held?.stagedAsCame, held?.stagedChanges?.[0]?.name]).toEqual([true, 'Deploy'])

    // An import that changes nothing leaves no workspace behind.
    const none = await s.keeping(await s.file())
    expect(none.body).toMatchObject({ workspace: null, edits: { opened: false, replaced: true } })
    expect(await s.openNames()).toEqual([])
  }, 180_000)

  test('two imports nobody asked to keep edits, then opened: what either brought is the imports’', async () => {
    const s = await site()
    const home = await s.make('Home')
    const one = await s.keeping(await s.file({ [home]: { title: 'Import 1' } }))
    const key = one.body.workspace?.key as string
    await s.apply(await s.file({ [home]: { body: 'Import 2' } }), STAGED)
    await s.editable(key)
    const body = await s.updates(key, await s.file())
    expect(body.edits).toMatchObject({ kept: [], backToMain: [{ name: 'Home' }] })
    expect(await s.read(home, key)).toEqual({ title: 'Home', body: 'Home body' })
  }, 120_000)

  test('unasked, an opened workspace is refused as it was', async () => {
    aboutMain('1123')
    const s = await site({ mainWorkspaceOnly: true })
    const home = await s.make('Home').catch(() => undefined)
    expect(home).toBeUndefined()
    const staged = await s.apply(await s.file({}, { [CARD]: '// one\n' }))
    const key = staged.body.workspace?.key as string
    await s.editable(key)
    const before = await s.whole(key)
    const stopped = await s.apply(await s.file({}, { [CARD]: '// two\n' }))
    expect([stopped.status, stopped.body.title]).toEqual([
      409,
      '"Deploy" is not a staged workspace of yours: name a new one, or one of yours still staged.',
    ])
    expect(await s.whole(key)).toEqual(before)
    // Asked to publish at once, an opened one is updated and left all the same; a new one is published.
    const body = await s.updates(key, await s.file({}, { [CARD]: '// two\n' }), { toMain: true })
    expect(body).toMatchObject({ publishedToMain: null })
    const fresh = await s.keeping(await s.file({}, { [LONE]: '// two\n' }), {
      workspace: 'Fresh',
      toMain: true,
    })
    expect(fresh.body).toMatchObject({ publishedToMain: { changeId: expect.any(String) } })
  }, 120_000)

  test('scheduled, somebody else’s or published is refused, saying which; one shared is updated', async () => {
    const s = await site()
    const home = await s.make('Home')
    const key = await s.first(await s.file({ [home]: { title: 'Import 1' } }))
    const next = await s.file({ [home]: { title: 'Import 2' } })
    const goLive = new WorkspaceGoLiveRepository(s.db)
    const owner = (await s.workspaces.byKey(key))?.ownerKey as string
    await goLive.set(await s.idOf(key), {
      at: new Date('2031-05-01T09:00:00Z'),
      by: owner,
      holds: '',
      accepted: [],
      tried: true,
    })
    expect((await s.refused(key, next)).items).toEqual([
      '"Deploy" is scheduled, so nothing was staged into it.',
    ])
    await goLive.clear(await s.idOf(key))

    const other = await signInAsGroup(s.h, 'admin', 'other@example.com')
    for (const workspace of ['Deploy', key]) {
      const body = await s.refused(key, next, { workspace }, other)
      expect(body.title).toBe('"Deploy" is somebody else\'s workspace.')
    }
    const userKey = (await other.json<{ id: string }>(`${V1}/user/current`)).id
    await s.ok(await s.send('POST', `${s.routes}/${key}/members`, { userKey }))
    const shared = await s.keeping(next, {}, other)
    expect(shared.body.workspace?.key, JSON.stringify(shared.body)).toBe(key)
    expect((await s.read(home, key))?.title).toBe('Import 2')

    await s.published(key)
    const late = await s.keeping(next, { workspace: key })
    expect([late.status, late.body.title]).toEqual([409, '"Deploy" is published already.'])
  }, 180_000)

  test('one shared that nobody has opened is replaced only by its owner', async () => {
    const s = await site()
    const home = await s.make('Home')
    const one = await s.keeping(await s.file({ [home]: { title: 'Import 1' } }))
    const key = one.body.workspace?.key as string
    const editor = await signInAsGroup(s.h, 'editor', 'editor@example.com')
    const userKey = (await editor.json<{ id: string }>(`${V1}/user/current`)).id
    // Shared before 0.118.0, which shares no change with no workspace.
    await new WorkspaceRepository(s.h.server.db).addMember(await s.idOf(key), userKey)
    const { contentImport, importStager } = await import('@crombolo/cli')
    const path = `${s.root}/next.tgz`
    await Bun.write(path, await s.file({ [home]: { title: 'Import 2' } }))
    const stager = importStager(s.h.server.config, {
      server: s.h.server,
      owner: 'editor@example.com',
      workspace: 'Deploy',
    })
    const before = await s.whole(key)
    const stopped = await contentImport(s.h.server.config, {
      bundle: path,
      server: s.h.server,
      backupTaken: true,
      keepEdits: true,
      stage: stager.stage,
    }).catch((error: Error & { items?: string[] }) => error)
    expect((stopped as { items?: string[] }).items?.[0]).toStartWith('"Deploy" is locked')
    expect(await s.whole(key)).toEqual(before)
  }, 120_000)

  test('one staged before 0.116.0 is replaced while nobody has opened it, and refused after', async () => {
    const s = await site()
    const home = await s.make('Home')
    const older = async () => {
      const staged = await s.keeping(await s.file({ [home]: { title: 'Import 1' } }))
      const key = staged.body.workspace?.key as string
      await new ChangeSourceRepository(s.db).staged(await s.idOf(key), 'import:older', '{}')
      return key
    }
    const next = await s.file({ [home]: { title: 'Import 2' } })
    await older()
    const replaced = await s.keeping(next)
    expect(replaced.body.edits).toMatchObject({ replaced: true })
    const key = await older()
    await s.editable(key)
    expect((await s.refused(key, next)).items).toEqual([
      '"Deploy" was last imported into before version 0.116.0 and opened since, so what was changed there isn\'t known. Nothing was staged.',
    ])
  }, 180_000)

  test('into a workspace somebody made themselves, all that is there is theirs', async () => {
    const s = await site()
    const [home, about] = [await s.make('Home'), await s.make('About')]
    const made = await s.ok(await s.send('POST', s.routes, { name: 'Deploy' }))
    const { key } = (await made.json()) as { key: string }
    await s.edit(home, { body: 'Edited' }, key)
    const body = await s.updates(key, await s.file({ [about]: { title: 'Import' } }))
    expect(named(body.edits?.kept)).toEqual(['Home'])
    expect(await s.read(about, key)).toEqual({ title: 'Import', body: 'About body' })
    expect((await s.read(home, key))?.body).toBe('Edited')
  }, 120_000)

  test('files it is asked to delete: one changed in the workspace is kept and listed', async () => {
    const s = await site()
    const key = await s.first(await s.file({}, { [LONE]: '// import 1\n' }))
    await s.write(key, LONE, '// edited\n')
    const without = await s.file({}, { [LONE]: null, [OLD_ROUTE]: null })
    // With what it last sent or without, and though Main's is as it was sent.
    for (const sent of [{ text: FILES[LONE] }, { text: '// edited\n' }, {}]) {
      const body = await s.updates(key, without, {
        deleteFiles: [
          { path: LONE, ...sent },
          { path: OLD_ROUTE, text: FILES[OLD_ROUTE] },
        ],
      })
      expect(body.deletes).toMatchObject({
        deleted: [OLD_ROUTE],
        kept: [{ path: LONE, why: 'changed' }],
        gone: [],
      })
      expect(await s.text(key, LONE)).toBe('// edited\n')
      // Named again each time, it stays deleted.
      expect(await s.text(key, OLD_ROUTE)).toBeNull()
    }
    // Put back by somebody, it is their change; named no longer, it is Main's again.
    await s.ok(await s.send('DELETE', `${s.routes}/${key}/changes`, { path: OLD_ROUTE }))
    const back = await s.updates(key, without, {
      deleteFiles: [{ path: OLD_ROUTE, text: FILES[OLD_ROUTE] }],
    })
    expect(back.deletes?.kept.map((one) => one.path)).toEqual([OLD_ROUTE])
    expect((await s.diff(key)).files.map((f) => f.path)).toEqual([LONE])
  }, 180_000)

  test('what an import could not stage is not remembered as staged, so the next one brings it', async () => {
    const s = await site()
    const home = await s.make('Home')
    const one = await s.keeping(await s.file({ [home]: { title: 'Import 1' } }))
    const key = one.body.workspace?.key as string
    const second = await s.apply(await s.file({ [home]: { title: 'Import 2' } }), STAGED)
    expect(second.body.notSent?.message).toBe('It holds conflicts to settle first.')
    await s.editable(key)
    const body = await s.updates(key, await s.file())
    expect(body.edits).toMatchObject({ kept: [], backToMain: [{ name: 'Home' }] })

    const state = (title: string) => ({
      name: 'Home',
      published: true,
      values: [{ alias: 'title', culture: null, segment: null, value: title }],
    })
    const missing = crypto.randomUUID()
    const page = { kind: 'document', parentKey: null, contentTypeKey: '', contentTypeAlias: '' }
    const staged = await importStaged(
      {
        db: s.db,
        repository: {},
        schema: () => undefined,
        siteName: () => '',
      } as unknown as ChangeTransferOptions,
      (await s.workspaces.byKey(key)) as Workspace,
      {
        files: [
          { path: CARD, kind: 'file', class: 'none', before: null, after: 'x', lastChange: null },
        ],
        pages: [
          { ...page, key: missing, action: 'create', before: null, after: state('A') },
          { ...page, key: home, action: 'update', before: state('Home'), after: state('B') },
        ] as unknown as ChangeBundlePage[],
      },
      true,
    )
    expect(staged).toEqual({ files: {}, pages: {} })
  }, 120_000)

  test('the dictionary, which Main changed between two imports', async () => {
    const s = await site()
    const item = async (name: string, translation: string) => {
      const made = await s.ok(
        await s.send('POST', `${V1}/dictionary`, {
          name,
          translations: [{ isoCode: 'en-US', translation }],
        }),
      )
      return made.headers.get('umb-generated-resource') as string
    }
    const [greeting, bye] = [await item('Greeting', 'Hello'), await item('Bye', 'Bye')]
    const says = async (key: string) =>
      (
        (await (await s.send('GET', `${V1}/dictionary/${key}`)).json()) as {
          translations: Array<{ translation: string }>
        }
      ).translations.map((t) => t.translation)
    const words = (...pairs: Array<[string, string]>) =>
      deployment(s.h, (all) => {
        let text = all.get('dictionary.udt') as string
        for (const [from, to] of pairs) {
          expect(text).toContain(from)
          text = text.replace(from, to)
        }
        all.set('dictionary.udt', text)
      })
    const key = await s.first(await words(['Hello', 'Hi']))
    await s.ok(
      await s.send('PUT', `${V1}/dictionary/${bye}`, {
        name: 'Bye',
        translations: [{ isoCode: 'en-US', translation: 'Later' }],
      }),
    )
    const body = await s.updates(key, await words(['Hello', 'Hi'], ['Later', 'Bye']))
    expect(body.edits?.kept).toEqual([])
    await s.published(key)
    expect([await says(greeting), await says(bye)]).toEqual([['Hi'], ['Bye']])
  }, 120_000)

  test('it always goes into a workspace, and says what is asked wrongly', async () => {
    const s = await site()
    const bytes = await s.file({}, { [CARD]: '// one\n' })
    for (const [asked, says] of [
      [{ keepEdits: 'yes' }, 'Give keepEdits as true or false'],
      [{ workspace: ' ' }, 'Name the workspace to keep the edits made in.'],
      [{ skipWorkflows: true }, 'Edits are kept only by an import into a workspace.'],
      [{ skipWorkflows: true, dryRun: true }, 'Edits are kept only by an import into a workspace.'],
    ] as const) {
      const stopped = await s.keeping(bytes, asked)
      expect([stopped.status, stopped.body.title]).toEqual([400, says])
    }
    expect(await s.openNames()).toEqual([])
  }, 60_000)

  test('a whole-site replace: a page it lacks is deleted there, and one edited is a conflict', async () => {
    const s = await site()
    const [home, about] = [await s.make('Home'), await s.make('About')]
    const { contentImport, importStager } = await import('@crombolo/cli')
    const replace = async (bytes: Uint8Array) => {
      const path = `${s.root}/replace.tgz`
      await Bun.write(path, bytes)
      const stager = importStager(s.h.server.config, { server: s.h.server, workspace: 'Deploy' })
      return contentImport(s.h.server.config, {
        bundle: path,
        server: s.h.server,
        backupTaken: true,
        replace: 'replace',
        keepEdits: true,
        stage: stager.stage,
      })
    }
    const one = await replace(await s.file({ [about]: null, [home]: { title: 'Import 1' } }))
    expect(one.edits, JSON.stringify(one.problems)).toMatchObject({ opened: true })
    const key = one.staged?.workspace.key as string
    await s.editable(key)
    const waiting = async () =>
      (await s.workspaces.pending(await s.idOf(key))).map((p) => `${p.kind} ${p.name}`)
    expect(await waiting()).toEqual(['trash About'])
    await s.edit(home, { body: 'Edited' }, key)
    const two = await replace(await s.file({ [home]: { title: 'Import 2' } }))
    expect(two.edits).toMatchObject({ opened: false, backToMain: [{ name: 'About' }] })
    expect(await waiting()).toEqual([])
    expect(await s.read(home, key)).toEqual({ title: 'Import 2', body: 'Edited' })
    const before = await s.whole(key)
    const stopped = await replace(await s.file({ [home]: null })).catch((error) => error)
    expect(stopped.items).toEqual([
      '"Home" was deleted in the import, and is edited or used in the workspace.',
    ])
    expect(await s.whole(key)).toEqual(before)
  }, 180_000)
})
