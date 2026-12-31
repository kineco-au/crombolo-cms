/**
 * Story 862: `content update` and the block commands save and publish the language they name and
 * leave the others as they were, for someone limited to some languages too.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { siteDocumentOperations } from '@crombolo/server'
import {
  addBlock,
  moveBlock,
  newContent,
  removeBlock,
  updateBlock,
  updateContent,
} from '@crombolo/server/content-commands'
import { codeActor } from './support/code-actor.ts'
import { askedOf, contentSite, someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { publishedAsMade } from './support/in-main.ts'
import { BULLETIN, bulletinLive, DE, EN, quote, valuesSaid } from './support/two-languages.ts'

setDefaultTimeout(120_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** A page live in both languages. */
async function site() {
  const opened = await contentSite({}, BULLETIN)
  cleanup.push(opened.close)
  const { db, config } = opened.h.server
  const { key, input } = await bulletinLive(db, config, false)
  const docs = new DocumentRepository(db, { nodeState: opened.h.server.schema.nodeState })
  const draft = async (workspace?: number) =>
    valuesSaid(
      (await (workspace === undefined ? docs : docs.inWorkspace(workspace)).byKey(key))?.values ??
        [],
    )
  const live = async () => valuesSaid((await docs.byKeyPublished(key))?.values ?? [])
  const as = (person: Principal | undefined, workspace?: string) =>
    askedOf(opened, person, workspace)
  /** What `work` answers, done as `person` in a workspace that is then published. */
  const published = async <T>(
    person: Principal | undefined,
    work: (asked: ReturnType<typeof as>) => Promise<T>,
  ): Promise<T> => {
    const name = `Set up ${crypto.randomUUID()}`
    const done = await work(as(person, name))
    const row = await db.q
      .selectFrom('workspace')
      .select('key')
      .where('name', '=', name)
      .executeTakeFirstOrThrow()
    await publishedAsMade(opened.h, row.key)
    return done
  }
  /** Its operations in a new workspace, and the page's draft there. */
  const inOne = async () => {
    const workspace = await new WorkspaceRepository(db).open({
      name: 'Own',
      ownerKey: german().id,
    })
    const held = await siteDocumentOperations(db, config, { workspace })
    return { operations: held.operations, draft: () => draft(workspace.id) }
  }
  return { ...opened, db, key, input, draft, live, as, published, docs, inOne }
}

const german = (over: Parameters<typeof someone>[0] = {}) => someone({ languages: [DE], ...over })
/** Someone in German alone, whose groups leave what every language shares. */
const translator = () => {
  const person = german()
  return { ...person, groups: person.groups.map((g) => ({ ...g, sharedFields: false })) }
}
const refusal = async (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (error) => (error as Error).message,
  )
const NOT_THEIRS = 'Nothing was changed: You may not do that to this page.'

describe(`a page updated in one language (${dialectUnderTest})`, () => {
  test('by someone limited to that language, the others left as they were', async () => {
    const { published, draft, live, key } = await site()
    const before = await draft()
    const done = await published(german(), (asked) =>
      updateContent(asked, { ref: key, culture: DE, sets: [['title', 'Guten Tag']] }),
    )
    expect(done).toMatchObject({ changed: true, published: false, cultures: [] })
    const now = { ...before, [`title@${DE}`]: 'Guten Tag' }
    expect(await draft()).toEqual(now)
    expect(await live()).toEqual(now)
  })

  test('a language named in another case is the same one', async () => {
    const { published, live, key } = await site()
    await published(german(), (asked) =>
      updateContent(asked, { ref: key, culture: 'de-de', sets: [['title', 'Guten Tag']] }),
    )
    expect(await live()).toMatchObject({ [`title@${EN}`]: 'Hello', [`title@${DE}`]: 'Guten Tag' })
  })

  test('with no language, what every one shares goes live', async () => {
    const { published, live, key } = await site()
    await published(undefined, (asked) =>
      updateContent(asked, { ref: key, sets: [['footer', 'New']] }),
    )
    expect(await live()).toMatchObject({ [`title@${EN}`]: 'Hello', footer: 'New' })
  })

  test('the blocks of one language, each way of changing them', async () => {
    const { published, draft, live, key } = await site()
    const english = (await draft())[`own@${EN}`]
    const at = { page: key, property: 'own', culture: DE }
    await published(german(), async (person) => {
      await addBlock(person, {
        ...at,
        type: 'quote',
        alias: 'two',
        sets: [],
        settings: [],
        place: {},
      })
      await moveBlock(person, { ...at, block: 'two', place: { first: true } })
      await updateBlock(person, { ...at, block: 'two', sets: [['words', 'Zwei']], settings: [] })
      await removeBlock(person, { ...at, block: 'one' })
    })
    expect(JSON.stringify((await live())[`own@${DE}`])).toContain('Zwei')
    expect((await live())[`own@${EN}`]).toEqual(english)
    expect((await live())[`title@${EN}`]).toBe('Hello')
  })

  test('a Library element, the others left as they were', async () => {
    const { db, h, published } = await site()
    const ref = 'library:/Motto'
    await published(undefined, (asked) =>
      newContent(asked, { path: ref, type: 'quote', sets: [['words', 'One']] }),
    )
    const done = await published(undefined, (asked) =>
      updateContent(asked, { ref, culture: DE, name: 'Motto', sets: [['words', 'Eins']] }),
    )
    expect(done).toMatchObject({ library: true, changed: true })
    const items = new DocumentRepository(db, {
      kind: 'element',
      nodeState: h.server.schema.nodeState,
    })
    const item = await items.byKeyPublished(done.key)
    expect(valuesSaid(item?.values)).toMatchObject({
      [`words@${EN}`]: 'One',
      [`words@${DE}`]: 'Eins',
    })
  })

  test('in a workspace, which holds that language alone', async () => {
    const { as, live, key, db, docs } = await site()
    const person = as(german(), 'Spring')
    const done = await updateContent(person, { ref: key, culture: DE, sets: [['title', 'Neu']] })
    expect(done).toMatchObject({ workspace: 'Spring', published: false, cultures: [] })
    const own = await addBlock(person, {
      page: key,
      property: 'own',
      culture: DE,
      type: 'quote',
      sets: [],
      settings: [],
      place: {},
    })
    expect(own.workspace).toBe('Spring')
    const row = await db.q
      .selectFrom('workspace')
      .select('id')
      .where('name', '=', 'Spring')
      .executeTakeFirstOrThrow()
    const page = await docs.inWorkspace(Number(row.id)).byKey(key)
    const title = (culture: string) =>
      page?.values.find((v) => v.alias === 'title' && v.culture === culture)?.value
    expect([title(EN), title(DE)]).toEqual(['Hello', 'Neu'])
    expect((await live())[`title@${DE}`]).toBe('Hallo')
    expect(
      await refusal(updateContent(person, { ref: key, culture: EN, sets: [['title', 'x']] })),
    ).toBe(NOT_THEIRS)
  })
})

