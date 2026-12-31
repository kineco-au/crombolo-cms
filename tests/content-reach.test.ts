/**
 * Story 831: the content operations a site's folder and a hosted site share answer someone within
 * their start folders alone, ask for the section each works in, open a workspace only for a change
 * that passes its checks, and say what the recycle bin really deleted.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import { FolderRepository, NodeRepository, WorkspaceRepository } from '@crombolo/data'
import { CommandRefusal, siteMediaOperations } from '@crombolo/server'
import * as commands from '@crombolo/server/content-commands'
import { askedOf, contentSite, madeBy, someone } from './support/content-site.ts'

setDefaultTimeout(120_000)

let site: Awaited<ReturnType<typeof contentSite>>
beforeEach(async () => {
  site = await contentSite()
})
afterEach(() => site.close())

const as = (person?: Principal, workspace?: string) => askedOf(site, person, workspace)
const make = (path: string, type = 'contentPage', sets: Array<[string, string]> = []) =>
  madeBy(site, async (asked) => (await commands.newContent(asked, { path, type, sets })).key)
const at = (...keys: string[]) => ({ root: false, keys })

async function refused(work: Promise<unknown>): Promise<CommandRefusal> {
  const error = await work.then(
    () => undefined,
    (error: unknown) => error,
  )
  if (!(error instanceof CommandRefusal)) throw error ?? new Error('It was not refused.')
  return error
}

/** Home with News, where the person starts, and Secret, with a page in each. */
const pages = () =>
  madeBy(site, async (asked) => {
    const page = async (path: string) =>
      (await commands.newContent(asked, { path, type: 'contentPage', sets: [] })).key
    const home = await page('/Home')
    const news = await page('/Home/News')
    const story = await page('/Home/News/Story')
    const secret = await page('/Home/Secret')
    const plans = await page('/Home/Secret/Plans')
    return { home, news, story, secret, plans }
  })

