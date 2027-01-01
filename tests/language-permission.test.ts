/**
 * Story 887: someone limited to some languages is held to them when they name none, on pages and
 * Library items: nothing of another language goes live, comes down or changes by them.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { MAIN_MERGE_ONLY_WORDS, type Refusal, systemActor } from '@crombolo/content'
import { DocumentPermissions, ElementPermissions } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  LanguageRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { siteDocumentOperations, siteElementOperations } from '@crombolo/server'
import { codeActor } from './support/code-actor.ts'
import { contentSite, someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { inWorkspace } from './support/in-main.ts'
import { BULLETIN, bulletinLive, DE, EN, quote, valuesSaid } from './support/two-languages.ts'

setDefaultTimeout(120_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const S = "from '@crombolo/crombolo/schema'"
const FILES = {
  ...BULLETIN,
  'components/content-types/board.type.ts': `import { pageType, textstring } ${S}
import { bulletin } from './bulletin.type.ts'
export const board = pageType({ name: 'Board', allowAtRoot: true, get allowChildren() { return [bulletin] }, properties: { title: { type: textstring, name: 'Title' } } })
`,
}
const system = systemActor('test')
const german = (over: Parameters<typeof someone>[0] = {}) => someone({ languages: [DE], ...over })
const english = () => someone({ languages: [EN] })
/** Someone in German alone, whose groups leave what every language shares. */
const translator = () => {
  const person = german()
  return { ...person, groups: person.groups.map((g) => ({ ...g, sharedFields: false })) }
}
type Answer = { ok: true } | Refusal
const made = <T extends object>(result: ({ ok: true } & T) | Refusal) => {
  if (!result.ok) throw new Error(result.reason)
  return result
}
const NAME_ONE = 'Name a language.'
const refusedFor = (result: Answer, what: string) => {
  expect(result.ok, what).toBe(false)
  expect((result as Refusal).status, what).toBe(403)
  return (result as Refusal).reason
}
const _soon = () => new Date(Date.now() + 86_400_000)

/** A board with a bulletin beneath it, live in both languages with an English draft that is not. */
async function site() {
  const opened = await contentSite({}, FILES)
  cleanup.push(opened.close)
  const { db, config, schema } = opened.h.server
  const { key, input, operations: pages } = await bulletinLive(db, config)
  const typeKey = async (alias: string) =>
    (await new ContentTypeRepository(db).byAlias(alias))?.key as string
  const shared = async (alias: string, name: string) => {
    const page = {
      key: randomUUID(),
      contentTypeKey: await typeKey(alias),
      parentKey: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    }
    return made(await pages.createAndPublish(system, page, null)).key
  }
  const board = await shared('board', 'Board')
  made(await pages.move(system, key, board))
  const library = await siteElementOperations(db, config)
  const itemInput = async (words: { en: string; de: string }, over: object = {}) => ({
    key: randomUUID(),
    contentTypeKey: await typeKey('quote'),
    parentKey: null,
    values: [
      { alias: 'words', culture: EN, segment: null, value: words.en },
      { alias: 'words', culture: DE, segment: null, value: words.de },
      { alias: 'colour', culture: null, segment: null, value: 'red' },
    ],
    variants: [EN, DE].map((culture) => ({ culture, segment: null, name: `Motto ${culture}` })),
    ...over,
  })
  const motto = await itemInput({ en: 'Hello', de: 'Hallo' })
  made(await library.createAndPublish(system, motto, null))
  const drafted = await itemInput({ en: 'English draft', de: 'Hallo' }, { key: motto.key })
  made(await library.save(system, motto.key, drafted))

  const docs = new DocumentRepository(db, { nodeState: schema.nodeState })
  /** All a page or item holds, in a workspace or Main. */
  const state = async (
    of: string,
    kind: 'document' | 'element' = 'document',
    workspace?: number,
  ) => {
    const all = docs.ofKind(kind)
    const repo = workspace === undefined ? all : all.inWorkspace(workspace)
    const draft = await repo.byKey(of)
    const liveness = await repo.workspaceLiveness(of)
    const byCulture = (a: { culture: string | null }, b: { culture: string | null }) =>
      String(a.culture).localeCompare(String(b.culture))
    return {
      draft: valuesSaid(draft?.values),
      names: draft?.variants.map((v) => v.name).sort(),
      live: valuesSaid((await repo.byKeyPublished(of))?.values),
      liveness: liveness && { ...liveness, cultures: liveness.cultures.toSorted(byCulture) },
    }
  }
  const workspace = async (name: string) =>
    new WorkspaceRepository(db).open({ name, ownerKey: randomUUID() })
  /** Someone in a group like the administrators', in German alone, signed in to the back office. */
  const signedIn = async (without: readonly string[] = []) => {
    const groups = new UserGroupRepository(db)
    const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const top = { root: true, key: null }
    const saved = await groups.save({
      ...admins,
      key: randomUUID(),
      alias: 'german',
      name: 'German',
      startNodes: { document: top, media: top, element: top, blueprint: top },
      permissions: admins.permissions.filter((each) => !without.includes(each)),
      languages: [DE],
      hasAccessToAllLanguages: false,
    })
    expect(saved).toBe('saved')
    return signInAsGroup(opened.h, 'german')
  }
  return {
    ...opened,
    db,
    config,
    key,
    board,
    input,
    pages,
    library,
    motto,
    itemInput,
    state,
    shared,
    workspace,
    signedIn,
  }
}

