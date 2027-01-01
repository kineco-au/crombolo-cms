/** Story 996: a type is the same type to a workspace wherever either side has moved it. */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { asAnEarlierRelease } from './support/earlier-release.ts'
import { giveAdminsInstallCode, ORIGIN, V1 } from './support/harness.ts'
import { changesOf, closeChanges } from './support/operation-site.ts'
import { make, releaseCall } from './support/releases.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { undone } from './support/undone.ts'
import {
  API,
  closeSites,
  type Site,
  WORKSPACES,
  site as waitingSite,
} from './support/waiting-workspaces.ts'
import { makeType, PAGE, property, type TypeKind } from './support/workspace-definition-tries.ts'
import { ACCEPT, type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
type Model = Record<string, unknown> & {
  alias: string
  name: string
  properties: Array<{ alias: string }>
}

/** Each kind, in the folder its files are in; a data type has no fields, so its name is changed. */
const KINDS = [
  ['page', PAGE, 'components/content-types', '.type.ts'],
  ['block', { ...PAGE, element: true }, 'components/content-types', '.type.ts'],
  ['media', MEDIA, 'components/media-types', '.type.ts'],
  ['data', undefined, 'components/data-types', '.type.ts'],
] as const
type Kind = (typeof KINDS)[number]
/** How it is moved in Main: by itself, or with its folder. */
const WAYS = ['moved', 'in a folder moved', 'in a folder renamed'] as const
type Way = (typeof WAYS)[number]
const WHEN = ['before the workspace is opened', 'after', 'after it was changed there'] as const

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const s of sites.splice(0)) await s.close().catch(() => {})
  await closeSites()
})
const site = async () => {
  const s = await operationsSite()
  sites.push(s)
  return s
}
const pathOf = ([, of]: Kind) => of?.path ?? 'data-type'

const makeOf = async (s: OperationsSite, [, of]: Kind, workspace?: string, name = 'kept') =>
  of
    ? makeType(s, of, workspace, { alias: name, name })
    : s.keyOf(
        await s.ok(
          'POST',
          '/data-type',
          {
            name,
            editorAlias: 'Umbraco.TextBox',
            editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
            values: [],
          },
          workspace,
        ),
      )

/** One made in Main, in a folder where the way needs one, with what moves it and where it goes. */
async function kept(s: OperationsSite, kind: Kind, way: Way) {
  const path = pathOf(kind)
  const key = await makeOf(s, kind)
  const folder = async (name: string) =>
    s.keyOf(await s.ok('POST', `/${path}/folder`, { name, parent: null }))
  const [shop, other] = [await folder('Shop'), await folder('Other')]
  const into = { target: { id: shop } }
  if (way !== 'moved') await s.ok('PUT', `/${path}/${key}/move`, into)
  await closeChanges(s)
  const move = async () => {
    if (way === 'moved') await s.ok('PUT', `/${path}/${key}/move`, into)
    else if (way === 'in a folder moved')
      await s.ok('PUT', `/${path}/folder/${shop}/move`, { target: { id: other } })
    else await s.ok('PUT', `/${path}/folder/${shop}`, { name: 'Store' })
    await closeChanges(s)
  }
  const at = { moved: 'Shop', 'in a folder moved': 'Other/Shop', 'in a folder renamed': 'Store' }
  return { key, move, folder: at[way], shop, other }
}

const fileOf = (s: OperationsSite, [, , dir, end]: Kind, folder: string, alias = 'kept') => {
  const file = join(s.h.server.config.siteDir, dir, folder, `${alias}${end}`)
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}
const filesNamed = (s: OperationsSite, [, , dir]: Kind, alias: string) =>
  [...new Bun.Glob(`**/${alias}.type.ts`).scanSync(join(s.h.server.config.siteDir, dir))].sort()

/** Changes it as an editor does: a field more and another name, or a data type's setting. */
async function change(
  s: OperationsSite,
  kind: Kind,
  key: string,
  field: string,
  workspace?: string,
) {
  const at = `/${pathOf(kind)}/${key}`
  const now = await s.read<Model>(at, workspace)
  await s.ok(
    'PUT',
    at,
    kind[1]
      ? {
          ...now,
          properties: [
            ...now.properties,
            { ...property(field, field), sortOrder: now.properties.length },
          ],
        }
      : { ...now, values: [{ alias: 'maxChars', value: field.length }] },
    workspace,
  )
}
/** What `change` left of it. */
async function changed(s: OperationsSite, kind: Kind, key: string, field: string) {
  const now = await s.read<Model & { values?: unknown }>(`/${pathOf(kind)}/${key}`)
  return kind[1]
    ? now.properties.some((p) => p.alias === field)
    : JSON.stringify(now.values).includes(`${field.length}`)
}

