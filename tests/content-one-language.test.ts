/**
 * Story 862: `content update` and the block commands save and publish the language they name and
 * leave the others as they were, for someone limited to some languages too.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import { systemActor, userActor } from '@crombolo/content'
import { DocumentRepository, LanguageRepository } from '@crombolo/data'
import { siteDocumentOperations } from '@crombolo/server'
import {
  addBlock,
  moveBlock,
  removeBlock,
  updateBlock,
  updateContent,
} from '@crombolo/server/content-commands'
import { askedOf, contentSite, someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BULLETIN, bulletinInput, DE, EN, quote } from './support/two-languages.ts'

setDefaultTimeout(120_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** A page live in both languages, with a draft in each that is not. */
async function site() {
  const opened = await contentSite({}, BULLETIN)
  cleanup.push(opened.close)
  const { db, config } = opened.h.server
  await new LanguageRepository(db).save({
    isoCode: DE,
    cultureName: 'German',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const { operations } = await siteDocumentOperations(db, config)
  const input = await bulletinInput(db)
  const system = systemActor('test')
  const made = await operations.createAndPublish(system, input({ en: 'Hello', de: 'Hallo' }), null)
  if (!made.ok) throw new Error(made.reason)
  const { key } = made
  const drafted = await operations.save(
    system,
    key,
    { ...input({ en: 'English draft', de: 'Hallo' }), key },
    { overwrite: true },
  )
  if (!drafted.ok) throw new Error(drafted.reason)

  const said = (values: ReadonlyArray<{ alias: string; culture: string | null; value: unknown }>) =>
    Object.fromEntries(
      values.map((v) => [`${v.alias}${v.culture ? `@${v.culture}` : ''}`, v.value]),
    )
  const docs = new DocumentRepository(db, { nodeState: opened.h.server.schema.nodeState })
  const draft = async (workspace?: number) =>
    said(
      (await (workspace === undefined ? docs : docs.inWorkspace(workspace)).byKey(key))?.values ??
        [],
    )
  const live = async () => said((await docs.byKeyPublished(key))?.values ?? [])
  const as = (person: Principal | undefined, workspace?: string) =>
    askedOf(opened, person, workspace)
  return { ...opened, db, key, input, operations, draft, live, as, docs }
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
    const { as, draft, live, key } = await site()
    const before = await draft()
    const done = await updateContent(as(german()), {
      ref: key,
      culture: DE,
      sets: [['title', 'Guten Tag']],
    })
    expect(done).toMatchObject({ changed: true, published: false, cultures: [] })
    expect(await draft()).toEqual({ ...before, [`title@${DE}`]: 'Guten Tag' })
    expect((await live())[`title@${DE}`]).toBe('Hallo')
  })

  test('with --publish, that language alone goes live', async () => {
    const { as, draft, live, key } = await site()
    const done = await updateContent(as(undefined), {
      ref: key,
      culture: DE,
      sets: [['title', 'Guten Tag']],
      publish: true,
    })
    expect(done).toMatchObject({ published: true, cultures: [DE] })
    expect(await live()).toMatchObject({ [`title@${EN}`]: 'Hello', [`title@${DE}`]: 'Guten Tag' })
    expect((await draft())[`title@${EN}`]).toBe('English draft')
  })

  test('a language named in another case is the same one', async () => {
    const { as, live, key } = await site()
    const done = await updateContent(as(german()), {
      ref: key,
      culture: 'de-de',
      sets: [['title', 'Guten Tag']],
      publish: true,
    })
    expect(done.cultures).toEqual([DE])
    expect((await live())[`title@${DE}`]).toBe('Guten Tag')
  })

  test('with --publish and no language, every one goes live', async () => {
    const { as, live, key } = await site()
    const done = await updateContent(as(undefined), {
      ref: key,
      sets: [['footer', 'New']],
      publish: true,
    })
    expect([...done.cultures].sort()).toEqual([DE, EN])
    expect(await live()).toMatchObject({ [`title@${EN}`]: 'English draft', footer: 'New' })
  })

  test('the blocks of one language, each way of changing them', async () => {
    const { as, draft, live, key } = await site()
    const english = (await draft())[`own@${EN}`]
    const at = { page: key, property: 'own', culture: DE, publish: true }
    const person = as(german())
    const done = [
      await addBlock(person, {
        ...at,
        type: 'quote',
        alias: 'two',
        sets: [],
        settings: [],
        place: {},
      }),
      await moveBlock(person, { ...at, block: 'two', place: { first: true } }),
      await updateBlock(person, { ...at, block: 'two', sets: [['words', 'Zwei']], settings: [] }),
      await removeBlock(person, { ...at, block: 'one' }),
    ]
    for (const each of done) expect(each).toMatchObject({ published: true, cultures: [DE] })
    expect(JSON.stringify((await live())[`own@${DE}`])).toContain('Zwei')
    expect((await draft())[`own@${EN}`]).toEqual(english)
    expect((await live())[`title@${EN}`]).toBe('Hello')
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
    expect([title(EN), title(DE)]).toEqual(['English draft', 'Neu'])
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
      { sets: [], publish: true },
      { sets: [['footer', 'x']], publish: true },
    ] as const)
      expect(
        await refusal(updateContent(person, { ref: key, ...input } as never)),
        JSON.stringify(input),
      ).toBe(NOT_THEIRS)
    expect(await refusal(removeBlock(person, { page: key, property: 'own', block: 'one' }))).toBe(
      NOT_THEIRS,
    )
    expect(await draft()).toEqual(before)
    expect(await live()).toEqual(served)
  })

  test('what every language shares, where their groups leave it', async () => {
    const { as, draft, key } = await site()
    const shares = 'every language shares it.'
    const before = await draft()
    const set = (person: ReturnType<typeof german>) =>
      updateContent(as(person), { ref: key, sets: [['footer', 'Neu']] })
    expect(await refusal(set(translator()))).toContain(shares)
    const at = { page: key, property: 'all', block: 'one', culture: DE }
    expect(await refusal(removeBlock(as(translator()), at))).toContain(shares)
    expect(await draft()).toEqual(before)
    await set(german())
    expect((await draft()).footer).toBe('Neu')
  })

  test('another language’s words in a block every language shares', async () => {
    const { as, draft, operations, input, key } = await site()
    const before = await draft()
    expect(
      await refusal(
        updateBlock(as(german()), {
          page: key,
          property: 'all',
          block: 'one',
          culture: DE,
          sets: [['words', 'x']],
          settings: [],
        }),
      ),
    ).toBe(NOT_THEIRS)
    const actor = userActor(german())
    const now = { en: 'English draft', de: 'Hallo' }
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
    const { operations, input, key, draft } = await site()
    const whole = input({ en: 'English draft', de: 'Neu' })
    const mine = <T extends { culture: string | null }>(each: T) => each.culture !== EN
    const before = await draft()
    const saved = await operations.save(
      userActor(german()),
      key,
      { ...whole, key, values: whole.values.filter(mine), variants: whole.variants.filter(mine) },
      { overwrite: true },
    )
    expect(saved.ok).toBe(true)
    expect(await draft()).toEqual({ ...before, [`title@${DE}`]: 'Neu' })
  })
})
