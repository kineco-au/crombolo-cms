/**
 * Story 892: what a workspace offers on pages, media, Library items and blueprints, each tried
 * on an item of each origin and judged by what the workspace, Main and another workspace show.
 */
import { expect } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { encodePng } from '@crombolo/server'
import { BACKOFFICE, V1 } from './harness.ts'
import { undone } from './undone.ts'
import {
  type ContentKind,
  type OperationsSite,
  ORIGINS,
  type Origin,
  type Seen,
  type Try,
  WORKSPACES,
} from './workspace-operations.ts'

const GOES_LIVE = 'go live when it is published'
const MADE_HERE = 'goes live with it and can’t be taken down there'

const SAVED = ['made', 'changed']

/** Two workspaces on a site: the one tried, and another that has something of its own. */
async function two(s: OperationsSite, kind: ContentKind) {
  const here = await s.opened()
  const other = await s.opened()
  await s.make(kind, s.fresh('Theirs'), null, other)
  // The Library and blueprints are listed by name, Main's own until the publish.
  const look = async (workspace?: string) => {
    const seen = await s.seen(kind, workspace)
    return kind === 'document' || kind === 'media'
      ? seen
      : seen.sort((a, b) => a.key.localeCompare(b.key))
  }
  const one = async (key: string, workspace?: string): Promise<Seen | undefined> =>
    (await look(workspace)).find((i) => i.key === key)
  return {
    here,
    other,
    look,
    one,
    names: async (parent: string | null, workspace?: string) =>
      (await look(workspace)).filter((i) => i.parent === parent).map((i) => i.name),
    /** What of an item waits for the publish: Main's moves, orders and deletes do. */
    waiting: async (key: string) =>
      (
        await s.read<{ items: Array<{ key: string; kind: string }> }>(
          `${WORKSPACES}/${here}/changes`,
        )
      ).items.flatMap((i) => (i.key === key && !SAVED.includes(i.kind) ? [i.kind] : [])),
    quiet: <R>(act: () => Promise<R>) => s.quiet(look, other, act),
    /** Publishes, and Main is then as the workspace was. */
    async live() {
      const was = await look(here)
      await s.publish(here)
      expect(await look()).toEqual(was)
    },
  }
}

const id = (key: string | null) => (key ? { id: key } : null)

/** The reads, makes and changes each kind has alike. */
function shared(kind: ContentKind, Kind: string): Try[] {
  const nested = kind === 'document' || kind === 'media'
  return [
    {
      operations: [`Get${Kind}ById`, `GetItem${Kind}`, `GetTree${Kind}Root`],
      says: 'is read, looked up and listed',
      async run(s, origin) {
        const t = await two(s, kind)
        const key = await s.item(kind, origin, t.here)
        const seen = await t.one(key, t.here)
        expect(seen?.parent).toBeNull()
        const [item] = await s.read<Array<Record<string, unknown>>>(
          `/item/${kind}?id=${key}`,
          t.here,
        )
        expect(item?.id).toBe(key)
        const variants = item?.variants as Array<{ name: string }> | undefined
        expect(variants?.[0]?.name ?? item?.name).toBe(seen?.name as string)
        expect(seen?.name.endsWith(' changed')).toBe(origin === 'changed')
        if (origin === 'made') {
          for (const elsewhere of [undefined, t.other]) {
            expect(await s.status(`/${kind}/${key}`, elsewhere)).toBe(404)
            expect(await s.read<unknown[]>(`/item/${kind}?id=${key}`, elsewhere)).toEqual([])
          }
        } else expect((await t.one(key))?.name).not.toEndWith('changed')
      },
    },
    ...(kind === 'document-blueprint'
      ? []
      : [
          {
            operations: [`GetItem${Kind}Search`],
            says: 'is found by its name',
            async run(s: OperationsSite, origin: Origin) {
              const t = await two(s, kind)
              const name = s.fresh('Sought')
              const key = await s.item(kind, origin, t.here, null, name)
              const found = async (workspace?: string) =>
                (
                  await s.read<{ items: Array<{ id: string }> }>(
                    `/item/${kind}/search?query=${encodeURIComponent(name)}&skip=0&take=100`,
                    workspace,
                  )
                ).items.some((i) => i.id === key)
              expect(await found(t.here)).toBe(true)
              expect([await found(), await found(t.other)]).toEqual(
                origin === 'made' ? [false, false] : [true, true],
              )
            },
          },
        ]),
    {
      operations: [
        `GetTree${Kind}Siblings`,
        `GetTree${Kind}Ancestors`,
        ...(kind === 'document-blueprint' ? [] : [`GetItem${Kind}Ancestors`]),
      ],
      says: 'has its siblings and what is above it',
      async run(s, origin) {
        const t = await two(s, kind)
        const key = await s.item(kind, origin, t.here)
        const next = await s.make(kind, s.fresh('Next'), null, t.here)
        const { items } = await s.read<{ items: Array<{ id: string }> }>(
          `/tree/${kind}/siblings?target=${key}&before=100&after=100`,
          t.here,
        )
        const top = await s.read<{ items: Array<{ id: string }> }>(
          `/tree/${kind}/root?skip=0&take=100`,
          t.here,
        )
        expect(items.map((i) => i.id)).toEqual(top.items.map((i) => i.id))
        expect(items.map((i) => i.id)).toContain(next)
        if (!nested) {
          await s.read(`/tree/${kind}/ancestors?descendantId=${key}`, t.here)
          if (kind === 'element')
            expect(await s.read<unknown[]>(`/item/${kind}/ancestors?id=${key}`, t.here)).toEqual([
              { id: key, ancestors: [] },
            ])
          return
        }
        for (const origin of ORIGINS) {
          if (origin !== 'made' && (await t.one(key)) === undefined) continue
          const child = await s.item(kind, origin, t.here, key)
          const above = await s.read<Array<{ id: string }>>(
            `/tree/${kind}/ancestors?descendantId=${child}`,
            t.here,
          )
          expect(above.map((i) => i.id)).toEqual([key])
          const [item] = await s.read<Array<{ ancestors: Array<{ id: string }> }>>(
            `/item/${kind}/ancestors?id=${child}`,
            t.here,
          )
          expect(item?.ancestors.map((i) => i.id)).toEqual([key])
        }
      },
    },
    {
      operations: [`Post${Kind}`],
      says: nested ? 'has one made under it' : 'has one made beside it',
      async run(s, origin) {
        const t = await two(s, kind)
        const beside = await s.item(kind, origin, t.here)
        const parent = nested ? beside : null
        const name = s.fresh('Made')
        const key = await t.quiet(() => s.make(kind, name, parent, t.here))
        expect(await t.one(key, t.here)).toMatchObject({ name, parent })
        await t.live()
        expect(await t.one(key)).toMatchObject({ name, parent })
      },
    },
    {
      operations: [`Put${Kind}ById`],
      says: 'is changed',
      async run(s, origin) {
        const t = await two(s, kind)
        const key = await s.item(kind, origin, t.here)
        const name = s.fresh('Renamed')
        await t.quiet(() => s.change(kind, key, name, t.here))
        const now = { name, title: kind === 'media' ? null : name }
        expect(await t.one(key, t.here)).toMatchObject(now)
        await t.live()
        expect(await t.one(key)).toMatchObject(now)
      },
    },
  ]
}