const asked = async (s: OperationsSite, workspace: string) => {
  const plan = await s.read<{
    toAccept: Array<{ accept: string }>
    files?: { conflicts: Array<{ path: string }>; items: Array<{ id: string }> }
  }>(`${WORKSPACES}/${workspace}/publish`)
  return {
    conflicts: (plan.files?.conflicts ?? []).map((c) => c.path),
    items: (plan.files?.items ?? []).map((i) => i.id),
    toAccept: plan.toAccept.map((a) => a.accept),
  }
}
const published = async (s: OperationsSite, workspace: string, accept: readonly string[] = []) =>
  (await (
    await s.ok('POST', `${WORKSPACES}/${workspace}/publish`, {
      accept: [...ACCEPT, 'data-type-removed', ...accept],
    })
  ).json()) as { nothingToDo?: true }
const lastUndone = async (s: OperationsSite) => {
  await closeChanges(s)
  await undone(s.h, (await changesOf(s))[0] as string)
}

for (const when of WHEN)
  describe(`moved in Main ${when} (${dialectUnderTest}, story 996)`, () => {
    for (const kind of KINDS)
      for (const way of WAYS) {
        const [what] = kind
        /** The workspace opened, what it does and the move, in the order asked. */
        const inOrder = async <T>(
          s: OperationsSite,
          move: () => Promise<void>,
          act: (here: string) => Promise<T>,
        ) => {
          if (when === 'before the workspace is opened') await move()
          const here = await s.opened()
          if (when === 'after') await move()
          const did = await act(here)
          if (when === 'after it was changed there') await move()
          return { here, did }
        }

        test(`a ${what} type ${way}, deleted in the workspace, goes`, async () => {
          const s = await site()
          const { key, move, folder } = await kept(s, kind, way)
          const { here } = await inOrder(s, move, (workspace) =>
            s.ok('DELETE', `/${pathOf(kind)}/${key}`, undefined, workspace),
          )
          const { items, conflicts } = await asked(s, here)
          expect([conflicts, items]).toEqual([
            [],
            [expect.stringMatching(kind[1] ? /^type-retired/ : /^data-type-removed/)],
          ])
          expect((await published(s, here)).nothingToDo).toBeUndefined()
          expect(filesNamed(s, kind, 'kept')).toEqual([])
          await lastUndone(s)
          expect(fileOf(s, kind, folder)).toBeDefined()
          expect(await s.status(`/${pathOf(kind)}/${key}`)).toBe(200)
          await expectUndamaged(s.h)
        })

        test(`a ${what} type ${way}, changed in the workspace, is changed where Main has it`, async () => {
          const s = await site()
          const { key, move, folder } = await kept(s, kind, way)
          const { here } = await inOrder(s, move, (workspace) =>
            change(s, kind, key, 'more', workspace),
          )
          expect((await asked(s, here)).conflicts).toEqual([])
          await published(s, here)
          expect(filesNamed(s, kind, 'kept')).toEqual([`${folder}/kept.type.ts`])
          expect(await changed(s, kind, key, 'more')).toBe(true)
          await lastUndone(s)
          expect(filesNamed(s, kind, 'kept')).toEqual([`${folder}/kept.type.ts`])
          expect(await changed(s, kind, key, 'more')).toBe(false)
          await expectUndamaged(s.h)
        })

        if (what !== 'media')
          test(`a ${what} type ${way}, used by a type made in the workspace, is used where it is`, async () => {
            const s = await site()
            const { key, move, folder } = await kept(s, kind, way)
            const using =
              what === 'data'
                ? { properties: [property('words', 'Words', key)] }
                : what === 'block'
                  ? {
                      compositions: [{ documentType: { id: key }, compositionType: 'Composition' }],
                    }
                  : { allowedDocumentTypes: [{ documentType: { id: key }, sortOrder: 0 }] }
            const { here } = await inOrder(s, move, (workspace) =>
              makeType(s, PAGE, workspace, {
                alias: 'user',
                name: 'User',
                properties: [],
                ...using,
              }),
            )
            await published(s, here)
            const text = readFileSync(
              join(s.h.server.config.siteDir, 'components/content-types/user.type.ts'),
              'utf8',
            )
            expect(text).toContain(`/${folder}/kept.type.ts'`)
            await lastUndone(s)
            await expectUndamaged(s.h)
          })
      }
  })

