/**
 * Story 393: a bundle's user groups arrive as they were, with the languages they may
 * edit and their verbs on single pages, Library items and fields; and the CMS's lists
 * of sections and verbs come from `@crombolo/crombolo/transfer`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import * as core from '@crombolo/core'
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import * as transfer from '@crombolo/crombolo/transfer'
import {
  ContentTypeRepository,
  type GranularPermission,
  NodeRepository,
  UserGroupRepository,
} from '@crombolo/data'
import {
  type BundleUserGroup,
  bundleGranular,
  type ContentSet,
  exportBundle,
  exportPeople,
  importBundle,
} from '@crombolo/transfer'
import { createPage, type TreeSite, treeSite } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { applyPeopleFile } from './support/people-file.ts'

const READ = 'Umb.Document.Read'
const UPDATE = 'Umb.Document.Update'
const WRITE_FIELD = 'Umb.Document.PropertyValue.Write'
const GROUP = '5d0f3a6e-9c1b-4b0e-8e7f-2a1b3c4d5e6f'

const open: TreeSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

async function site(): Promise<TreeSite> {
  const s = await treeSite()
  open.push(s)
  return s
}

const language = (s: TreeSite, isoCode: string) =>
  s.h.post(`${V1}/language`, {
    isoCode,
    name: isoCode,
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })

const titleKey = async (s: TreeSite) =>
  (await new ContentTypeRepository(s.h.server.db).byKey(s.typeKey))?.properties.find(
    (p) => p.alias === 'title',
  )?.key as string

/**
 * The source's pages as a bundle. Taken before the destination boots: on Postgres every
 * server here shares one database, which booting resets.
 */
async function pagesOf(s: TreeSite, pages: string[]): Promise<ContentSet> {
  const nodes = new NodeRepository(s.h.server.db)
  const roots = await Promise.all(pages.map(async (key) => (await nodes.byKey(key)) as never))
  const { set } = await exportBundle(s.h.server.db, {
    roots,
    asGiven: pages,
    descendants: false,
    snapshot: 'drafts',
    blueprints: false,
    withBlobs: false,
    siteName: 'Source',
    nodeId: 'source',
  })
  return set
}

/** The bundle, carrying these user groups in its people. */
const withGroups = (set: ContentSet, userGroups: BundleUserGroup[]): ContentSet => ({
  ...set,
  people: { memberGroups: [], members: [], userGroups, users: [] },
})

/**
 * Story 478: a site file carries pages and never people, so the pages come first and the
 * groups follow in a users file, as `users import` applies one (story 479).
 */
const brought = new WeakSet<object>()
async function applyGroups(dest: TreeSite, pages: ContentSet, groups: BundleUserGroup[]) {
  if (!brought.has(dest)) {
    brought.add(dest)
    const placed = await importBundle(dest.h.server.db, pages, { nodeId: 'test' })
    expect(placed.check.outstanding).toEqual([])
  }
  return applyPeopleFile(dest.h.server.db, withGroups(pages, groups))
}

const group = (over: Partial<BundleUserGroup> = {}): BundleUserGroup => ({
  key: GROUP,
  alias: 'translators',
  name: 'Translators',
  icon: null,
  sections: ['site'],
  permissions: [READ],
  hasAccessToAllLanguages: false,
  languages: [],
  documentStartNodeKey: null,
  mediaStartNodeKey: null,
  ...over,
})

const rows = (granular: readonly GranularPermission[]) =>
  granular.map((r) => `${r.context}:${r.key}:${r.permission}`).sort()