/** What takes an item away: in the workspace at once, in Main at the publish. */
function removals(
  kind: 'document' | 'media' | 'element' | 'document-blueprint',
  ways: ReadonlyArray<{
    operation: string
    method: string
    path: (key: string) => string
    bins: boolean
  }>,
): Try[] {
  const nested = kind === 'document' || kind === 'media'
  const gone = async (s: OperationsSite, key: string, workspace?: string) => {
    expect(await s.status(`/${kind}/${key}`, workspace)).toBe(404)
    expect(await s.read<unknown[]>(`/item/${kind}?id=${key}`, workspace)).toEqual([])
  }
  return ways.flatMap(({ operation, method, path, bins }): Try[] => [
    {
      operations: [operation],
      says: `is ${method === 'DELETE' ? 'deleted' : 'moved to the recycle bin'}`,
      async run(s, origin) {
        const t = await two(s, kind)
        const key = await s.item(kind, origin, t.here)
        const below = nested ? await s.item(kind, origin, t.here, key) : undefined
        const was = await t.look(t.here)
        await t.quiet(() => s.ok(method, path(key), undefined, t.here))
        const without = was.filter((i) => i.key !== key && i.key !== below)
        if (origin === 'made')
          for (const each of [key, below]) if (each) await gone(s, each, t.here)
        // One of Main's in the bin at the publish is shown until then; one deleted is not.
        const stays = origin !== 'made' && bins
        expect(await t.look(t.here)).toEqual(stays ? was : without)
        if (origin !== 'made') expect(await t.waiting(key)).toEqual([bins ? 'trash' : 'delete'])
        await s.publish(t.here)
        expect(await t.look()).toEqual(without)
        const bin = kind === 'document-blueprint' ? [] : await s.binned(kind)
        expect(bin.includes(key)).toBe(bins && origin !== 'made')
        if (origin === 'made') for (const each of [key, below]) if (each) await gone(s, each)
      },
    },
    ...(nested
      ? [
          {
            operations: [operation],
            says: `is ${method === 'DELETE' ? 'deleted' : 'binned'} from under one of another origin`,
            async run(s: OperationsSite, origin: Origin) {
              const t = await two(s, kind)
              const under = origin === 'made' ? 'untouched' : 'made'
              const parent = await s.item(kind, under, t.here)
              const key = await s.item(kind, origin, t.here, origin === 'made' ? parent : null)
              if (origin !== 'made') await move(s, kind, key, parent, t.here)
              await t.quiet(() => s.ok(method, path(key), undefined, t.here))
              expect(await t.one(parent, t.here)).toBeDefined()
              await s.publish(t.here)
              expect(await t.one(key)).toBeUndefined()
              expect((await t.one(parent))?.parent).toBeNull()
              expect((await s.binned(kind as 'document' | 'media')).includes(key)).toBe(
                bins && origin !== 'made',
              )
            },
          },
        ]
      : []),
  ])
}

