/**
 * Story 892: `--workspace` on the commands that take it, on what was made in the workspace, on
 * Main's and on Main's changed there, in a site's folder and on a hosted site with `--profile`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BACKOFFICE } from './support/harness.ts'
import { pictureOf } from './support/workspace-content-tries.ts'
import { makeData, makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type ContentKind, ORIGINS, type Seen, WORKSPACES } from './support/workspace-operations.ts'
import { folder, WAYS, type Way } from './support/workspace-ways.ts'

const NAME_ONE = 'Name a workspace to make this change in'

for (const [where, start] of WAYS)
  describe(`--workspace ${where}`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    }, 60_000)
    afterAll(() => way.close())

    /** Two workspaces, and a command run in the first, reaching neither Main nor the other. */
    const two = async (kind: ContentKind) => {
      const { s } = way
      const [here, other] = [await s.opened(), await s.opened()]
      const look = async (workspace?: string) =>
        (await s.seen(kind, workspace)).sort((a, b) => a.key.localeCompare(b.key))
      const command = async (...args: string[]) => {
        const all = [...args, '--workspace', here, '-o', 'json']
        const done = await s.quiet(look, other, () => way.run(all))
        expect(done.code, `${all.join(' ')}: ${done.err}${done.out}`).toBe(0)
        return JSON.parse(done.out) as Record<string, unknown>
      }
      const one = async (key: string, workspace?: string): Promise<Seen | undefined> =>
        (await look(workspace)).find((i) => i.key === key)
      const waiting = async (key: string) =>
        (
          await s.read<{ items: Array<{ key: string; kind: string }> }>(
            `${WORKSPACES}/${here}/changes`,
          )
        ).items.flatMap((i) => (i.key === key ? [i.kind] : []))
      return { s, here, look, command, one, waiting }
    }

    for (const origin of ORIGINS) {
      for (const kind of ['document', 'media'] as const) {
        const word = kind === 'document' ? 'content' : 'media'
        test(`${word} move and delete, on ${origin}`, async () => {
          const t = await two(kind)
          const { s, here } = t
          for (const into of ORIGINS) {
            const key = await s.item(kind, origin, here)
            const below = await s.item(kind, 'made', here, key)
            const target = await s.item(kind, into, here)
            await t.command(word, 'move', key, '--to', target)
            if (origin === 'made') expect((await t.one(key, here))?.parent).toBe(target)
            else expect(await t.waiting(key)).toContain('move')
            expect((await t.one(below, here))?.parent).toBe(key)
          }
          const key = await s.item(kind, origin, here)
          const target = await s.item(kind, 'made', here)
          await t.command(word, 'move', key, '--to', target)
          const gone = await s.item(kind, origin, here)
          const [first, second] = [
            await s.item(kind, origin, here),
            await s.item(kind, 'made', here),
          ]
          await t.command(word, 'delete', gone)
          await t.command(word, 'delete', first, second)
          for (const each of [gone, first])
            if (origin === 'made') expect(await t.one(each, here)).toBeUndefined()
            else expect(await t.waiting(each)).toContain('trash')
          await s.publish(here)
          expect((await t.one(key))?.parent).toBe(target)
          for (const each of [gone, first, second]) expect(await t.one(each)).toBeUndefined()
        }, 60_000)
      }

      test(`content new, update, copy and sort, on ${origin}`, async () => {
        const t = await two('document')
        const { s, here } = t
        const key = await s.item('document', origin, here)
        const name = s.fresh('Under')
        const parent = (await t.one(key, here))?.name as string
        const made = await t.command(
          ...['content', 'new', `/${parent}/${name}`, '--type', 'contentPage', '--set'],
          'title=New',
        )
        expect(await t.one(made.key as string, here)).toMatchObject({ parent: key, title: 'New' })
        await t.command('content', 'update', key, '--set', 'title=Updated')
        expect((await t.one(key, here))?.title).toBe('Updated')
        const copied = await t.command('content', 'copy', key, '--to', key, '--descendants')
        const copy = copied.key as string
        expect(await t.one(copy, here)).toMatchObject({ parent: key, title: 'Updated' })
        const [first] = (await t.look(here)).filter((i) => i.parent === key && i.key !== copy)
        await t.command('content', 'sort', key, copy, first?.key as string)
        const { items } = await s.read<{ items: Array<{ id: string }> }>(
          `/tree/document/children?parentId=${key}&skip=0&take=10`,
          here,
        )
        expect(items.map((i) => i.id)).toEqual([copy, first?.key as string])
        const was = await t.look(here)
        await s.publish(here)
        expect(await t.look()).toEqual(was)
      }, 60_000)

      test(`content sort with what is moved there, on ${origin}`, async () => {
        const t = await two('document')
        const { s, here } = t
        const [into, moved] = [
          await s.item('document', 'untouched', here),
          await s.item('document', origin, here),
        ]
        const [first, second] = [
          await s.item('document', 'untouched', here, into),
          await s.item('document', 'untouched', here, into),
        ]
        await t.command('content', 'move', moved, '--to', into)
        const order = ['content', 'sort', into, second, moved, first]
        expect(await t.command(...order, '--dry-run')).toMatchObject({ changed: false })
        await t.command(...order)
        await s.publish(here)
        const { items } = await s.read<{ items: Array<{ id: string }> }>(
          `/tree/document/children?parentId=${into}&skip=0&take=10`,
        )
        expect(items.map((i) => i.id)).toEqual([second, moved, first])
      }, 60_000)

      test(`content copy of a Library item, on ${origin}`, async () => {
        const t = await two('element')
        const { s, here } = t
        const key = await s.item('element', origin, here)
        const holder = s.fresh('Menus')
        await s.ok('POST', '/element/folder', { name: holder, parent: null })
        const source = await t.one(key, here)
        const copied = await t.command(
          ...['content', 'copy', `library:/${source?.name}`, '--to', `library:/${holder}`],
        )
        const copy = copied.key as string
        expect((await t.one(copy, here))?.title).toBe(source?.title)
        await s.publish(here)
        expect((await t.one(copy))?.title).toBe(source?.title)
        expect((await t.one(copy))?.parent).not.toBeNull()
      }, 60_000)

      test(`content update, move and delete of a Library item, on ${origin}`, async () => {
        const t = await two('element')
        const { s, here } = t
        const nameOf = async (key: string) => `library:/${(await t.one(key, here))?.name}`
        const key = await s.item('element', origin, here)
        const holder = s.fresh('Menus')
        await s.ok('POST', '/element/folder', { name: holder, parent: null })
        await t.command('content', 'update', await nameOf(key), '--set', 'title=Updated')
        expect((await t.one(key, here))?.title).toBe('Updated')
        const at = await nameOf(key)
        await t.command('content', 'move', at, '--to', `library:/${holder}`)
        const gone = await s.item('element', origin, here)
        await t.command('content', 'delete', await nameOf(gone))
        await s.publish(here)
        expect(await t.one(gone)).toBeUndefined()
        expect((await t.one(key))?.title).toBe('Updated')
        expect((await t.one(key))?.parent).not.toBeNull()
      }, 60_000)

      test(`a second update keeps what the first changed, on ${origin}`, async () => {
        const library = await two('element')
        const { s, here } = library
        const promo = await s.item('element', origin, here)
        const at = async () => `library:/${(await library.one(promo, here))?.name}`
        await library.command('content', 'update', await at(), '--set', 'title=First')
        const name = s.fresh('Second')
        await library.command('content', 'update', await at(), '--name', name)
        expect(await library.one(promo, here)).toMatchObject({ name, title: 'First' })

        const media = await two('media')
        const { key: image } = await pictureOf(s, origin, media.here)
        await media.command('media', 'update', image, '--alt', 'A red door')
        await media.command('media', 'update', image, '--name', name)
        expect(await media.one(image, media.here)).toMatchObject({ name })
        const { values } = await s.read<{ values: Array<{ value: unknown }> }>(
          `/media/${image}`,
          media.here,
        )
        expect(values.map((v) => v.value)).toContain('A red door')
      }, 60_000)

      test(`content rollback, on ${origin}`, async () => {
        const t = await two('document')
        const { s, here } = t
        const key = await s.item('document', origin, here, null, 'Rolled')
        const title = (await t.one(key, here))?.title
        await s.change('document', key, 'Then', here)
        await t.command('content', 'rollback', key, 'previous')
        expect((await t.one(key, here))?.title).toBe(title)
      }, 60_000)

      test(`media folder new, update, access set and rollback, on ${origin}`, async () => {
        const t = await two('media')
        const { s, here } = t
        const key = await s.item('media', origin, here)
        const parent = (await t.one(key, here))?.name as string
        const name = s.fresh('Under')
        await t.command('media', 'folder', 'new', `/${parent}/${name}`)
        const under = (await t.look(here)).filter((i) => i.parent === key)
        expect(under.map((i) => i.name)).toEqual([name])
        const next = s.fresh('Named')
        await t.command('media', 'update', key, '--name', next)
        expect((await t.one(key, here))?.name).toBe(next)
        await t.command('media', 'rollback', key, 'previous')
        expect((await t.one(key, here))?.name).toBe(parent)
        const group = s.fresh('Staff')
        await s.ok('POST', '/member-group', { name: group })
        await t.command('media', 'access', 'set', key, '--group', group, '--read')
        const access = await s.read(`${BACKOFFICE}/crombolo/api/media-access/${key}`, here)
        expect(JSON.stringify(access)).toContain(group)
        const was = await t.look(here)
        await s.publish(here)
        expect(await t.look()).toEqual(was)
      }, 60_000)
    }

    // The last on its site: Main is as this leaves it.
    const last = () =>
      test('the Library’s folders are changed from a workspace, which every one shares', async () => {
        const { s } = way
        const folder = async (name: string) =>
          s.keyOf(await s.ok('POST', '/element/folder', { name, parent: null }))
        const [holding] = [await folder('Holding'), await folder('Empty'), await folder('Old')]
        const item = await s.make('element', 'Kept', holding)
        await s.make('element', `Uses ${item}`, null)
        const free = await s.make('element', 'Free', await folder('Loose'))
        const ok = async (...args: string[]) => {
          const done = await way.run([...args, '--workspace', 'Folders', '--new'])
          expect(done.code, `${args.join(' ')}: ${done.err}${done.out}`).toBe(0)
        }
        const refused = async (says: string, ...args: string[]) => {
          const done = await way.run(args)
          expect(done.code, done.out).not.toBe(0)
          expect(done.err + done.out).toContain(says)
        }
        await ok('content', 'update', 'library:/Old', '--name', 'Older')
        await ok('content', 'move', 'library:/Empty', '--to', 'library:/Older')
        await ok('content', 'delete', 'library:/Older/Empty')
        await refused(
          ...(['This folder has items in it', 'content', 'delete', 'library:/Holding'] as const),
          ...['--workspace', 'Folders'],
        )
        await refused(NAME_ONE, 'content', 'delete', 'library:/Holding/Kept')
        await refused(
          ...([NAME_ONE, 'content', 'copy', 'library:/Holding/Kept', '--to'] as const),
          'library:/Older',
        )
        expect(await s.status(`/element/${item}`)).toBe(200)
        // Story 1273: with no workspace, in one step, unless something outside it uses what is in it.
        const says = 'as "Kept" in it is used by "Uses '
        await refused(says, 'content', 'delete', 'library:/Holding')
        await refused(says, 'content', 'delete', 'library:/Holding', '--dry-run')
        await refused(
          ...([NAME_ONE, 'content', 'delete', 'library:/Loose', 'library:/Holding/Kept'] as const),
        )
        for (const [flags, trashed] of [
          [['--dry-run'], false],
          [[], true],
        ] as const) {
          const done = await way.run(['content', 'delete', 'library:/Loose', ...flags])
          expect(done.code, done.err + done.out).toBe(0)
          expect(await s.read(`/element/${free}`)).toMatchObject({ isTrashed: trashed })
        }
      }, 60_000)

    last()
  })

