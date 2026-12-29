/** Story 997: a type stays in the folder it was made in, however often it is saved in a workspace. */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { makeType, PAGE, type TypeKind } from './support/workspace-definition-tries.ts'
import { ACCEPT, type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const KINDS = [
  ['page', PAGE, 'components/content-types'],
  ['block', { ...PAGE, element: true }, 'components/content-types'],
  ['media', MEDIA, 'components/media-types'],
  ['data', undefined, 'components/data-types'],
] as const
type Kind = (typeof KINDS)[number]

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const s of sites.splice(0)) await s.close().catch(() => {})
})
const site = async () => {
  const s = await operationsSite()
  sites.push(s)
  return s
}
const pathOf = ([, of]: Kind) => of?.path ?? 'data-type'
const DATA = {
  editorAlias: 'Umbraco.TextBox',
  editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
  values: [],
}

const filesIn = (s: OperationsSite, [, , dir]: Kind) =>
  [...new Bun.Glob('Shop/*.type.ts').scanSync(join(s.h.server.config.siteDir, dir))].length

const folderOf = async (s: OperationsSite, kind: Kind) =>
  s.keyOf(await s.ok('POST', `/${pathOf(kind)}/folder`, { name: 'Shop', parent: null }))

const renamed = async (s: OperationsSite, kind: Kind, key: string, name: string, here: string) => {
  const at = `/${pathOf(kind)}/${key}`
  await s.ok('PUT', at, { ...(await s.read<object>(at, here)), name }, here)
}
const publish = (s: OperationsSite, here: string) =>
  s.ok('POST', `/crombolo/crombolo/api/workspaces/${here}/publish`, { accept: [...ACCEPT] })

/** Where Main's tree has it. */
const heldIn = async (s: OperationsSite, kind: Kind, folder: string) =>
  (
    await s.read<{ items: Array<{ id: string }> }>(
      `/tree/${pathOf(kind)}/children?parentId=${folder}&skip=0&take=100`,
    )
  ).items.map(({ id }) => id)

for (const kind of KINDS)
  describe(`a ${kind[0]} type in a folder, in a workspace (${dialectUnderTest}, story 997)`, () => {
    test('copied there, it stays there through two saves and its publish', async () => {
      const s = await site()
      const folder = await folderOf(s, kind)
      const key = kind[1]
        ? await makeType(s, kind[1], undefined, { alias: 'kept', name: 'Kept' })
        : s.keyOf(await s.ok('POST', '/data-type', { name: 'Kept', ...DATA }))
      const here = await s.opened('Here')
      const copy = s.keyOf(
        await s.ok('POST', `/${pathOf(kind)}/${key}/copy`, { target: { id: folder } }, here),
      )
      await renamed(s, kind, copy, 'Once', here)
      await renamed(s, kind, copy, 'Twice', here)
      await publish(s, here)
      expect(await heldIn(s, kind, folder)).toEqual([copy])
      expect(filesIn(s, kind)).toBe(1)
      await expectUndamaged(s.h)
    })

    test('made there, it stays there through a save and its publish', async () => {
      const s = await site()
      const folder = await folderOf(s, kind)
      const here = await s.opened('Here')
      const parent = { id: folder }
      const key = kind[1]
        ? await makeType(s, kind[1], here, { alias: 'kept', name: 'Kept', parent })
        : s.keyOf(await s.ok('POST', '/data-type', { name: 'Kept', ...DATA, parent }, here))
      await renamed(s, kind, key, 'Once', here)
      await publish(s, here)
      expect(await heldIn(s, kind, folder)).toEqual([key])
      expect(filesIn(s, kind)).toBe(1)
      await expectUndamaged(s.h)
    })
  })

describe(`a folder of the Library (${dialectUnderTest}, story 997)`, () => {
  test('says whether it is in the recycle bin, and so does one inside it', async () => {
    const s = await site()
    const made = async (name: string, parent: string | null) =>
      s.keyOf(
        await s.ok('POST', '/element/folder', { name, parent: parent ? { id: parent } : null }),
      )
    const box = await made('Box', null)
    const inside = await made('Inside', box)
    const says = async () =>
      Promise.all(
        [box, inside].map(
          async (key) => (await s.read<{ isTrashed: boolean }>(`/element/folder/${key}`)).isTrashed,
        ),
      )
    expect(await says()).toEqual([false, false])
    await s.ok('PUT', `/element/folder/${box}/move-to-recycle-bin`, {})
    expect(await says()).toEqual([true, true])
    await s.ok('PUT', `/recycle-bin/element/folder/${box}/restore`, { target: null })
    expect(await says()).toEqual([false, false])
  })
})