const move = (
  s: OperationsSite,
  kind: ContentKind,
  key: string,
  to: string | null,
  workspace?: string,
) => s.ok('PUT', `/${kind}/${key}/move`, { target: id(to) }, workspace)

/** Moves and orders, for the kinds that nest. */
function places(kind: 'document' | 'media', Kind: string): Try[] {
  const order = async (
    s: OperationsSite,
    parent: string | null,
    keys: string[],
    workspace: string,
  ) =>
    s.ok(
      'PUT',
      `/${kind}/sort`,
      { parent: id(parent), sorting: keys.map((key, sortOrder) => ({ id: key, sortOrder })) },
      workspace,
    )
  const NAMES = ['B', 'C', 'A']
  /** Under it: one of each origin, or made ones where it is the workspace's own. */
  const three = async (s: OperationsSite, origin: Origin, parent: string, here: string) => {
    const keys: string[] = []
    for (const [n, name] of NAMES.entries())
      keys.push(
        await s.item(
          kind,
          origin === 'made' ? 'made' : (ORIGINS[(n + 1) % 3] as Origin),
          here,
          parent,
          name,
        ),
      )
    return keys
  }
  return [
    {
      operations: [`Put${Kind}ByIdMove`, `GetTree${Kind}Children`],
      says: 'is moved under one of each origin, with what is below it, and to the top',
      async run(s, origin) {
        const t = await two(s, kind)
        const key = await s.item(kind, origin, t.here)
        const below = await s.item(kind, origin, t.here, key)
        const placed = await t.one(key, t.here)
        for (const to of ORIGINS) {
          const target = await s.item(kind, to, t.here)
          await t.quiet(() => move(s, kind, key, target, t.here))
          // A page of Main's stays where it is in the tree until the publish.
          const parent = origin === 'made' ? target : null
          expect(await t.one(key, t.here), `under ${to}`).toEqual({ ...placed, parent } as Seen)
          expect(await t.one(below, t.here), `under ${to}`).toMatchObject({ parent: key })
          expect(await t.waiting(key)).toEqual(origin === 'made' ? [] : ['move'])
          const [item] = await s.read<Array<{ parent: { id: string } | null }>>(
            `/item/${kind}?id=${key}`,
            t.here,
          )
          expect(item?.parent?.id ?? null).toBe(parent)
        }
        await t.quiet(() => move(s, kind, key, null, t.here))
        expect(await t.one(key, t.here)).toEqual(placed)
        expect(await t.waiting(key)).toEqual([])
      },
    },
    ...ORIGINS.map(
      (to): Try => ({
        operations: [`Put${Kind}ByIdMove`],
        says: `is moved under ${{ made: 'one made there', untouched: 'one of Main’s', changed: 'one of Main’s changed there' }[to]} and published`,
        async run(s, origin) {
          const t = await two(s, kind)
          const key = await s.item(kind, origin, t.here)
          const below = await s.item(kind, origin, t.here, key)
          const target = await s.item(kind, to, t.here)
          await s.item(kind, to, t.here, target)
          await move(s, kind, key, target, t.here)
          const was = (await t.look(t.here)).map((i) =>
            i.key === key ? { ...i, parent: target } : i,
          )
          await s.publish(t.here)
          const now = await t.look()
          expect(now.map((i) => i.key).sort()).toEqual(was.map((i) => i.key).sort())
          for (const each of was) expect(now).toContainEqual(each)
          expect(now.filter((i) => i.parent === target).at(-1)?.key).toBe(key)
          expect(now.find((i) => i.key === below)?.parent).toBe(key)
        },
      }),
    ),
    {
      operations: [`Put${Kind}Sort`],
      says: 'has what is under it put in order',
      async run(s, origin) {
        const t = await two(s, kind)
        const parent = await s.item(kind, origin, t.here)
        const [b, c, a] = (await three(s, origin, parent, t.here)) as [string, string, string]
        await t.quiet(() => order(s, parent, [a, b, c], t.here))
        const under = async (workspace?: string) =>
          (await t.look(workspace)).filter((i) => i.parent === parent).map((i) => i.key)
        // Main’s keep Main’s order until the publish.
        if (origin === 'made') expect(await under(t.here)).toEqual([a, b, c])
        await s.publish(t.here)
        expect(await under()).toEqual([a, b, c])
      },
    },
    {
      operations: [`Put${Kind}ByIdSortChildren`],
      says: 'has what is under it put in order by name',
      async run(s, origin) {
        const t = await two(s, kind)
        const parent = await s.item(kind, origin, t.here)
        await three(s, origin, parent, t.here)
        await t.quiet(() =>
          s.ok(
            'PUT',
            `/${kind}/${parent}/sort-children`,
            { field: 'Name', direction: 'Descending' },
            t.here,
          ),
        )
        const first = async (workspace?: string) =>
          (await t.names(parent, workspace)).map((name) => name[0])
        if (origin === 'made') expect(await first(t.here)).toEqual(['C', 'B', 'A'])
        await s.publish(t.here)
        expect(await first()).toEqual(['C', 'B', 'A'])
      },
    },
    {
      operations: [`Put${Kind}RootSortChildren`],
      says: 'is put in order by name at the top',
      async run(s, origin) {
        const t = await two(s, kind)
        const last = await s.item(kind, origin, t.here, null, s.fresh('Zz'))
        const first = await s.item(kind, origin, t.here, null, s.fresh('Aa'))
        await t.quiet(() =>
          s.ok(
            'PUT',
            `/${kind}/root/sort-children`,
            { field: 'Name', direction: 'Ascending' },
            t.here,
          ),
        )
        const inOrder = async (workspace?: string) => {
          const keys = (await t.look(workspace)).map((i) => i.key)
          return keys.indexOf(first) < keys.indexOf(last)
        }
        if (origin === 'made') expect(await inOrder(t.here)).toBe(true)
        await s.publish(t.here)
        expect(await inOrder()).toBe(true)
      },
    },
  ]
}