describe('--workspace on the commands that write the site’s files', () => {
  let way: Way
  beforeAll(async () => {
    way = await folder()
  }, 60_000)
  afterAll(() => way.close())

  test('makes a type, a form, a stylesheet and a component there, and takes a form away', async () => {
    const { s } = way
    const here = await s.opened()
    const at = ['--workspace', here]
    const files = [
      ['types', 'new', 'content-type', 'article', '--at-root'],
      ['forms', 'new', 'sales', '--type', 'contactUsAnswers'],
      ['forms', 'remove', 'contactUs'],
      ['assets', 'new', 'stylesheet', 'more.css'],
      ['components', 'new', 'shared/card'],
    ]
    for (const args of files) {
      const done = await way.run([...args, ...at])
      expect(done.code, `${args.join(' ')}: ${done.err}${done.out}`).toBe(0)
    }
    const there = (path: string) => existsSync(join(s.root, path))
    const made = [
      'components/content-types/article.type.ts',
      'components/forms/sales.tsx',
      'css/more.css',
      'components/shared/card.tsx',
    ]
    expect(made.filter(there)).toEqual([])
    expect(there('components/forms/contactUs.tsx')).toBe(true)
    await s.publish(here)
    expect(made.filter((path) => !there(path))).toEqual([])
    expect(there('components/forms/contactUs.tsx')).toBe(false)
  }, 60_000)
  test('takes away a form made there, leaving nothing of it', async () => {
    const { s } = way
    const here = await s.opened()
    for (const args of [
      ['forms', 'new', 'spare', '--type', 'contactUsAnswers'],
      ['forms', 'remove', 'spare'],
    ]) {
      const done = await way.run([...args, '--workspace', here])
      expect(done.code, `${args.join(' ')}: ${done.err}${done.out}`).toBe(0)
    }
    const { changes } = await s.read<{ changes: Array<{ path: string }> }>(
      `${WORKSPACES}/${here}/files`,
    )
    expect(changes).toEqual([])
  }, 60_000)
})