describe(`moved on one side and changed on the other (${dialectUnderTest}, story 996)`, () => {
  for (const kind of KINDS)
    test(`a ${kind[0]} type moved in the workspace and changed in Main is both, with nothing asked`, async () => {
      const s = await site()
      const { key } = await kept(s, kind, 'moved')
      const here = await s.opened()
      const tree = {
        page: { kind: 'pages' },
        block: { kind: 'blocks' },
        media: { kind: 'media', of: 'media' },
        data: { kind: 'data', of: 'data' },
      }[kind[0]]
      const to = { ...tree, alias: 'kept', folder: 'There' }
      await s.ok('POST', `${API}/types/tree-move`, to, here)
      await change(s, kind, key, 'more')
      await closeChanges(s)
      expect((await asked(s, here)).conflicts).toEqual([])
      await published(s, here)
      expect(filesNamed(s, kind, 'kept')).toEqual(['There/kept.type.ts'])
      expect(await changed(s, kind, key, 'more')).toBe(true)
      await lastUndone(s)
      expect(filesNamed(s, kind, 'kept')).toEqual(['kept.type.ts'])
      expect(await changed(s, kind, key, 'more')).toBe(true)
      await expectUndamaged(s.h)
    })

  for (const kind of KINDS.filter(([, of]) => of))
    for (const side of ['Main', 'the workspace'] as const)
      test(`a ${kind[0]} type renamed in ${side}, moved and changed on the other side`, async () => {
        const s = await site()
        const { key, shop } = await kept(s, kind, 'moved')
        const here = await s.opened()
        const at = `/${pathOf(kind)}/${key}`
        const rename = async (workspace?: string) =>
          s.ok('PUT', at, { ...(await s.read<Model>(at, workspace)), alias: 'later' }, workspace)
        if (side === 'Main') {
          await change(s, kind, key, 'more', here)
          await rename()
          await s.ok('PUT', `${at}/move`, { target: { id: shop } })
        } else {
          await rename(here)
          await change(s, kind, key, 'more')
          await s.ok('PUT', `${at}/move`, { target: { id: shop } })
        }
        await closeChanges(s)
        expect((await asked(s, here)).conflicts).toEqual([])
        await published(s, here, ['type-renamed:kept'])
        expect(filesNamed(s, kind, 'kept')).toEqual([])
        expect(filesNamed(s, kind, 'later')).toEqual(['Shop/later.type.ts'])
        expect(await changed(s, kind, key, 'more')).toBe(true)
        await expectUndamaged(s.h)
      })

  test('a member type moved in Main is where a file changed in the workspace names it', async () => {
    const s = await site()
    const key = s.keyOf(
      await s.ok('POST', '/member-type', {
        alias: 'kept',
        name: 'Kept',
        icon: 'icon-user',
        properties: [property('words', 'Words')],
        containers: [],
        compositions: [],
      }),
    )
    const shop = s.keyOf(await s.ok('POST', '/member-type/folder', { name: 'Shop', parent: null }))
    await closeChanges(s)
    const here = await s.opened()
    const path = 'components/joining.ts'
    const at = "'../schema/member-types/kept.type.ts'"
    const id = (await new WorkspaceRepository(s.db).byKey(here))?.id as number
    await new WorkspaceFileRepository(s.db).write(
      id,
      path,
      `import { kept } from ${at}\n\nexport const joining = [kept]\n`,
      'additive',
    )
    await s.ok('PUT', `/member-type/${key}/move`, { target: { id: shop } })
    await published(s, here)
    const text = readFileSync(join(s.h.server.config.siteDir, path), 'utf8')
    expect(text).toContain("'../schema/member-types/Shop/kept.type.ts'")
  })

  test('updated from Main, the workspace has it where Main does, with its own change', async () => {
    const s = await site()
    const kind = KINDS[0]
    const { key, move } = await kept(s, kind, 'moved')
    const here = await s.opened()
    await change(s, kind, key, 'more', here)
    await change(s, kind, key, 'mains')
    await move()
    const answer = await s.ok('POST', `${WORKSPACES}/${here}/update`, {})
    expect(((await answer.json()) as { conflicts: unknown[] }).conflicts).toEqual([])
    const { changes } = await s.read<{ changes: Array<{ path: string }> }>(
      `${WORKSPACES}/${here}/files`,
    )
    expect(changes.map((c) => c.path)).toEqual(['components/content-types/Shop/kept.type.ts'])
    const there = await s.read<Model>(`/document-type/${key}`, here)
    expect(there.properties.map((p) => p.alias)).toEqual(['words', 'mains', 'more'])
    await published(s, here)
    expect(await changed(s, kind, key, 'more')).toBe(true)
    expect(await changed(s, kind, key, 'mains')).toBe(true)
  })

  test('a field both changed is still asked about, by the file Main has, and can be answered', async () => {
    const s = await site()
    const kind = KINDS[0]
    const { key, move } = await kept(s, kind, 'moved')
    const here = await s.opened()
    const named = async (name: string, workspace?: string) => {
      const now = await s.read<Model>(`/document-type/${key}`, workspace)
      const properties = now.properties.map((p) => ({ ...p, name }))
      await s.ok('PUT', `/document-type/${key}`, { ...now, properties }, workspace)
    }
    await named('Mine', here)
    await named('Main’s')
    await move()
    const path = 'components/content-types/Shop/kept.type.ts'
    expect((await asked(s, here)).conflicts).toEqual([path])
    await s.ok('POST', `${WORKSPACES}/${here}/files/resolve`, { path, side: 'mine' })
    expect((await asked(s, here)).conflicts).toEqual([])
    await published(s, here)
    expect(fileOf(s, kind, 'Shop')).toContain("'Mine'")
    expect(filesNamed(s, kind, 'kept')).toEqual(['Shop/kept.type.ts'])
  })

  test('changed in the workspace and deleted in Main is said, never nothing to do', async () => {
    const s = await site()
    const kind = KINDS[0]
    const { key, shop } = await kept(s, kind, 'moved')
    const here = await s.opened()
    await s.ok(
      'POST',
      `${API}/types/tree-move`,
      { kind: 'pages', alias: 'kept', folder: 'There' },
      here,
    )
    await s.ok('PUT', `/document-type/${key}/move`, { target: { id: shop } })
    // Main keeps a type a workspace changes: only an earlier release deleted one.
    await asAnEarlierRelease(s.h, () => s.ok('DELETE', `/document-type/${key}?force=true`))
    await closeChanges(s)
    expect((await asked(s, here)).conflicts).toHaveLength(1)
    const answer = await s.send('POST', `${WORKSPACES}/${here}/publish`, { accept: ACCEPT })
    expect(answer.status).toBe(409)
  })

  test('a type the workspace deleted that Main has deleted too is said to be gone', async () => {
    const s = await site()
    const { key } = await kept(s, KINDS[0], 'moved')
    const here = await s.opened()
    await s.ok('DELETE', `/document-type/${key}`, undefined, here)
    // Main keeps a type a workspace changes: only an earlier release deleted one.
    await asAnEarlierRelease(s.h, () => s.ok('DELETE', `/document-type/${key}?force=true`))
    await closeChanges(s)
    const { items } = await asked(s, here)
    expect(items).toEqual([expect.stringMatching(/^gone-from-main:/)])
    expect((await published(s, here)).nothingToDo).toBeUndefined()
  })
})