/** Publishing is the workspace's own, so an item in it is refused one, saying so (story 793). */
function liveness(kind: 'document' | 'element', Kind: string): Try[] {
  const cultures = { publishSchedules: [{ culture: null }] }
  return [
    {
      operations: [
        `Put${Kind}ByIdPublish`,
        `Put${Kind}ByIdUpdateAndPublish`,
        ...(kind === 'document' ? ['PutDocumentByIdPublishWithDescendants'] : []),
      ],
      says: 'is not published in it, saying why',
      async run(s, origin) {
        const t = await two(s, kind)
        const key = await s.item(kind, origin, t.here)
        const whole = { ...(await s.read(`/${kind}/${key}`, t.here)), cultures: [] }
        await t.quiet(async () => {
          await s.refused(GOES_LIVE, 'PUT', `/${kind}/${key}/publish`, cultures, t.here)
          await s.refused(GOES_LIVE, 'PUT', `/${kind}/${key}/update-and-publish`, whole, t.here)
          if (kind === 'document')
            await s.refused(
              GOES_LIVE,
              'PUT',
              `/document/${key}/publish-with-descendants`,
              { cultures: [], includeUnpublishedDescendants: true },
              t.here,
            )
        })
      },
    },
    {
      operations: [`Post${Kind}CreateAndPublish`],
      says: 'has none made and published beside it, saying why',
      origins: ['made'],
      async run(s) {
        const t = await two(s, kind)
        const asked = { ...s.body(kind, 'Offers'), cultures: [] }
        const before = await t.look(t.here)
        await s.refused(GOES_LIVE, 'POST', `/${kind}/create-and-publish`, asked, t.here)
        expect(await t.look(t.here)).toEqual(before)
      },
    },
    {
      operations: [`Put${Kind}ByIdUnpublish`],
      says: 'is taken down, or refused where it was never live',
      async run(s, origin) {
        const t = await two(s, kind)
        const key = await s.item(kind, origin, t.here)
        const state = async (workspace?: string) =>
          (await s.read<{ variants: Array<{ state: string }> }>(`/${kind}/${key}`, workspace))
            .variants[0]?.state
        const down = ['PUT', `/${kind}/${key}/unpublish`, { cultures: null }, t.here] as const
        if (origin === 'made') return s.refused(MADE_HERE, ...down)
        const was = await state()
        expect(was).toBe(
          s.inMain === 'live'
            ? 'Published'
            : s.inMain === 'draft'
              ? 'PublishedPendingChanges'
              : 'Draft',
        )
        await t.quiet(() => s.ok(...down))
        expect(await state(t.here)).toBe('Draft')
        expect(await state()).toBe(was)
        await s.publish(t.here)
        expect(await state()).toBe('Draft')
      },
    },
  ]
}