describe(`someone limited to one language is refused (${dialectUnderTest})`, () => {
  test('another language, by name or by leaving it out', async () => {
    const { as, draft, live, key } = await site()
    const [before, served] = [await draft(), await live()]
    const person = as(german())
    for (const input of [
      { sets: [['title', 'x']], culture: EN },
      { sets: [['title', 'x']] },
      { sets: [], name: 'x', culture: EN },
      { sets: [], publish: true, culture: EN },
    ] as const)
      expect(
        await refusal(updateContent(person, { ref: key, ...input } as never)),
        JSON.stringify(input),
      ).toBe(NOT_THEIRS)
    for (const input of [
      { sets: [], publish: true },
      { sets: [['footer', 'x']], publish: true },
    ])
      expect(await refusal(updateContent(person, { ref: key, ...input } as never))).toContain(
        'Name a language.',
      )
    expect(await refusal(removeBlock(person, { page: key, property: 'own', block: 'one' }))).toBe(
      NOT_THEIRS,
    )
    expect(await draft()).toEqual(before)
    expect(await live()).toEqual(served)
  })

  test('what every language shares, where their groups leave it', async () => {
    const { as, published, draft, key } = await site()
    const shares = 'every language shares it.'
    const before = await draft()
    const set = (asked: ReturnType<typeof as>) =>
      updateContent(asked, { ref: key, sets: [['footer', 'Neu']] })
    expect(await refusal(set(as(translator(), 'Theirs')))).toContain(shares)
    const at = { page: key, property: 'all', block: 'one', culture: DE }
    expect(await refusal(removeBlock(as(translator(), 'Theirs'), at))).toContain(shares)
    expect(await draft()).toEqual(before)
    await published(german(), set)
    expect((await draft()).footer).toBe('Neu')
  })

  test('another language’s words in a block every language shares', async () => {
    const { as, inOne, input, key } = await site()
    const { operations, draft } = await inOne()
    const before = await draft()
    expect(
      await refusal(
        updateBlock(as(german(), 'Theirs'), {
          page: key,
          property: 'all',
          block: 'one',
          culture: DE,
          sets: [['words', 'x']],
          settings: [],
        }),
      ),
    ).toBe(NOT_THEIRS)
    const actor = codeActor(german())
    const now = { en: 'Hello', de: 'Hallo' }
    const save = (all: unknown) =>
      operations.save(actor, key, { ...input(now, { all }), key }, { overwrite: true })
    expect((await save(quote('all', { [EN]: 'Changed', [DE]: 'Eins' }))).ok).toBe(false)
    const hidden = {
      ...quote('all', { [EN]: 'One', [DE]: 'Eins' }),
      expose: [{ contentKey: quote('all', {}).contentData[0]?.key, culture: DE, segment: null }],
    }
    expect((await save(hidden)).ok).toBe(false)
    expect(await draft()).toEqual(before)
    expect((await save(quote('all', { [EN]: 'One', [DE]: 'Uno' }))).ok).toBe(true)
  })

  test('leaving another language out of a save keeps it', async () => {
    const { inOne, input, key } = await site()
    const { operations, draft } = await inOne()
    const whole = input({ en: 'Hello', de: 'Neu' })
    const mine = <T extends { culture: string | null }>(each: T) => each.culture !== EN
    const before = await draft()
    const saved = await operations.save(
      codeActor(german()),
      key,
      { ...whole, key, values: whole.values.filter(mine), variants: whole.variants.filter(mine) },
      { overwrite: true },
    )
    expect(saved.ok).toBe(true)
    expect(await draft()).toEqual({ ...before, [`title@${DE}`]: 'Neu' })
  })
})