describe(`a bundle's user groups (${dialectUnderTest})`, () => {
  test('arrive with their languages and their verbs on the same pages, Library items and fields', async () => {
    const source = await site()
    for (const iso of ['da-DK', 'fr-FR']) expect((await language(source, iso)).status).toBe(201)
    const kept = await createPage(source, 'Kept')
    const closed = await createPage(source, 'Closed')
    const absent = await createPage(source, 'Left behind')
    const field = await titleKey(source)
    const saved = await new UserGroupRepository(source.h.server.db).save({
      key: GROUP,
      alias: 'translators',
      name: 'Translators',
      description: null,
      icon: null,
      sections: ['site'],
      languages: ['da-DK', 'fr-FR'],
      hasAccessToAllLanguages: false,
      sharedFields: false,
      startNodes: {
        document: { root: false, key: null },
        media: { root: false, key: null },
        element: { root: false, key: null },
        blueprint: { root: false, key: null },
      },
      permissions: [READ],
      granular: [
        { key: kept, permission: READ, context: 'Document' },
        { key: kept, permission: UPDATE, context: 'Document' },
        { key: closed, permission: '', context: 'Document' },
        { key: absent, permission: UPDATE, context: 'Document' },
        {
          key: source.typeKey,
          permission: `${field}|${WRITE_FIELD}`,
          context: 'DocumentTypeProperty',
        },
      ],
    })
    expect(saved).toBe('saved')

    // The environment's export carries the group whole.
    const people = await exportPeople(source.h.server.db, { members: false, users: true })
    const exported = people.userGroups.find((g) => g.alias === 'translators') as BundleUserGroup
    expect(exported.languages).toEqual(['da-DK', 'fr-FR'])
    expect(exported.granular).toEqual([
      { key: kept, permissions: [READ, UPDATE] },
      { key: closed, permissions: [] },
      { key: absent, permissions: [UPDATE] },
      {
        key: source.typeKey,
        context: 'DocumentTypeProperty',
        permissions: [`${field}|${WRITE_FIELD}`],
      },
    ])

    // The destination has Danish but not French, and gets two of the three pages.
    const pages = await pagesOf(source, [kept, closed])
    const destination = await site()
    expect((await language(destination, 'da-DK')).status).toBe(201)
    // A Library item already here, and a page key that is one of them is not a Library item.
    const item = crypto.randomUUID()
    await new NodeRepository(destination.h.server.db).create({
      key: item,
      parentId: SystemNodes.Root,
      objectType: ObjectTypes.Element,
      text: 'Main banner',
    })
    const withItems = {
      ...exported,
      granular: [
        ...(exported.granular ?? []),
        { key: item, context: 'Element' as const, permissions: [READ] },
        { key: kept, context: 'Element' as const, permissions: [READ] },
      ],
    }
    const result = await applyGroups(destination, pages, [withItems])
    expect(result.check.outstanding).toEqual([])
    const codes = result.check.findings
      .filter((f) => f.subjectType === 'user-group')
      .map((f) => f.code)
    expect(codes).toContain('missing-language')
    expect(codes).toContain('missing-page')

    const here = await new UserGroupRepository(destination.h.server.db).byKey(GROUP)
    expect(here?.hasAccessToAllLanguages).toBe(false)
    expect(here?.languages).toEqual(['da-DK'])
    expect(here?.permissions).toEqual([READ])
    expect(rows(here?.granular ?? [])).toEqual(
      rows([
        { key: kept, permission: READ, context: 'Document' },
        { key: kept, permission: UPDATE, context: 'Document' },
        { key: closed, permission: '', context: 'Document' },
        { key: item, permission: READ, context: 'Element' },
        {
          key: destination.typeKey,
          permission: `${field}|${WRITE_FIELD}`,
          context: 'DocumentTypeProperty',
        },
      ]),
    )
  })

  test('a verb the CMS does not know refuses the bundle; a retired one is read as its replacement', async () => {
    const source = await site()
    const page = await createPage(source, 'Home')
    const pages = await pagesOf(source, [page])
    const destination = await site()
    const unknown = await applyGroups(destination, pages, [
      group({ granular: [{ key: page, permissions: ['Umb.Document.Juggle'] }] }),
    ])
    expect(unknown.runId).toBeUndefined()
    expect(unknown.check.outstanding.map((f) => f.code)).toContain('unknown-permission')
    expect(await new UserGroupRepository(destination.h.server.db).byKey(GROUP)).toBeUndefined()

    const retired = await applyGroups(destination, pages, [
      group({ permissions: ['Umb.Document.CreateBlueprint', READ] }),
    ])
    expect(retired.check.outstanding).toEqual([])
    const here = await new UserGroupRepository(destination.h.server.db).byKey(GROUP)
    expect(here?.permissions.sort()).toEqual([core.DocumentPermissions.Create, READ].sort())
  })

  test('a per-item permission with no key is refused', async () => {
    const source = await site()
    const page = await createPage(source, 'Home')
    const pages = await pagesOf(source, [page])
    const destination = await site()
    const result = await applyGroups(destination, pages, [
      group({ granular: [{ key: '', permissions: [READ] }] }),
    ])
    expect(result.check.outstanding.map((f) => f.code)).toContain('invalid-permission')
  })

  describe('the places a group starts from (story 987)', () => {
    const TREES = ['document', 'media', 'element'] as const
    type Starts = Record<(typeof TREES)[number], 'all' | 'none' | string>
    const save = (s: TreeSite, starts: Starts, sections = ['site', 'media', 'library']) =>
      new UserGroupRepository(s.h.server.db).save({
        ...group({ sections }),
        description: null,
        sharedFields: false,
        granular: [],
        startNodes: {
          ...(Object.fromEntries(
            TREES.map((tree) => [
              tree,
              starts[tree] === 'all'
                ? { root: true, key: null }
                : { root: false, key: starts[tree] === 'none' ? null : starts[tree] },
            ]),
          ) as Record<(typeof TREES)[number], { root: boolean; key: string | null }>),
          blueprint: { root: false, key: null },
        },
      })
    const startsOf = async (s: TreeSite) => {
      const found = (await new UserGroupRepository(s.h.server.db).byKey(GROUP))?.startNodes
      return Object.fromEntries(
        TREES.map((tree) => [tree, found?.[tree].root ? 'all' : (found?.[tree].key ?? 'none')]),
      )
    }
    const exported = async (s: TreeSite) =>
      (await exportPeople(s.h.server.db, { members: false, users: true })).userGroups.find(
        (g) => g.key === GROUP,
      ) as BundleUserGroup
    const made = async (s: TreeSite, objectType: string, key = crypto.randomUUID()) => {
      await new NodeRepository(s.h.server.db).create({
        key,
        parentId: SystemNodes.Root,
        objectType,
        text: 'Place',
      })
      return key
    }
    const KINDS = {
      document: ObjectTypes.Document,
      media: ObjectTypes.Media,
      element: ObjectTypes.ElementContainer,
    }

    const said = (check: { findings: Array<{ code: string; message: string }> }) =>
      check.findings.filter((f) => f.code !== 'people')

    test('all of each, or none of it, arrives as it was', async () => {
      const source = await site()
      const page = await createPage(source, 'Home')
      const pages = await pagesOf(source, [page])
      expect(await save(source, { document: 'all', media: 'all', element: 'all' })).toBe('saved')
      const all = await exported(source)
      // Its Library taken away again, a group with the section has none of it.
      expect(await save(source, { document: 'none', media: 'all', element: 'none' })).toBe('saved')
      const some = await exported(source)
      const destination = await site()
      expect(said((await applyGroups(destination, pages, [all])).check)).toEqual([])
      expect(await startsOf(destination)).toEqual({ document: 'all', media: 'all', element: 'all' })
      await new UserGroupRepository(destination.h.server.db).delete(GROUP)
      expect(said((await applyGroups(destination, pages, [some])).check)).toEqual([])
      expect(await startsOf(destination)).toEqual({
        document: 'none',
        media: 'all',
        element: 'none',
      })
    })

    test('one place in each, where it is here', async () => {
      const source = await site()
      const page = await createPage(source, 'Home')
      const pages = await pagesOf(source, [page])
      const starts = {
        document: page,
        media: await made(source, KINDS.media),
        element: await made(source, KINDS.element),
      }
      expect(await save(source, starts)).toBe('saved')
      const file = await exported(source)
      const destination = await site()
      await made(destination, KINDS.media, starts.media)
      await made(destination, KINDS.element, starts.element)
      expect(said((await applyGroups(destination, pages, [file])).check)).toEqual([])
      expect(await startsOf(destination)).toEqual(starts)
    })

    test('a place that is not here, or is something else here, gives none and is named', async () => {
      const source = await site()
      const page = await createPage(source, 'Home')
      const pages = await pagesOf(source, [page])
      const starts = {
        document: await createPage(source, 'Left behind'),
        media: await made(source, KINDS.media),
        element: await made(source, KINDS.element),
      }
      expect(await save(source, starts)).toBe('saved')
      const file = await exported(source)
      const destination = await site()
      await made(destination, KINDS.document, starts.media)
      const { check } = await applyGroups(destination, pages, [file])
      expect(check.outstanding).toEqual([])
      expect(said(check).map((f) => f.code)).toEqual(TREES.map(() => 'missing-start'))
      for (const tree of TREES)
        expect(
          said(check)
            .map((f) => f.message)
            .join(),
        ).toContain(starts[tree])
      expect(await startsOf(destination)).toEqual({
        document: 'none',
        media: 'none',
        element: 'none',
      })
    })

    test('one folder of the blueprints, where it is here; a file that can’t say it says so (story 1038)', async () => {
      const source = await site()
      const page = await createPage(source, 'Home')
      const pages = await pagesOf(source, [page])
      const folder = await made(source, ObjectTypes.DocumentBlueprintContainer)
      const groups = new UserGroupRepository(source.h.server.db)
      expect(await save(source, { document: 'all', media: 'none', element: 'none' })).toBe('saved')
      const held = await groups.byKey(GROUP)
      if (!held) throw new Error('no group')
      const starting = (blueprint: { root: boolean; key: string | null }) =>
        groups.save({ ...held, startNodes: { ...held.startNodes, blueprint } })
      expect(await starting({ root: false, key: folder })).toBe('saved')
      const one = await exported(source)
      expect(await starting({ root: false, key: null })).toBe('saved')
      const none = await exported(source)
      const { blueprintStartNodeKey: _, ...older } = one

      const destination = await site()
      const arrives = async (file: BundleUserGroup) => {
        await new UserGroupRepository(destination.h.server.db).delete(GROUP)
        const { check } = await applyGroups(destination, pages, [file])
        expect(check.outstanding).toEqual([])
        const here = await new UserGroupRepository(destination.h.server.db).byKey(GROUP)
        return [here?.startNodes.blueprint, said(check).map((f) => f.code)] as const
      }
      const nothing = { root: false, key: null }
      expect(await arrives(one)).toEqual([nothing, ['missing-start']])
      await made(destination, ObjectTypes.DocumentBlueprintContainer, folder)
      expect(await arrives(one)).toEqual([{ root: false, key: folder }, []])
      expect(await arrives(none)).toEqual([nothing, []])
      expect(await arrives(older)).toEqual([nothing, ['start-untold']])
      expect(await arrives({ ...older, allBlueprints: true })).toEqual([
        { root: true, key: null },
        [],
      ])
    })

    test('a file of an earlier release says one place or nothing: nothing gives none, and is said', async () => {
      const source = await site()
      const page = await createPage(source, 'Home')
      const pages = await pagesOf(source, [page])
      const destination = await site()
      const { check } = await applyGroups(destination, pages, [
        group({ sections: ['site', 'media', 'library'], documentStartNodeKey: page }),
      ])
      expect(check.outstanding).toEqual([])
      expect(said(check).map((f) => f.code)).toEqual(['start-untold', 'start-untold'])
      expect(
        said(check)
          .map((f) => f.message)
          .join(),
      ).toContain('media')
      expect(
        said(check)
          .map((f) => f.message)
          .join(),
      ).toContain('Library')
      expect(await startsOf(destination)).toEqual({
        document: page,
        media: 'none',
        element: 'none',
      })
    })
  })

  test('a bundle written before applies as it did, and a group here is left as it is', async () => {
    const source = await site()
    const page = await createPage(source, 'Home')
    const pages = await pagesOf(source, [page])
    const destination = await site()
    const older = group({ hasAccessToAllLanguages: true })
    const result = await applyGroups(destination, pages, [older])
    expect(result.check.outstanding).toEqual([])
    const here = await new UserGroupRepository(destination.h.server.db).byKey(GROUP)
    expect(here).toMatchObject({ hasAccessToAllLanguages: true, languages: [], granular: [] })

    const again = await applyGroups(destination, pages, [
      group({ permissions: ['Umb.Document.Juggle'] }),
    ])
    expect(again.check.outstanding).toEqual([])
    expect(
      (await new UserGroupRepository(destination.h.server.db).byKey(GROUP))?.permissions,
    ).toEqual([READ])
  })
})