describe(`a page, no language named (${dialectUnderTest})`, () => {
  test('is not published or taken down by someone without all of its languages', async () => {
    const { pages, key, board, state, shared } = await site()
    const actor = codeActor(german())
    const before = await state(key)
    const acts: Record<string, () => Promise<Answer>> = {
      publish: () => pages.publish(actor, key, { cultures: null }),
      'publish none': () => pages.publish(actor, key, { cultures: [] }),
      unpublish: () => pages.unpublish(actor, key, null),
      'unpublish none': () => pages.unpublish(actor, key, []),
      'several published': () => pages.publishMany(actor, [board, key], null, 'publish'),
      'several taken down': () => pages.publishMany(actor, [board, key], null, 'unpublish'),
      'with those beneath': () => pages.publishBranch(actor, board, null, true),
    }
    const failed: string[] = []
    for (const [what, act] of Object.entries(acts)) {
      const result = await act()
      if (result.ok || !result.reason.includes(NAME_ONE))
        failed.push(`${what}: ${result.ok ? 'done' : result.reason}`)
      if (!Bun.deepEquals(await state(key), before)) failed.push(`${what}: changed`)
    }
    expect(failed).toEqual([])

    // Their own language named, and a page the same in every language, are as before.
    made(await pages.publish(actor, key, { cultures: [DE] }))
    made(await pages.publishBranch(actor, board, [DE], true))
    made(await pages.unpublish(actor, key, [DE]))
    expect((await state(key)).live).toMatchObject({ [`title@${EN}`]: 'Hello' })
    const plain = await shared('contentPage', 'Plain')
    made(await pages.unpublish(actor, plain, null))
    made(await pages.publish(actor, plain, { cultures: null }))
    made(await pages.publishBranch(actor, plain, null, true))
  })

  test('is published by someone whose languages are all it has', async () => {
    const { pages, input, db } = await site()
    const languages = new LanguageRepository(db)
    const en = (await languages.all()).find((l) => l.isoCode === EN)
    await languages.save({ ...en, isMandatory: false, fallbackIsoCode: null } as never)
    const both = input({ en: '', de: 'Nur Deutsch' })
    const mine = <T extends { culture: string | null }>(each: T) => each.culture !== EN
    const own = {
      ...both,
      key: randomUUID(),
      values: both.values.filter(mine),
      variants: both.variants.filter(mine).map((v) => ({ ...v, name: 'Nur' })),
    }
    const actor = codeActor(german())
    const { key } = made(await pages.createAndPublish(actor, own, null))
    made(await pages.publish(actor, key, { cultures: null }))
    made(await pages.unpublish(actor, key, null))
  })

  test('the site’s first language taken down does not take the others with it', async () => {
    const { pages, key, state } = await site()
    const before = await state(key)
    refusedFor(await pages.unpublish(codeActor(english()), key, [EN]), 'unpublish')
    refusedFor(await pages.publishMany(codeActor(english()), [key], [EN], 'unpublish'), 'several')
    expect(await state(key)).toEqual(before)
    made(await pages.unpublish(system, key, [DE]))
    made(await pages.unpublish(codeActor(english()), key, [EN]))
  })

  test('is not taken down or brought back in a workspace', async () => {
    const { db, config, key, state, workspace, pages: main } = await site()
    const spring = await workspace('Spring')
    const { operations } = await siteDocumentOperations(db, config, { workspace: spring })
    const actor = codeActor(german())
    const before = await state(key, 'document', spring.id)
    expect(refusedFor(await operations.unpublish(actor, key, null), 'unpublish')).toContain(
      NAME_ONE,
    )
    expect(await state(key, 'document', spring.id)).toEqual(before)
    made(await operations.unpublish(system, key, null))
    const down = await state(key, 'document', spring.id)
    expect(refusedFor(await operations.bringBack(actor, key, null), 'bring back')).toContain(
      NAME_ONE,
    )
    expect(await state(key, 'document', spring.id)).toEqual(down)
    made(await operations.bringBack(actor, key, [DE]))
    const back = await state(key, 'document', spring.id)
    expect(back.liveness?.cultures.filter((c) => c.live).map((c) => c.culture)).toEqual([DE])
    made(await main.publish(system, key, { cultures: null }))
  })
})