describe('start folders', () => {
  test('what is outside them is not found, by path or key, and never named', async () => {
    const { news, plans, secret } = await pages()
    const them = someone({ start: { document: at(news) } })
    const update = (ref: string) =>
      commands.updateContent(as(them, 'Theirs'), { ref, sets: [['title', 'x']], dryRun: true })
    expect((await update('/Home/News/Story')).path).toBe('/Home/News/Story')

    const gone = await refused(update('/Home/Nowhere'))
    expect(gone.message).toBe('"/Home/Nowhere": nothing named "Nowhere" — there is "News"')
    expect((await refused(update('/Home/Secret'))).message).toBe(
      '"/Home/Secret": nothing named "Secret" — there is "News"',
    )
    for (const below of ['Plans', 'Nothing'])
      expect((await refused(update(`/Home/Secret/${below}`))).message).toBe(
        `"/Home/Secret/${below}": nothing named "Secret" — there is "News"`,
      )
    // Above their folder: on the way, and not theirs.
    expect((await refused(update('/Home'))).message).toBe('"/Home": nothing named "Home"')
    const nobody = crypto.randomUUID()
    for (const key of [plans, secret])
      expect((await refused(update(key))).message.replace(key, nobody)).toBe(
        (await refused(update(nobody))).message,
      )
  })

  test('holds for each operation that names a page', async () => {
    const { news, story } = await pages()
    const them = as(someone({ start: { document: at(news) } }), 'Theirs')
    const out = '/Home/Secret/Plans'
    const block = { page: out, property: 'blocks' }
    // Started one at a time: one refused before it is waited for is an error of nobody's.
    const asked: Array<[string, () => Promise<unknown>]> = [
      ['new', () => commands.newContent(them, { path: `${out}/x`, type: 'contentPage', sets: [] })],
      ['plan', () => commands.plannedUpdate(them, { ref: out, sets: [['title', 'x']] })],
      [
        'copy',
        () => commands.copyContent(them, { ref: out, to: story, descendants: false, dryRun: true }),
      ],
      [
        'copy to',
        () => commands.copyContent(them, { ref: story, to: out, descendants: false, dryRun: true }),
      ],
      ['move', () => commands.moveContent(them, { refs: [out], to: news, dryRun: true })],
      ['move to', () => commands.moveContent(them, { refs: [story], to: out, dryRun: true })],
      ['delete', () => commands.deleteContent(them, { refs: [out], dryRun: true })],
      ['sort', () => commands.sortContent(them, { parent: out, children: ['x'], dryRun: true })],
      [
        'publish',
        () =>
          commands.publishContent(them, {
            ref: out,
            publishing: true,
            descendants: false,
            cultures: [],
          }),
      ],
      ['bring back', () => commands.bringBack(them, { ref: out, cultures: [] })],
      [
        'block add',
        () =>
          commands.addBlock(them, {
            ...block,
            type: 'highlight',
            sets: [],
            settings: [],
            place: {},
          }),
      ],
      [
        'block move',
        () => commands.moveBlock(them, { ...block, block: 'a', place: { first: true } }),
      ],
      ['block remove', () => commands.removeBlock(them, { ...block, block: 'a' })],
      [
        'block update',
        () =>
          commands.updateBlock(them, { ...block, block: 'a', alias: 'b', sets: [], settings: [] }),
      ],
      ['blueprint', () => commands.newBlueprint(them, { name: 'x', from: out })],
    ]
    for (const [what, work] of asked) {
      const refusal = await refused(work())
      expect(refusal.kind, what).toBe('not_found')
      expect(refusal.message, what).toContain('nothing named "Secret"')
    }
    for (const work of [
      () => commands.sortContent(them, { parent: '/', children: ['Home'], dryRun: true }),
      () => commands.moveContent(them, { refs: [story], to: '/', dryRun: true }),
      () =>
        commands.newContent(them, { path: '/Top', type: 'contentPage', sets: [], dryRun: true }),
    ])
      expect((await refused(work())).message).toBe('You may not do that here.')
  })

  test('a value names only what they may open', async () => {
    const { news, plans } = await pages()
    const them = as(someone({ start: { document: at(news) } }), 'Theirs')
    const link = (to: string) =>
      commands.updateContent(them, { ref: news, sets: [['related', to]], dryRun: true })
    await link('/Home/News/Story')
    for (const to of ['/Home/Secret/Plans', plans, '/Home/Nowhere'])
      expect((await refused(link(to))).message).toContain(`"${to}" is not a page`)
  })

  test('limit media and the Library as they do pages', async () => {
    const { db } = site.h.server
    const folder = async (name: string) => {
      const made = await new FolderRepository(
        db,
        ObjectTypes.ElementContainer,
        ObjectTypes.Element,
      ).create({ name, parentKey: null })
      return made.key
    }
    const ours = await folder('Ours')
    await folder('Theirs')
    await make('library:/Theirs/Quote', 'highlight', [['heading', 'x']])
    await make('library:/Theirs/Main', 'menu', [['alias', 'main']])
    await make('library:/Ours/Foot', 'menu', [['alias', 'foot']])
    const home = await make('/Home')
    await madeBy(site, (asked) =>
      commands.addMenuItem(asked, { menu: 'foot', link: '/Home', place: {} }),
    )
    const them = as(
      someone({ start: { element: at(ours), document: at(crypto.randomUUID()) } }),
      'Theirs',
    )
    for (const ref of ['library:/Theirs/Quote', 'library:/Theirs'])
      expect(
        (await refused(commands.updateContent(them, { ref, sets: [], name: 'x', dryRun: true })))
          .message,
      ).toBe(`"${ref}": nothing named "Theirs" — there is "Ours"`)
    expect((await refused(commands.showMenu(them, { menu: 'main' }))).message).toBe(
      (await refused(commands.showMenu(them, { menu: 'nope' }))).message.replace('nope', 'main'),
    )
    // A page they may not open is linked, and not named.
    const [item] = (await commands.showMenu(them, { menu: 'foot' })).items
    expect(item).toMatchObject({
      label: '(no label)',
      link: { kind: 'page', key: home, to: '(one you may not open)' },
    })
    for (const path of ['library:/New', 'library:/Theirs/New'])
      expect((await refused(quote(them, path))).kind).toBe('refused')
  })
  const quote = (asked: ReturnType<typeof as>, path: string) =>
    commands.newContent(asked, { path, type: 'highlight', sets: [], dryRun: true })

  test('the recycle bin is for who starts at the top, each kind by its section', async () => {
    const { news, secret } = await pages()
    await madeBy(site, (asked) => commands.deleteContent(asked, { refs: [secret], dryRun: false }))
    const plan = (person: Principal, kinds: Array<'content' | 'media'>) =>
      commands.planEmptyBin(as(person), { kinds })
    const words = 'You may not delete pages for good.'
    expect(
      (await refused(plan(someone({ start: { document: at(news) } }), ['content']))).message,
    ).toBe(words)
    const mediaOnly = someone({ sections: ['media'] })
    const both = await refused(plan(mediaOnly, ['content', 'media']))
    expect([both.message, both.hint]).toEqual([words, '--media deletes media alone.'])
    expect((await plan(mediaOnly, ['media'])).items).toEqual([])
    expect(
      (
        await refused(
          commands.emptyBin(as(mediaOnly), { items: [{ key: secret, kind: 'content' }] }),
        )
      ).message,
    ).toBe(words)
    expect((await plan(someone(), ['content'])).items.map((i) => i.name)).toEqual(['Secret'])
    // One gone already is passed over.
    const items = [
      { key: crypto.randomUUID(), kind: 'content' as const },
      { key: secret, kind: 'content' as const },
    ]
    expect(await commands.emptyBin(as(someone()), { items })).toEqual({ deleted: [secret] })
    expect(await commands.emptyBin(as(someone()), { items })).toEqual({ deleted: [] })
  })
})

