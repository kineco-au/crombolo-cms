/**
 * Story 895: undoing a change takes no other work away. An import in the back office is a change of
 * its own, and a file somebody else changed since, or while the change was open, is in the way.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ChangeRepository, DictionaryRepository, fileHash } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const DICTIONARY = 'content/dictionary.jsonl'
const CSS = 'stylesheets/site.css'

interface Listed {
  id: string
  madeBy: string | null
  status: string
}
interface InTheWay {
  key: string
  name: string
  by: string | null
}

describe(`undoing keeps the work of others (${dialectUnderTest})`, () => {
  let ada: Harness
  let bob: Harness
  let root: string
  let changes: ChangeRepository

  beforeAll(async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'undo-others-'))
    writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, 'css/site.css': 'body { color: black; }\n' })
    ada = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        stylesheetsDir: join(root, 'css'),
        componentsCacheDir: join(root, '.cache', 'components'),
        mediaDir: join(root, 'media'),
        schemaWritable: true,
        workspaces: true,
      },
    })
    bob = await signInAsGroup(ada, 'admin', 'bob@example.com')
    changes = new ChangeRepository(ada.server.db)
  })
  afterAll(async () => {
    await bob?.db.close().catch(() => {})
    await ada?.db.close().catch(() => {})
    rmSync(root, { recursive: true, force: true })
  })

  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const done = async (answer: Response) => {
    expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    return answer
  }

  const ids = new Map<string, string>()
  /** Sets a word, making it where there is none. */
  const word = async (who: Harness, name: string, value: string, workspace?: string) => {
    const id = ids.get(name)
    const body = { name, translations: [{ isoCode: 'en-US', translation: value }] }
    if (id) return done(await send(who, 'PUT', `${V1}/dictionary/${id}`, body, workspace))
    const made = crypto.randomUUID()
    ids.set(name, made)
    return done(await send(who, 'POST', `${V1}/dictionary`, { id: made, ...body }, workspace))
  }
  const words = async () =>
    Object.fromEntries(
      (await new DictionaryRepository(ada.server.db).all()).map((i) => [
        i.name,
        i.translations[0]?.translation ?? '',
      ]),
    )
  const imports = async (who: Harness, items: Record<string, string>) => {
    const id = crypto.randomUUID()
    const xml = `<DictionaryItems>${Object.entries(items)
      .map(
        ([name, value]) =>
          `<DictionaryItem Key="${ids.get(name) ?? crypto.randomUUID()}" Name="${name}"><Value LanguageCultureAlias="en-US"><![CDATA[${value}]]></Value></DictionaryItem>`,
      )
      .join('')}</DictionaryItems>`
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([xml], 'words.udt'))
    await done(await who.call(`${V1}/temporary-file`, { method: 'POST', body: form }))
    return done(await who.post(`${V1}/dictionary/import`, { temporaryFile: { id } }))
  }

  const css = () => readFileSync(join(root, 'css', 'site.css'), 'utf8')
  const style = async (who: Harness, content: string) =>
    done(await send(who, 'PUT', `${V1}/stylesheet/${encodeURIComponent('/site.css')}`, { content }))

  /** The newest change that holds a file, and how many there are. */
  const holding = async (path: string) => {
    const { items } = await ada.json<{ items: Listed[] }>(`${CHANGES}?take=100`)
    const held: Listed[] = []
    for (const change of items)
      if ((await changes.itemsOf(change.id)).some((item) => item.path === path)) held.push(change)
    return held
  }
  const newest = async (path: string) => (await holding(path))[0] as Listed
  const undo = (id: string) => send(ada, 'POST', `${CHANGES}/${id}/revert`, {})
  /** Refused, naming the changes in the way, as what it would do says too. */
  const inTheWay = async (id: string): Promise<InTheWay[]> => {
    const refused = await undo(id)
    expect(refused.status, await refused.clone().text()).toBe(409)
    const { inTheWay: rows } = (await refused.json()) as { inTheWay: InTheWay[] }
    const asked = await ada.json<{ inTheWay: InTheWay[] }>(`${CHANGES}/${id}/revert`)
    expect(asked.inTheWay).toEqual(rows)
    return rows
  }
  /** Nobody's change is open from here on. */
  const rest = () =>
    ada.server.db.q
      .updateTable('content_transfer_run')
      .set({ closed_at: new Date().toISOString() })
      .where('closed_at', 'is', null)
      .where('change_kind', '=', 'edit')
      .execute()

  test('an import in the back office is a change of its own, and undone as one', async () => {
    await word(ada, 'Greeting', 'Hello')
    const first = await newest(DICTIONARY)
    await imports(bob, { Greeting: 'Hi', Thanks: 'Thanks' })
    const brought = await newest(DICTIONARY)
    expect(brought.id).not.toBe(first.id)
    expect(brought.madeBy).not.toBe(first.madeBy)
    const [item, ...none] = await changes.itemsOf(brought.id)
    expect(none).toEqual([])
    expect(item).toMatchObject({ path: DICTIONARY })

    // One that changes nothing is not recorded.
    await imports(bob, { Greeting: 'Hi' })
    expect((await holding(DICTIONARY)).length).toBe(2)

    expect(await inTheWay(first.id)).toMatchObject([{ key: DICTIONARY }])
    expect(await words()).toEqual({ Greeting: 'Hi', Thanks: 'Thanks' })
    await word(bob, 'Bye', 'Bye')
    const after = await newest(DICTIONARY)
    expect(after.id).not.toBe(brought.id)
    await done(await undo(after.id))
    await done(await undo(brought.id))
    expect(await words()).toEqual({ Greeting: 'Hello' })
    await done(await undo(first.id))
    expect(await words()).toEqual({})
    ids.clear()
  })

  test('two people changing the dictionary by turns keep a change each time', async () => {
    aboutMain('1119')
    await rest()
    await word(ada, 'One', 'first')
    const one = await newest(DICTIONARY)
    await word(bob, 'Two', 'theirs')
    const two = await newest(DICTIONARY)
    await word(ada, 'Three', 'again')
    const three = await newest(DICTIONARY)
    expect(new Set([one.id, two.id, three.id]).size).toBe(3)
    // One person going on by themselves stays in one change.
    await word(ada, 'Three', 'once more')
    expect((await newest(DICTIONARY)).id).toBe(three.id)

    const all = { One: 'first', Two: 'theirs', Three: 'once more' }
    expect(await inTheWay(two.id)).toMatchObject([{ key: DICTIONARY }])
    expect(await inTheWay(one.id)).not.toEqual([])
    expect(await words()).toEqual(all)
    await done(await undo(three.id))
    expect(await words()).toEqual({ One: 'first', Two: 'theirs' })
    await done(await undo(two.id))
    expect(await words()).toEqual({ One: 'first' })
    await done(await undo(one.id))
    ids.clear()
  })

  test('a stylesheet, the same', async () => {
    await rest()
    const [black, red, blue, green] = ['black', 'red', 'blue', 'green'].map(
      (color) => `body { color: ${color}; }\n`,
    ) as [string, string, string, string]
    await style(ada, red)
    const one = await newest(CSS)
    await style(bob, blue)
    const two = await newest(CSS)
    await style(ada, green)
    expect(await inTheWay(two.id)).toMatchObject([{ key: CSS }])
    expect(css()).toBe(green)
    for (const id of [(await newest(CSS)).id, two.id, one.id]) await done(await undo(id))
    expect(css()).toBe(black)
  })

  test('a workspace published while someone has a change open is kept apart from it', async () => {
    aboutMain('1119')
    await rest()
    await word(ada, 'Mine', 'first')
    const { key } = (await (
      await done(await send(bob, 'POST', WORKSPACES, { name: 'Sale' }))
    ).json()) as { key: string }
    await word(bob, 'Sale', 'Sale', key)
    await done(await send(bob, 'POST', `${WORKSPACES}/${key}/publish`, { accept: [] }))
    const published = await newest(DICTIONARY)
    await word(ada, 'Mine', 'second')
    expect(await inTheWay(published.id)).toMatchObject([{ key: DICTIONARY }])
    expect(await words()).toEqual({ Mine: 'second', Sale: 'Sale' })
    for (const { id } of (await holding(DICTIONARY)).slice(0, 3)) await done(await undo(id))
    expect(await words()).toEqual({})
    ids.clear()
  })

  test('changes an earlier release kept together are refused too, naming the other', async () => {
    await rest()
    const texts = ['.a {}\n', '.a {}\n.b {}\n', '.a {}\n.b {}\n.c {}\n'] as const
    const begin = (name: string) =>
      changes.begin({ kind: 'edit', name, madeBy: crypto.randomUUID() })
    const item = (before: string, after: string) => ({
      path: CSS,
      kind: 'file-changed' as const,
      class: 'none' as const,
      before,
      after,
    })
    const theirs = await begin('Theirs')
    await changes.item(theirs, item(css(), texts[0]))
    const mine = await begin('Mine')
    await changes.item(mine, item(texts[0], texts[1]))
    // Theirs went on, and took the latest text beside the first.
    await ada.server.db.q
      .insertInto('file_blob')
      .values({ hash: fileHash(texts[2]), text: texts[2], size: texts[2].length })
      .execute()
    await ada.server.db.q
      .updateTable('change_item')
      .set({ after_hash: fileHash(texts[2]) })
      .where('run_id', '=', theirs)
      .execute()
    writeFileSync(join(root, 'css', 'site.css'), texts[2])
    expect(await inTheWay(mine)).toEqual([{ key: CSS, name: expect.any(String), by: 'Theirs' }])
    expect(css()).toBe(texts[2])
  })

  test('a file changed since by nothing recorded is in the way, and says so', async () => {
    aboutMain('1119')
    await rest()
    await word(ada, 'Greeting', 'Hello')
    const { id } = await newest(DICTIONARY)
    await new DictionaryRepository(ada.server.db).create({
      key: crypto.randomUUID(),
      name: 'Unseen',
      parentKey: null,
      translations: [{ isoCode: 'en-US', translation: 'Unseen' }],
    })
    expect(await inTheWay(id)).toMatchObject([{ key: DICTIONARY, by: null }])
    expect(await words()).toEqual({ Greeting: 'Hello', Unseen: 'Unseen' })
  })

  test('a language and a data type, undone when nobody has changed them since', async () => {
    await rest()
    const language = { name: 'Danish', isDefault: false, isMandatory: false, fallbackIsoCode: null }
    await done(await ada.post(`${V1}/language`, { ...language, isoCode: 'da-DK' }))
    const made = await newest('schema/languages.ts')
    expect(await undo(made.id).then((answer) => answer.status)).toBe(200)
    await rest()
    await done(
      await ada.post(`${V1}/data-type`, {
        id: crypto.randomUUID(),
        name: 'Short words',
        editorAlias: 'Umbraco.TextBox',
        editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
        parent: null,
        values: [],
      }),
    )
    const { items } = await ada.json<{ items: Listed[] }>(`${CHANGES}?take=1`)
    const typed = items[0] as Listed
    const [file] = await changes.itemsOf(typed.id)
    expect(file?.path).toMatch(/data-types/)
    const undone = await undo(typed.id)
    expect(undone.status, await undone.clone().text()).toBe(200)
  })

  test('two people saving at the same moment are each kept with their own', async () => {
    await rest()
    const before = (await holding(DICTIONARY)).length
    ids.clear()
    await Promise.all(
      Array.from({ length: 8 }, (_, n) => word(n % 2 ? ada : bob, `At once ${n}`, String(n))),
    )
    const made = (await holding(DICTIONARY)).slice(0, -before)
    const all = Object.keys(await words()).filter((name) => name.startsWith('At once'))
    expect(all).toHaveLength(8)
    // Each word is new in one change alone.
    const news: string[] = []
    for (const { id } of made)
      for (const { before: was, after } of await changes.itemsOf(id))
        for (const name of all)
          if (after?.includes(`"${name}"`) && !was?.includes(`"${name}"`)) news.push(name)
    expect(news.sort()).toEqual(all.sort())
  })
})