describe(`a Library item, no language named (${dialectUnderTest})`, () => {
  test('is held to the same', async () => {
    const { db, config, library, motto, itemInput, state, workspace } = await site()
    const actor = codeActor(german())
    const { key } = motto
    const before = await state(key, 'element')
    const same = await itemInput({ en: 'English draft', de: 'Hallo' }, { key })
    const theirs = await itemInput({ en: 'x', de: 'Hallo' }, { key })
    const none: Record<string, () => Promise<Answer>> = {
      publish: () => library.publish(actor, key, null),
      'publish none': () => library.publish(actor, key, []),
      unpublish: () => library.unpublish(actor, key, null),
      'save and publish': () => library.saveAndPublish(actor, key, same, null),
    }
    const named: Record<string, () => Promise<Answer>> = {
      'publish theirs': () => library.publish(actor, key, [EN]),
      'unpublish theirs': () => library.unpublish(actor, key, [EN]),
      'save theirs': () => library.save(actor, key, theirs),
      'save theirs and publish mine': () => library.saveAndPublish(actor, key, theirs, [DE]),
      'save and publish theirs': () => library.saveAndPublish(actor, key, same, [EN]),
      'make theirs': async () => library.create(actor, await itemInput({ en: 'x', de: 'y' })),
      'make and publish theirs': async () =>
        library.createAndPublish(actor, await itemInput({ en: 'x', de: 'y' }), [DE]),
    }
    const failed: string[] = []
    for (const [what, act] of [...Object.entries(none), ...Object.entries(named)]) {
      const result = await act()
      // Main takes none of these, whoever asks (story 1119).
      if (result.ok || (what in none && result.reason !== MAIN_MERGE_ONLY_WORDS))
        failed.push(`${what}: ${result.ok ? 'done' : result.reason}`)
      if (!Bun.deepEquals(await state(key, 'element'), before)) failed.push(`${what}: changed`)
    }
    expect(failed).toEqual([])

    const spring = await workspace('Spring')
    const there = await siteElementOperations(db, config, { workspace: spring })
    const now = () => state(key, 'element', spring.id)
    const held = await now()
    const refused: Record<string, () => Promise<Answer>> = {
      'save theirs': () => there.save(actor, key, theirs),
      'make theirs': async () => there.create(actor, await itemInput({ en: 'x', de: 'y' })),
      'unpublish theirs': () => there.unpublish(actor, key, [EN]),
      'the first language': () => there.unpublish(codeActor(english()), key, [EN]),
    }
    for (const [what, act] of Object.entries(refused)) {
      expect(refusedFor(await act(), what)).not.toBe(MAIN_MERGE_ONLY_WORDS)
      expect(await now(), what).toEqual(held)
    }

    const mine = await itemInput({ en: 'English draft', de: 'Neu' }, { key })
    const alone = {
      ...mine,
      values: mine.values.filter((v) => v.culture !== EN),
      variants: mine.variants.filter((v) => v.culture !== EN),
    }
    made(await there.save(actor, key, alone))
    expect((await now()).draft).toEqual({ ...held.draft, [`words@${DE}`]: 'Neu' })
    made(await there.unpublish(actor, key, [DE]))
    made(await there.bringBack(actor, key, [DE]))
    expect(await state(key, 'element')).toEqual(before)
  })

  test('nor is it taken down or brought back in a workspace', async () => {
    const { db, config, motto, state, workspace } = await site()
    const spring = await workspace('Spring')
    const library = await siteElementOperations(db, config, { workspace: spring })
    const actor = codeActor(german())
    const { key } = motto
    const now = () => state(key, 'element', spring.id)
    const before = await now()
    expect(refusedFor(await library.unpublish(actor, key, null), 'unpublish')).toContain(NAME_ONE)
    expect(await now()).toEqual(before)
    made(await library.unpublish(system, key, null))
    const down = await now()
    expect(refusedFor(await library.bringBack(actor, key, null), 'bring back')).toContain(NAME_ONE)
    expect(await now()).toEqual(down)
    made(await library.bringBack(actor, key, [DE]))
  })
})