describe('the section each works in', () => {
  test('blocks, sorting and blueprints need Pages', async () => {
    await pages()
    const them = as(someone({ sections: ['site'] }), 'Theirs')
    const block = { page: '/Home', property: 'blocks' }
    for (const work of [
      () => commands.sortContent(them, { parent: '/Home', children: ['News'], dryRun: false }),
      () => commands.newBlueprint(them, { name: 'x', from: '/Home' }),
      () =>
        commands.addBlock(them, { ...block, type: 'highlight', sets: [], settings: [], place: {} }),
      () => commands.moveBlock(them, { ...block, block: 'a', place: { first: true } }),
      () => commands.removeBlock(them, { ...block, block: 'a' }),
      () =>
        commands.updateBlock(them, { ...block, block: 'a', alias: 'b', sets: [], settings: [] }),
    ])
      expect((await refused(work())).message).toBe(
        "Pages need the Pages section, which your groups don't give you.",
      )
  })
})

describe('a workspace that is still to be opened', () => {
  const open = async () =>
    (await new WorkspaceRepository(site.h.server.db).all())
      .filter((w) => w.state === 'open')
      .map((w) => w.name)
      .sort()

  test('is opened by a change that passes its checks, and by no other', async () => {
    await pages()
    const them = as(undefined, 'Spring')
    const reader = as(someone({ verbs: ['Umb.Document.Read'] }), 'Spring')
    const title: Array<[string, string]> = [['title', 'x']]
    for (const work of [
      () => commands.updateContent(them, { ref: '/Gone', sets: title }),
      () => commands.updateContent(them, { ref: '/Home', sets: [['nope', 'x']] }),
      () => commands.updateContent(reader, { ref: '/Home', sets: title }),
      () => commands.newContent(them, { path: '/Gone/x', type: 'contentPage', sets: [] }),
      () => commands.newContent(reader, { path: '/Home/x', type: 'contentPage', sets: [] }),
      () => commands.moveContent(them, { refs: ['/Home'], to: '/Home/News', dryRun: false }),
      () => commands.deleteContent(reader, { refs: ['/Home/News'], dryRun: false }),
      () =>
        commands.copyContent(reader, {
          ref: '/Home/News',
          to: '/',
          descendants: true,
          dryRun: false,
        }),
      () =>
        commands.publishContent(reader, {
          ref: '/Home',
          publishing: false,
          descendants: false,
          cultures: [],
        }),
      () => commands.moveMedia(them, { refs: ['/Gone'], to: '/', dryRun: false }),
      () => commands.updateContent(them, { ref: 'library:/Gone', sets: title }),
      () => commands.updateContent(as(undefined, 'x'.repeat(300)), { ref: '/Home', sets: title }),
    ]) {
      await refused(work())
      expect(await open()).toEqual([])
    }
    const dry = await commands.updateContent(them, { ref: '/Home', sets: title, dryRun: true })
    expect(dry.workspace).toBe('Spring')
    await commands.deleteContent(them, { refs: ['/Home/News'], dryRun: true })
    expect(await open()).toEqual([])

    const done = await commands.updateContent(them, { ref: '/Home', sets: title, name: 'House' })
    expect(done).toMatchObject({ workspace: 'Spring', path: '/House', changed: true })
    expect(await open()).toEqual(['Spring'])
    const node = await new NodeRepository(site.h.server.db).byKey(done.key)
    expect(node?.text).toBe('Home')
  })

  test('holds what each kind of change was', async () => {
    await pages()
    const inIt = (name: string) => as(undefined, name)
    await commands.moveContent(inIt('Moves'), { refs: ['/Home/News'], to: '/', dryRun: false })
    await commands.newContent(inIt('News'), { path: '/Home/x', type: 'contentPage', sets: [] })
    await commands.newContent(inIt('Library'), {
      path: 'library:/Quote',
      type: 'highlight',
      sets: [['heading', 'x']],
    })
    expect(await open()).toEqual(['Library', 'Moves', 'News'])
    const { db } = site.h.server
    expect(await new NodeRepository(db).childNames(-1, [ObjectTypes.Document])).toEqual(['Home'])
    const made = await db.q
      .selectFrom('node')
      .select(['text', 'workspace_id'])
      .where('text', 'in', ['x', 'Quote'])
      .orderBy('id')
      .execute()
    expect(made.map((row) => [row.text, row.workspace_id !== null])).toEqual([
      ['x', true],
      ['Quote', true],
    ])
  })
})