const TEMPLATE = 'components/content-types/Deep/contentPage.tsx'

describe(`a template of a type Main has moved (${dialectUnderTest}, story 1205)`, () => {
  /** The page type with its template, in Main and in a workspace it is moved beside. */
  async function templated(when: 'before' | 'after' | 'after, once it is read there') {
    const s = await site()
    await s.make('document', 'Drawn')
    await closeChanges(s)
    const path = `/template/${typeTemplateKey(s.pageType)}`
    const here = await s.opened()
    const move = async () => {
      const moved = { kind: 'pages', alias: 'contentPage', folder: 'Deep' }
      await s.ok('POST', `${API}/types/tree-move`, moved)
      await closeChanges(s)
    }
    const act = async (did: () => Promise<unknown>) => {
      if (when !== 'before') await move()
      if (when === 'after, once it is read there') await s.read(path, here)
      await did()
      if (when === 'before') await move()
    }
    const text = (file = TEMPLATE) => {
      const at = join(s.h.server.config.siteDir, file)
      return existsSync(at) ? readFileSync(at, 'utf8') : undefined
    }
    return { s, path, here, act, text }
  }

  for (const when of ['before', 'after', 'after, once it is read there'] as const) {
    test(`deleted in the workspace ${when}, is asked about where it is, and goes`, async () => {
      const { s, path, here, act, text } = await templated(when)
      await act(() => s.ok('DELETE', path, undefined, here))
      expect(await s.status(path, here)).toBe(404)
      const { items, conflicts, toAccept } = await asked(s, here)
      expect([conflicts, items]).toEqual([[], [`file-removed:${TEMPLATE}`]])
      expect(toAccept).toEqual([expect.stringContaining(`file-removed:${TEMPLATE}`)])
      const unaccepted = await s.send('POST', `${WORKSPACES}/${here}/publish`, { accept: [] })
      expect(unaccepted.status).toBe(409)
      expect(await unaccepted.text()).toContain(TEMPLATE)
      expect(text()).toBeDefined()
      await published(s, here, ['file-removed'])
      expect(text()).toBeUndefined()
      expect(text('components/content-types/Deep/contentPage.type.ts')).toBeDefined()
      expect(await s.status(path)).toBe(404)
      await expectUndamaged(s.h)
    })

    test(`changed in the workspace ${when}, is changed where it is`, async () => {
      const { s, path, here, act, text } = await templated(when)
      const content = 'export default () => <p>Changed</p>\n'
      const now = await s.read<{ name: string; alias: string }>(path, here)
      await act(() => s.ok('PUT', path, { ...now, content }, here))
      const { conflicts } = await asked(s, here)
      expect(conflicts).toEqual([])
      await published(s, here)
      expect(text()).toBe(content)
      expect(text('components/content-types/contentPage.tsx')).toBeUndefined()
    })
  }

  test('deleted in Main too, is said to be gone', async () => {
    const { s, path, here, act } = await templated('after, once it is read there')
    await act(() => s.ok('DELETE', path, undefined, here))
    await s.ok('DELETE', path)
    await closeChanges(s)
    expect((await asked(s, here)).items).toEqual([`gone-from-main:${TEMPLATE}`])
  })

  test('the type and its template deleted in the workspace, both go', async () => {
    const s = await site()
    const key = await makeOf(s, KINDS[0])
    await s.ok('POST', '/template', { name: 'Kept', alias: 'kept' })
    await closeChanges(s)
    const here = await s.opened()
    await s.ok('POST', `${API}/types/tree-move`, { kind: 'pages', alias: 'kept', folder: 'Deep' })
    await closeChanges(s)
    await s.ok('DELETE', `/template/${typeTemplateKey(key)}`, undefined, here)
    await s.ok('DELETE', `/document-type/${key}`, undefined, here)
    const { items } = await asked(s, here)
    expect(items.sort()).toEqual([
      'file-removed:components/content-types/Deep/kept.tsx',
      expect.stringMatching(/^type-retired/),
    ])
    await published(s, here, ['file-removed'])
    expect([
      ...new Bun.Glob('**/kept.*').scanSync(join(s.h.server.config.siteDir, 'components')),
    ]).toEqual([])
  })
})