/** An earlier version brought back, from the versions the workspace lists. */
const rollback = (kind: 'document' | 'element', Kind: string): Try => ({
  operations: [
    `Get${Kind}VersionById`,
    `Put${Kind}VersionByIdPreventCleanup`,
    `Post${Kind}VersionByIdRollback`,
  ],
  says: 'has its versions read and kept there alone, and is rolled back to the first',
  async run(s, origin) {
    const t = await two(s, kind)
    const name = s.fresh('First')
    const key = await s.item(kind, origin, t.here, null, name)
    const first = s.inMain === 'draft' || s.inMain === 'down' ? `${name} before` : name
    const second = s.fresh('Second')
    await s.change(kind, key, second, t.here)
    const history = () =>
      s.read<{ versions: Array<{ id: string; kept: boolean }> }>(
        `${BACKOFFICE}/crombolo/api/history/content/${key}/history`,
        t.here,
      )
    const { versions } = await history()
    const [newest, oldest] = [versions[0]?.id as string, versions.at(-1)?.id as string]
    const version = async (id: string) =>
      (await s.read<{ values: Array<{ value: unknown }> }>(`/${kind}-version/${id}`, t.here)).values
    expect((await version(newest)).map((v) => v.value)).toEqual([second])
    expect((await version(oldest)).map((v) => v.value)).toEqual([first])
    for (const elsewhere of [undefined, t.other])
      expect(await s.status(`/${kind}-version/${newest}`, elsewhere)).toBe(404)
    const keep = `/${kind}-version/${newest}/prevent-cleanup?preventCleanup=true`
    await t.quiet(() => s.ok('PUT', keep, undefined, t.here))
    expect((await history()).versions.filter(({ kept }) => kept).map(({ id }) => id)).toEqual([
      newest,
    ])
    await t.quiet(() => s.ok('POST', `/${kind}-version/${oldest}/rollback`, undefined, t.here))
    expect(await t.one(key, t.here)).toMatchObject({ name: first, title: first })
    await t.live()
    expect(await t.one(key)).toMatchObject({ name: first, title: first })
  },
})

const PAGES: Try[] = [
  ...shared('document', 'Document'),
  ...removals('document', [
    {
      operation: 'PutDocumentByIdMoveToRecycleBin',
      method: 'PUT',
      path: (key) => `/document/${key}/move-to-recycle-bin`,
      bins: true,
    },
    {
      operation: 'DeleteDocumentById',
      method: 'DELETE',
      path: (key) => `/document/${key}`,
      bins: false,
    },
  ]),
  ...places('document', 'Document'),
  ...liveness('document', 'Document'),
  rollback('document', 'Document'),
  {
    operations: ['PatchDocumentByIdPatch'],
    says: 'is patched',
    async run(s, origin) {
      const t = await two(s, 'document')
      const key = await s.item('document', origin, t.here)
      const name = s.fresh('Patched')
      const operations = [
        { op: 'replace', path: '/values/0/value', value: name },
        { op: 'replace', path: '/variants/0/name', value: name },
      ]
      await t.quiet(() => s.ok('PATCH', `/document/${key}/patch`, { operations }, t.here))
      expect(await t.one(key, t.here)).toMatchObject({ name, title: name })
      await t.live()
    },
  },
  ...ORIGINS.map(
    (to): Try => ({
      operations: ['PostDocumentByIdCopy'],
      says: `is copied, with what is below it, under one that is ${to}`,
      async run(s, origin) {
        const t = await two(s, 'document')
        // What Main makes later still stands before what the workspace made, once it is published.
        const first = origin === 'made' ? await s.item('document', to, t.here) : undefined
        const key = await s.item('document', origin, t.here, null, s.fresh('Source'))
        const below = await s.item('document', origin, t.here, key)
        const target = first ?? (await s.item('document', to, t.here))
        const copy = s.keyOf(
          await t.quiet(() =>
            s.ok(
              'POST',
              `/document/${key}/copy`,
              { target: id(target), relateToOriginal: false, includeDescendants: true },
              t.here,
            ),
          ),
        )
        const source = await t.one(key, t.here)
        expect(await t.one(copy, t.here)).toMatchObject({
          name: source?.name as string,
          title: source?.title,
          parent: target,
        })
        const beneath = (await t.look(t.here)).filter((i) => i.parent === copy)
        expect(beneath.map((i) => i.title)).toEqual([(await t.one(below, t.here))?.title])
        await t.live()
      },
    }),
  ),
  {
    operations: ['GetDocumentByIdPreviewUrl'],
    says: 'has an address to preview it at',
    async run(s, origin) {
      const t = await two(s, 'document')
      const key = await s.item('document', origin, t.here)
      const answer = await s.ok('GET', `/document/${key}/preview-url`, undefined, t.here)
      expect(((await answer.json()) as { url: string }).url).toContain(key)
      const name = (await t.one(key, t.here))?.name as string
      expect(await (await s.h.call(`/${key}`)).text()).toContain(name)
    },
  },
  {
    operations: [
      'GetDocumentByIdPublicAccess',
      'PostDocumentByIdPublicAccess',
      'PutDocumentByIdPublicAccess',
      'DeleteDocumentByIdPublicAccess',
    ],
    says: 'is kept to members, by sign-in pages of each origin, and opened again',
    async run(s, origin) {
      const groups = [s.fresh('Gold'), s.fresh('Silver')] as [string, string]
      for (const name of groups) await s.ok('POST', '/member-group', { name })
      const t = await two(s, 'document')
      const key = await s.item('document', origin, t.here)
      const rule = (group: string, page: string) => ({
        memberUserNames: [],
        memberGroupNames: [group],
        loginDocument: { id: page },
        errorDocument: { id: page },
      })
      const path = `/document/${key}/public-access`
      const who = async (workspace?: string) => {
        const answer = await s.send('GET', path, undefined, workspace)
        if (answer.status === 404) return null
        const said = (await answer.json()) as {
          groups: Array<{ name: string }>
          loginDocument: { id: string }
        }
        return [said.groups.map((g) => g.name).join(), said.loginDocument.id]
      }
      const [made, mains, changed] = [
        await s.item('document', 'made', t.here),
        await s.item('document', 'untouched', t.here),
        await s.item('document', 'changed', t.here),
      ] as [string, string, string]
      await t.quiet(async () => {
        await s.ok('POST', path, rule(groups[0], made), t.here)
        expect(await who(t.here)).toEqual([groups[0], made])
        await s.ok('PUT', path, rule(groups[1], mains), t.here)
        expect(await who(t.here)).toEqual([groups[1], mains])
        await s.ok('DELETE', path, undefined, t.here)
        expect(await who(t.here)).toBeNull()
        await s.ok('POST', path, rule(groups[1], changed), t.here)
        await s.ok('PUT', path, rule(groups[0], made), t.here)
        expect(await who()).toBeNull()
        expect(await who(t.other)).toBeNull()
      })
      await s.publish(t.here)
      expect(await who()).toEqual([groups[0], made])
    },
  },
]