describe(`publishing a workspace (${dialectUnderTest})`, () => {
  test('holds a person to their languages in a Library item, and in a time for every language', async () => {
    const { db, config, key, library, motto, itemInput, state, signedIn } = await site()
    const person = await signedIn()
    const at = `${BACKOFFICE}/crombolo/api/workspaces`
    const open = async (name: string) => {
      const opened = await person.post(at, { name })
      expect(opened.status, await opened.clone().text()).toBe(201)
      const { key } = (await opened.json()) as { key: string }
      return (await new WorkspaceRepository(db).byKey(key)) as NonNullable<
        Awaited<ReturnType<WorkspaceRepository['byKey']>>
      >
    }
    const publish = (workspace: { key: string }) =>
      person.post(`${at}/${workspace.key}/publish`, {})
    made(await library.publish(system, motto.key, null))
    const before = [await state(key), await state(motto.key, 'element')]

    const spring = await open('Spring')
    const inSpring = await siteElementOperations(db, config, { workspace: spring })
    const changed = await itemInput({ en: 'Changed', de: 'Hallo' }, { key: motto.key })
    made(await inSpring.save(system, motto.key, changed))
    const summer = await open('Summer')
    const { operations } = await siteDocumentOperations(db, config, { workspace: summer })
    made(await operations.unpublish(system, key, [EN]))
    for (const workspace of [spring, summer]) {
      const answer = await publish(workspace)
      expect(await answer.text(), workspace.name).toContain('a language you do not work in')
      expect(answer.ok).toBe(false)
    }
    expect([await state(key), await state(motto.key, 'element')]).toEqual(before)

    const autumn = await open('Autumn')
    const mine = await itemInput({ en: 'English draft', de: 'Neu' }, { key: motto.key })
    const there = await siteElementOperations(db, config, { workspace: autumn })
    made(await there.save(codeActor(german()), motto.key, mine))
    const done = await publish(autumn)
    expect(done.status, await done.text()).toBe(200)
    expect((await state(motto.key, 'element')).live[`words@${DE}`]).toBe('Neu')
  })
})

describe(`publishing what others wrote (${dialectUnderTest}, story 1340)`, () => {
  test('is held to the person’s languages, as their own is', async () => {
    const { h, motto, state, signedIn } = await site()
    const person = await signedIn([
      DocumentPermissions.Create,
      DocumentPermissions.Update,
      ElementPermissions.Create,
      ElementPermissions.Update,
    ])
    const at = `${BACKOFFICE}/crombolo/api/workspaces`
    const before = await state(motto.key, 'element')
    for (const [culture, refusals] of [
      [EN, ['"Motto en-US" changes a language you do not work in.']],
      [DE, []],
    ] as const) {
      const opened = await h.post(at, { name: `In ${culture}` })
      const { key } = (await opened.json()) as { key: string }
      const { id } = await person.json<{ id: string }>(`${V1}/user/current`)
      expect((await h.post(`${at}/${key}/members`, { userKey: id })).status).toBe(200)
      const inside = inWorkspace(h, key)
      type Sent = { values: Array<{ alias: string; culture: string | null; value: unknown }> }
      const item = await inside.json<Sent>(`${V1}/element/${motto.key}`)
      for (const value of item.values)
        if (value.alias === 'words' && value.culture === culture) value.value = 'Changed'
      const saved = await inside.put(`${V1}/element/${motto.key}`, item)
      expect(saved.status, await saved.text()).toBe(200)
      const plan = await person.json<{ refusals: string[] }>(`${at}/${key}/publish`)
      expect(plan.refusals).toEqual([...refusals])
      const answer = await person.post(`${at}/${key}/publish`, {})
      expect(answer.status, await answer.text()).toBe(refusals.length > 0 ? 403 : 200)
      const live = (await state(motto.key, 'element')).live as Record<string, unknown>
      expect(live[`words@${EN}`]).toBe((before.live as Record<string, unknown>)[`words@${EN}`])
      expect(live[`words@${DE}`]).toBe(culture === DE ? 'Changed' : 'Hallo')
    }
  })
})