describe('a value for a field Main removed since', () => {
  for (const [where, start] of WAYS)
    test(`${where}, it is shown, and asked about at the publish`, async () => {
      // A site of its own: a publish from the command line leaves the served one behind.
      const way = await start()
      const { s } = way
      const type = await makeType(s, PAGE, undefined, {
        properties: [property('extra', 'Extra')],
      })
      const whole = await s.read<Record<string, unknown>>(`/document-type/${type}`)
      const here = await s.opened()
      const values = [{ alias: 'extra', culture: null, segment: null, value: 'Typed there' }]
      await s.ok(
        'POST',
        '/document',
        { ...s.body('document', s.fresh('Page')), documentType: { id: type }, values },
        here,
      )
      await s.ok('PUT', `/document-type/${type}`, { ...whole, properties: [] })
      await makeData(s, here)
      const diff = await way.run(['workspace', 'diff', here, '-o', 'json'])
      expect(diff.code, diff.err).toBe(0)
      expect(diff.out).toContain('Typed there')
      const publish = ['workspace', 'publish', here, '--yes']
      const asked = await way.run(publish)
      expect(asked.code).not.toBe(0)
      expect(asked.err + asked.out).toContain('extra was removed from its type in Main')
      const done = await way.run([...publish, '--accept-lossy', 'value-on-removed-property'])
      expect(done.code, done.err + done.out).toBe(0)
      await way.close()
    }, 60_000)
})