const picture = (shade: number) =>
  encodePng({
    width: 2,
    height: 2,
    data: new Uint8Array(16).fill(shade),
  }) as Uint8Array<ArrayBuffer>

let shade = 0
/** A picture made in Main or a workspace, and where its file is. */
async function image(s: OperationsSite, parent: string | null, workspace?: string) {
  const temporaryFileId = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', temporaryFileId)
  form.set('File', new File([picture(++shade)], 'picture.png'))
  const sent = await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  expect(sent.status).toBe(201)
  const value = { src: '', temporaryFileId, crops: [], focalPoint: null }
  const made = await s.ok(
    'POST',
    '/media',
    {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: id(parent),
      values: [{ alias: 'umbracoFile', culture: null, segment: null, value }],
      variants: [{ culture: null, segment: null, name: s.fresh('Picture') }],
    },
    workspace,
  )
  const key = s.keyOf(made)
  const { values } = await s.read<{ values: Array<{ alias: string; value: { src: string } }> }>(
    `/media/${key}`,
    workspace,
  )
  const src = values.find((v) => v.alias === 'umbracoFile')?.value.src as string
  const file = join(s.root, 'media', ...src.replace(/^\/media\//, '').split('/'))
  expect(existsSync(file)).toBe(true)
  return { key, src, file }
}
export const pictureOf = async (s: OperationsSite, origin: Origin, workspace: string) => {
  const one = await image(s, null, origin === 'made' ? workspace : undefined)
  if (origin !== 'changed') return one
  const now = await s.read(`/media/${one.key}`, workspace)
  const variants = [{ culture: null, segment: null, name: 'Picture changed' }]
  await s.ok('PUT', `/media/${one.key}`, { ...now, variants }, workspace)
  return one
}

/** Story 891: what uses it there, said before it goes; a page holding its key in its text uses it. */
const used = (kind: 'document' | 'media' | 'element', T: string): Try => ({
  operations: [
    `Get${T}ByIdReferencedBy`,
    `Get${T}AreReferenced`,
    `Get${T}${kind === 'element' ? 'Folder' : ''}ByIdReferencedDescendants`,
  ],
  says: 'is said to be used by a page made there, and by no other workspace’s',
  async run(s, origin) {
    const t = await two(s, kind)
    const folder =
      kind === 'element'
        ? s.keyOf(
            await s.ok('POST', '/element/folder', {
              id: crypto.randomUUID(),
              name: s.fresh('Folder'),
              parent: null,
            }),
          )
        : await s.item(kind, 'untouched', t.here)
    const key = await s.item(kind, origin, t.here, folder)
    const uses = async (workspace: string) => {
      const items = async (path: string) =>
        (
          await s.read<{ items: Array<{ id: string }> }>(`/${kind}${path}skip=0&take=20`, workspace)
        ).items.map((i) => i.id)
      return {
        by: await items(`/${key}/referenced-by?`),
        used: await items(`/are-referenced?id=${key}&`),
        below: await items(
          `${kind === 'element' ? '/folder' : ''}/${folder}/referenced-descendants?`,
        ),
      }
    }
    await s.make('document', key, null, t.other)
    expect(await uses(t.here)).toEqual({ by: [], used: [], below: [] })
    const page = await s.make('document', key, null, t.here)
    expect(await uses(t.here)).toEqual({ by: [page], used: [key], below: [key] })
  },
})

const MEDIA: Try[] = [
  ...shared('media', 'Media'),
  ...removals('media', [
    {
      operation: 'PutMediaByIdMoveToRecycleBin',
      method: 'PUT',
      path: (key) => `/media/${key}/move-to-recycle-bin`,
      bins: true,
    },
    { operation: 'DeleteMediaById', method: 'DELETE', path: (key) => `/media/${key}`, bins: false },
  ]),
  ...places('media', 'Media'),
  {
    operations: ['GetCollectionMedia', 'GetMediaUrls', 'GetImagingResizeUrls'],
    says: 'is shown in its folder’s list, with its picture',
    async run(s, origin) {
      const t = await two(s, 'media')
      const one = await pictureOf(s, origin, t.here)
      const list = await s.read<{ items: Array<{ id: string }> }>(
        '/collection/media?skip=0&take=500',
        t.here,
      )
      expect(list.items.map((i) => i.id)).toContain(one.key)
      for (const path of ['/media/urls?', '/imaging/resize/urls?width=10&height=10&']) {
        const [answer] = await s.read<Array<{ urlInfos: Array<{ url: string }> }>>(
          `${path}id=${one.key}`,
          t.here,
        )
        expect(answer?.urlInfos[0]?.url).toContain(one.src)
      }
    },
  },
  ...(['PUT', 'DELETE'] as const).map(
    (method): Try => ({
      operations: [method === 'PUT' ? 'PutMediaByIdMoveToRecycleBin' : 'DeleteMediaById'],
      says: `${method === 'PUT' ? 'is binned' : 'is deleted'} with its file, kept where Main has it`,
      async run(s, origin) {
        const t = await two(s, 'media')
        const one = await pictureOf(s, origin, t.here)
        const path =
          method === 'PUT' ? `/media/${one.key}/move-to-recycle-bin` : `/media/${one.key}`
        await s.ok(method, path, undefined, t.here)
        expect(existsSync(one.file)).toBe(origin !== 'made')
        await s.publish(t.here)
        // One deleted has its file kept where nobody is served it (story 943).
        expect(existsSync(one.file)).toBe(origin !== 'made' && method === 'PUT')
        if (origin === 'made') return
        const changes = `${BACKOFFICE}/crombolo/api/changes`
        const { items } = await s.h.json<{ items: Array<{ id: string }> }>(changes)
        await undone(s.h, items[0]?.id as string)
        expect(existsSync(one.file)).toBe(true)
        expect(await s.status(`/media/${one.key}`)).toBe(200)
      },
    }),
  ),
  {
    operations: ['DeleteMediaById'],
    says: 'is deleted, and its file stays while another there uses it',
    origins: ['made'],
    async run(s) {
      const t = await two(s, 'media')
      const one = await image(s, null, t.here)
      const again = await s.make('media', 'Another', null, t.here)
      const values = [
        { alias: 'umbracoFile', culture: null, segment: null, value: { src: one.src } },
      ]
      await s.ok('DELETE', `/media/${again}`, undefined, t.here)
      const second = s.keyOf(
        await s.ok(
          'POST',
          '/media',
          {
            mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
            parent: null,
            values,
            variants: [{ culture: null, segment: null, name: 'The same file' }],
          },
          t.here,
        ),
      )
      await s.ok('DELETE', `/media/${one.key}`, undefined, t.here)
      expect(existsSync(one.file)).toBe(true)
      await s.ok('DELETE', `/media/${second}`, undefined, t.here)
      expect(existsSync(one.file)).toBe(false)
    },
  },
]

const libraryFolder = async (s: OperationsSite) => {
  const key = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id: key, name: s.fresh('Folder'), parent: null })
  return key
}