describe(`a save by someone limited to one language (${dialectUnderTest})`, () => {
  test('of a page as the back office sends it, its shared blocks holding another’s words', async () => {
    const { key, state, motto, signedIn } = await site()
    const person = await signedIn()
    type Sent = { values: Array<{ alias: string; culture: string | null; value: never }> }
    for (const [path, alias, kind, of] of [
      ['document', 'title', 'document', key],
      ['element', 'words', 'element', motto.key],
    ] as const) {
      const before = await state(of, kind)
      const page = await person.json<Sent>(`${V1}/${path}/${of}`)
      for (const value of page.values)
        if (value.alias === alias && value.culture === DE) value.value = 'Neu' as never
      const answer = await person.put(`${V1}/${path}/${of}`, page)
      expect(answer.status, await answer.text()).toBe(200)
      const now = await state(of, kind)
      expect(now.draft[`${alias}@${DE}`]).toBe('Neu')
      for (const culture of [EN])
        expect(now.draft[`${alias}@${culture}`]).toEqual(before.draft[`${alias}@${culture}`])
      expect(JSON.stringify(now.draft.all)).toBe(JSON.stringify(before.draft.all))
    }
    const opened = await person.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Down' })
    const down = inWorkspace(person, ((await opened.json()) as { key: string }).key)
    const none = await down.put(`${V1}/document/${key}/unpublish`, { cultures: null })
    expect([none.status, await none.text()]).toEqual([403, expect.stringContaining(NAME_ONE)])
    expect((await state(key)).live).toMatchObject({
      [`title@${EN}`]: 'Hello',
      [`title@${DE}`]: 'Neu',
    })

    const page = await person.json<Sent>(`${V1}/document/${key}`)
    const sent = JSON.stringify(page).replace('"One"', '"Theirs"').replaceAll('"One"', '"Theirs"')
    const before = await state(key)
    expect((await person.put(`${V1}/document/${key}`, JSON.parse(sent))).status).toBe(403)
    expect(await state(key)).toEqual(before)
  })

  test('changes nothing shared by calling it a language’s', async () => {
    const { db, config, pages, key, input, state, motto, itemInput, workspace } = await site()
    const spring = await workspace('Spring')
    const library = await siteElementOperations(db, config, { workspace: spring })
    const held = async () => [await state(key), await state(motto.key, 'element', spring.id)]
    const actor = codeActor(translator())
    const before = await held()
    const whole = { ...input({ en: 'English draft', de: 'Hallo' }), key }
    const labelled = (alias: string, value: unknown) => ({
      alias,
      culture: DE,
      segment: null,
      value,
    })
    const coloured = (label: string | null) => {
      const all = quote('all', { [EN]: 'One', [DE]: 'Eins' })
      all.contentData[0]?.values.push({
        alias: 'colour',
        culture: label as string,
        segment: null,
        value: 'x',
      })
      return all
    }
    const save = (values: unknown[]) =>
      pages.save(actor, key, { ...whole, values: values as never }, { overwrite: true })
    const others = whole.values.filter((v) => v.alias !== 'footer')
    const failed: string[] = []
    const tried: Record<string, () => Promise<Answer>> = {
      first: () => save([labelled('footer', 'x'), ...whole.values]),
      instead: () => save([...others, labelled('footer', 'x')]),
      'in a block': () =>
        save(whole.values.map((v) => (v.alias === 'all' ? { ...v, value: coloured(DE) } : v))),
      'published too': () =>
        pages.saveAndPublish(
          actor,
          key,
          { ...whole, values: [labelled('footer', 'x'), ...whole.values] as never },
          [DE],
          { overwrite: true },
        ),
    }
    const item = await itemInput({ en: 'English draft', de: 'Hallo' }, { key: motto.key })
    tried['of a Library item'] = () =>
      library.save(actor, motto.key, {
        ...item,
        values: [labelled('colour', 'x'), ...item.values] as never,
      })
    for (const [what, act] of Object.entries(tried)) {
      const result = await act()
      if (result.ok) failed.push(`${what}: done`)
      if (!Bun.deepEquals(await held(), before)) failed.push(`${what}: changed`)
    }
    // Someone who may write what is shared still may not write another language through none.
    const none = { alias: 'title', culture: null, segment: null, value: 'x' }
    const rest = whole.values.filter((v) => v.alias !== 'title')
    const through = await pages.save(
      codeActor(german()),
      key,
      { ...whole, values: [...rest, none] as never },
      { overwrite: true },
    )
    if (through.ok) failed.push('another language through none: done')
    expect(failed).toEqual([])
    expect(await held()).toEqual(before)
  })
})