describe('the CMS lists a bundle writer reads', () => {
  test('are the CMS own, from @crombolo/crombolo/transfer', () => {
    expect(transfer.SECTION_ALIASES).toBe(core.SECTION_ALIASES)
    expect(transfer.RETIRED_SECTIONS).toBe(core.RETIRED_SECTIONS)
    expect(transfer.KNOWN_PERMISSIONS).toBe(core.KNOWN_PERMISSIONS)
    expect(transfer.PRUNED_PERMISSIONS).toBe(core.PRUNED_PERMISSIONS)
    expect(transfer.PAGE_LEVELS).toBe(core.PAGE_LEVELS)
    expect(transfer.MEDIA_LEVELS).toBe(core.MEDIA_LEVELS)
    expect(transfer.FORM_LEVELS).toBe(core.FORM_LEVELS)
    expect(transfer.levelVerbs).toBe(core.levelVerbs)
  })

  test("a group's rows become one entry per item", () => {
    expect(
      bundleGranular([
        { key: 'a', permission: READ, context: 'Document' },
        { key: 'a', permission: UPDATE, context: 'Document' },
        { key: 'b', permission: READ, context: 'Element' },
        { key: null, permission: READ, context: 'Document' },
      ]),
    ).toEqual([
      { key: 'a', permissions: [READ, UPDATE] },
      { key: 'b', context: 'Element', permissions: [READ] },
    ])
  })
})