const LIBRARY: Try[] = [
  ...shared('element', 'Element'),
  ...removals('element', [
    {
      operation: 'PutElementByIdMoveToRecycleBin',
      method: 'PUT',
      path: (key) => `/element/${key}/move-to-recycle-bin`,
      bins: true,
    },
    {
      operation: 'DeleteElementById',
      method: 'DELETE',
      path: (key) => `/element/${key}`,
      bins: false,
    },
  ]),
  ...liveness('element', 'Element'),
  rollback('element', 'Element'),
  {
    operations: [
      'PutElementByIdMove',
      'GetTreeElementChildren',
      'GetTreeElementAncestors',
      'GetItemElementAncestors',
    ],
    says: 'is moved into a folder and back',
    async run(s, origin) {
      const t = await two(s, 'element')
      const folder = await libraryFolder(s)
      const key = await s.item('element', origin, t.here)
      await t.quiet(() => move(s, 'element', key, folder, t.here))
      if (origin === 'made') expect(await t.one(key, t.here)).toMatchObject({ parent: folder })
      else expect(await t.waiting(key)).toEqual(['move'])
      await s.read(`/tree/element/children?parentId=${folder}&skip=0&take=10`, t.here)
      const above = await s.read<Array<{ id: string }>>(
        `/tree/element/ancestors?descendantId=${key}`,
        t.here,
      )
      expect(above.map((i) => i.id)).toEqual(origin === 'made' ? [folder] : [])
      const [item] = await s.read<Array<{ ancestors: Array<{ id: string }> }>>(
        `/item/element/ancestors?id=${key}`,
        t.here,
      )
      expect(item?.ancestors.map((i) => i.id)).toEqual(above.map((i) => i.id))
      await move(s, 'element', key, null, t.here)
      expect(await t.one(key, t.here)).toMatchObject({ parent: null })
      expect(await t.waiting(key)).toEqual([])
      await move(s, 'element', key, folder, t.here)
      await s.publish(t.here)
      expect(await t.one(key)).toMatchObject({ parent: folder })
    },
  },
]