describe('what is said to be done, is', () => {
  test('a dry run of taking a Library element down takes nothing down', async () => {
    await make('library:/Hi', 'highlight')
    const down = (dryRun: boolean) =>
      commands.publishContent(as(undefined, 'Spring'), {
        ref: 'library:/Hi',
        publishing: false,
        descendants: false,
        cultures: [],
        dryRun,
      })
    const waiting = async () =>
      (await new WorkspaceRepository(site.h.server.db).all()).some((w) => w.name === 'Spring')
    await down(true)
    expect(await waiting()).toBe(false)
    await down(false)
    expect(await waiting()).toBe(true)
  })

  test('a media item the bin may not delete is not said to be deleted', async () => {
    const { db, config } = site.h.server
    const media = await siteMediaOperations(db, config)
    const keys = await madeBy(site, (asked, workspace) =>
      asked.withSite(async (open) => {
        const there = await open.media(await open.openWorkspace(workspace))
        const keys: string[] = []
        for (const name of ['One', 'Two']) {
          const made = await there.create(asked.actor(), {
            key: crypto.randomUUID(),
            contentTypeKey: 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d',
            parentKey: null,
            values: [],
            variants: [{ culture: null, segment: null, name }],
          } as never)
          if (!made.ok) throw new Error(made.reason)
          keys.push((made as unknown as { key: string }).key)
        }
        return keys
      }),
    )
    await madeBy(site, (asked) => commands.deleteMedia(asked, { refs: keys, dryRun: false }))
    const asked = as()
    const withRefusal: typeof asked = {
      ...asked,
      withSite: (work) =>
        asked.withSite((open) =>
          work({
            ...open,
            media: async () => ({
              ...media,
              // The first goes, and the second is refused.
              deleteFromBin: async (actor, chosen, options) => {
                const gone = await media.deleteFromBin(actor, chosen.slice(0, 1), options)
                const deleted = 'deleted' in gone ? gone.deleted : []
                const reason = 'Two was not deleted: It is in use.'
                return { ok: false, kind: 'conflict', status: 409, reason, deleted }
              },
            }),
          }),
        ),
    }
    const items = keys.map((key) => ({ key, kind: 'media' as const }))
    const refusal = await refused(commands.emptyBin(withRefusal, { items }))
    expect(refusal.message).toBe('Two was not deleted: It is in use.')
    expect(refusal.done).toEqual({ deleted: [keys[0]] })
  })
})