const NOTE = 'components/content-types/note.type.ts'
const MOVED = 'components/content-types/Shop/note.type.ts'

describe(`moved in Main while the work waits (${dialectUnderTest}, story 996)`, () => {
  const textOf = (s: Site, path: string) => {
    const file = join(s.admin.server.config.siteDir, path)
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined
  }
  const moveNote = async (s: Site, workspace?: string) =>
    s.ok(
      await s.call(
        s.admin,
        'POST',
        `${API}/types/tree-move`,
        { kind: 'pages', alias: 'note', folder: 'Shop' },
        workspace,
      ),
    )
  /** The administrator's workspace. */
  const opened = async (s: Site, name: string) =>
    (
      (await (await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  /** The note type given a field in a workspace. */
  const withField = async (s: Site, name: string, pages: Array<[string, string]> = []) => {
    const key = await opened(s, name)
    for (const [page, text] of pages) await s.ok(await s.edit(page, text, key, s.admin))
    const id = (await new ContentTypeRepository(s.db).byAlias('note'))?.key as string
    const at = `${V1}/document-type/${id}`
    const now = (await (await s.call(s.admin, 'GET', at, undefined, key)).json()) as Model
    await s.ok(
      await s.call(
        s.admin,
        'PUT',
        at,
        {
          ...now,
          properties: [...now.properties, { ...property('added', 'Added'), sortOrder: 9 }],
        },
        key,
      ),
    )
    return key
  }
  const stands = (s: Site) => {
    expect(textOf(s, NOTE)).toBeUndefined()
    expect(textOf(s, MOVED)).toContain('added:')
  }
  const at = () => new Date(Date.now() + 3 * 3600_000)
  const after = (time: Date) => new Date(time.getTime() + 1000)

  test('scheduled, it is published at its time', async () => {
    const s = await waitingSite()
    const key = await withField(s, 'Later')
    const time = at()
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/publish`, { at: time.toISOString() }),
    )
    const moved = await s.call(s.admin, 'POST', `${API}/types/tree-move`, {
      kind: 'pages',
      alias: 'note',
      folder: 'Shop',
    })
    expect(moved.status, await moved.clone().text()).toBe(200)
    // Looked at since, as someone working in it does.
    await s.ok(await s.call(s.admin, 'GET', `${API}/types`, undefined, key))
    expect((await s.admin.server.runScheduledWorkspaces(after(time))).published).toEqual([key])
    stands(s)
  })

  test('approved, it is still approved, and published at its time', async () => {
    const s = await waitingSite()
    const page = await s.page('policy', 'Privacy')
    const key = await withField(s, 'Approved', [[page, 'Privacy new']])
    const time = at()
    const { findings } = await s.admin.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: findings.map((f) => f.id),
        at: time.toISOString(),
      }),
      201,
    )
    await s.approve(s.people.legal, key)
    const before = (await s.request(key, s.admin)).request
    expect(before?.state).toBe('approved')
    await moveNote(s)
    await s.call(s.admin, 'GET', `${API}/types`, undefined, key)
    const now = (await s.request(key, s.admin)).request
    expect([now?.state, now?.approvedAt]).toEqual([before?.state, before?.approvedAt] as never)
    await s.admin.server.runScheduledWorkspaces(after(time))
    expect((await s.viewOf(key, s.admin)).state).toBe('published')
    stands(s)
    expect((await s.inMain(page)).body).toBe('Privacy new')
  })

  test('in a release, it is published with the rest; so is one another workspace of it moves', async () => {
    const s = await waitingSite()
    const one = await withField(s, 'One')
    const two = await opened(s, 'Two')
    await moveNote(s, two)
    for (const order of [
      [one, two],
      [two, one],
    ]) {
      const release = await make(s, s.admin, `Release ${order.indexOf(one)}`, order)
      const rehearsed = await releaseCall(s, s.admin, 'POST', `${release.key}/publish`, {
        rehearse: true,
        accept: ACCEPT,
      })
      expect(rehearsed.status, await rehearsed.clone().text()).toBe(200)
      if (order[0] === two) {
        await s.ok(
          await releaseCall(s, s.admin, 'POST', `${release.key}/publish`, { accept: ACCEPT }),
        )
        stands(s)
      } else await s.ok(await releaseCall(s, s.admin, 'DELETE', release.key), 204)
    }
  })

  test('staged on another site that has moved it, it is published where that site has it', async () => {
    const from = await waitingSite()
    const key = await withField(from, 'Sent on')
    const sent = await from.ok(await from.remote(from.admin, 'GET', `workspaces/${key}/change`))
    const [bundle, sha256] = [await sent.arrayBuffer(), sent.headers.get('crombolo-sha256')]
    // Only now: on Postgres the two have one database after the other.
    const to = await waitingSite()
    await giveAdminsInstallCode(to.admin)
    await moveNote(to)
    const staged = await to.admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/changes?stage=true`, {
        method: 'PUT',
        body: bundle,
        headers: {
          cookie: to.admin.cookie(),
          'crombolo-sha256': sha256 as string,
          'content-type': 'application/gzip',
        },
      }),
    )
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace, conflicts } = (await staged.json()) as {
      workspace: string
      conflicts: unknown[]
    }
    expect(conflicts).toEqual([])
    await to.ok(await to.merge(to.admin, workspace, { accept: ACCEPT }))
    stands(to)
  })
})