LIBRARY.push({
  operations: ['PostElementByIdCopy'],
  says: 'is copied, into a folder',
  async run(s, origin) {
    const t = await two(s, 'element')
    const folder = await libraryFolder(s)
    const key = await s.item('element', origin, t.here)
    const copy = s.keyOf(
      await t.quiet(() => s.ok('POST', `/element/${key}/copy`, { target: id(folder) }, t.here)),
    )
    const source = await t.one(key, t.here)
    expect(await t.one(copy, t.here)).toMatchObject({ title: source?.title, parent: folder })
    await t.live()
  },
})

const BLUEPRINTS: Try[] = [
  ...shared('document-blueprint', 'DocumentBlueprint'),
  ...removals('document-blueprint', [
    {
      operation: 'DeleteDocumentBlueprintById',
      method: 'DELETE',
      path: (key) => `/document-blueprint/${key}`,
      bins: false,
    },
  ]),
  {
    operations: ['PostDocumentBlueprint', 'GetTreeDocumentBlueprintChildren'],
    says: 'has one made beside it in a folder',
    async run(s, origin) {
      const t = await two(s, 'document-blueprint')
      const folder = crypto.randomUUID()
      const named = { id: folder, name: s.fresh('Folder'), parent: null }
      await s.ok('POST', '/document-blueprint/folder', named)
      const beside = await s.item('document-blueprint', origin, t.here, folder)
      const key = await t.quiet(() => s.make('document-blueprint', 'Made', folder, t.here))
      const under = (await t.look(t.here)).filter((i) => i.parent === folder)
      expect(under.map((i) => i.key).sort()).toEqual([beside, key].sort())
      await t.live()
    },
  },
  {
    operations: ['GetDocumentBlueprintByIdScaffold', 'GetDocumentTypeByIdBlueprint'],
    says: 'is offered for a new page, with what it holds',
    async run(s, origin) {
      const t = await two(s, 'document-blueprint')
      const key = await s.item('document-blueprint', origin, t.here)
      const now = await t.one(key, t.here)
      const offered = await s.read<{ items: Array<{ id: string; name: string }> }>(
        `/document-type/${s.pageType}/blueprint?skip=0&take=500`,
        t.here,
      )
      expect(offered.items.find((i) => i.id === key)?.name).toBe(now?.name as string)
      const page = await s.read<{ id: string; values: Array<{ value: unknown }> }>(
        `/document-blueprint/${key}/scaffold`,
        t.here,
      )
      expect(page.id).not.toBe(key)
      expect(page.values[0]?.value).toBe(now?.title)
    },
  },
  {
    operations: ['PostDocumentBlueprintFromDocument'],
    says: '(a page) has a blueprint made from it',
    async run(s, origin) {
      const t = await two(s, 'document-blueprint')
      const page = await s.item('document', origin, t.here)
      const { values } = await s.read<{ values: Array<{ value: unknown }> }>(
        `/document/${page}`,
        t.here,
      )
      const key = s.keyOf(
        await t.quiet(() =>
          s.ok(
            'POST',
            '/document-blueprint/from-document',
            { document: { id: page }, name: 'From a page', parent: null },
            t.here,
          ),
        ),
      )
      expect(await t.one(key, t.here)).toMatchObject({
        name: 'From a page',
        title: values[0]?.value,
      })
      await t.live()
    },
  },
]

export const CONTENT_TRIES = {
  pages: [...PAGES, used('document', 'Document')],
  media: [...MEDIA, used('media', 'Media')],
  library: [...LIBRARY, used('element', 'Element')],
  blueprints: BLUEPRINTS,
}
