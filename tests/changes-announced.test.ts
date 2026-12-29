/** Story 1025: a change finished in Main without a page is announced as a page's is, once. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'

setDefaultTimeout(60_000)
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.db.close()
})

interface Change {
  key: string
  by: string
  kind?: string
  page?: { key: string; name: string }
}

async function site() {
  const h = await signedInServer({})
  open.push(h)
  const { db } = h.server
  const announced = async () =>
    (
      await db.q
        .selectFrom('content_event')
        .select(['facts', 'actor'])
        .where('kind', '=', 'change-published')
        .orderBy('occurred_at')
        .execute()
    ).map((e) => ({
      ...(JSON.parse(String(e.facts)) as { webhook: { change: Change } }).webhook.change,
      who: (JSON.parse(String(e.actor)) as { name: string }).name,
    }))
  /** The edits recorded in Main: which are finished, oldest first. */
  const edits = async () =>
    (
      await db.q
        .selectFrom('content_transfer_run')
        .select(['change_key', 'closed_at'])
        .where('change_kind', '=', 'edit')
        .orderBy('started_at')
        .execute()
    ).map((row) => ({ key: String(row.change_key), finished: row.closed_at !== null }))
  const made = async (path: string, body: object) => {
    const answer = await h.post(`${V1}/${path}`, body)
    expect(answer.status, await answer.clone().text()).toBe(201)
    return answer.headers.get('umb-generated-resource') as string
  }
  const word = (name: string, translation: string) =>
    made('dictionary', { name, translations: [{ isoCode: 'en-US', translation }] })
  const file = (words: Record<string, string>) =>
    `<DictionaryItems>${Object.entries(words)
      .map(
        ([name, text], n) =>
          `<DictionaryItem Key="0000000${n}-0000-4000-8000-000000001025" Name="${name}"><Value LanguageId="1" LanguageCultureAlias="en-US"><![CDATA[${text}]]></Value></DictionaryItem>`,
      )
      .join('')}</DictionaryItems>`
  const bring = async (text: string, parent: string | null = null) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([text], 'words.udt'))
    await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
    return h.post(`${V1}/dictionary/import`, {
      temporaryFile: { id },
      parent: parent ? { id: parent } : null,
    })
  }
  const bin = (key: string) => h.put(`${V1}/element/folder/${key}/move-to-recycle-bin`, {})
  return { h, announced, edits, made, word, file, bring, bin }
}

describe(`a change finished in Main is announced (${dialectUnderTest}, story 1025)`, () => {
  test('a dictionary import, once however many words it brings', async () => {
    const s = await site()
    expect((await s.bring(s.file({ Hello: 'Hello', Bye: 'Bye', Thanks: 'Thanks' }))).status).toBe(
      201,
    )
    const [edit, ...none] = await s.edits()
    expect([edit?.finished, none]).toEqual([true, []])
    const [said, ...more] = await s.announced()
    expect(more).toEqual([])
    expect(said).toMatchObject({ key: edit?.key as string, by: 'person' })
    expect(said?.who).toBeTruthy()
    expect(said?.kind).toBeUndefined()
  })

  test('not one that changes no word, nor one refused', async () => {
    const s = await site()
    const words = s.file({ Hello: 'Hello' })
    await s.bring(words)
    expect((await s.announced()).length).toBe(1)
    expect((await s.bring(words)).status).toBe(201)
    expect((await s.bring('<nope/>')).status).toBe(400)
    expect((await s.bring(s.file({ Bye: 'Bye' }), crypto.randomUUID())).status).toBe(404)
    expect((await s.announced()).length).toBe(1)
    expect((await s.edits()).length).toBe(1)
  })

  test('words edited before an import are finished by it, and announced before it', async () => {
    const s = await site()
    await s.word('Nav', 'Menu')
    expect(await s.announced()).toEqual([])
    await s.bring(s.file({ Hello: 'Hello' }))
    const edits = await s.edits()
    expect(edits.map((e) => e.finished)).toEqual([true, true])
    expect((await s.announced()).map((c) => c.key)).toEqual(edits.map((e) => e.key))
    await s.word('Foot', 'Footer')
    expect((await s.announced()).length).toBe(2)
  })

  test('a Library folder moved to the bin, empty or not, as a delete with its name', async () => {
    const s = await site()
    const binned: Array<{ key: string; name: string }> = []
    for (const name of ['Empty', 'Holds a folder']) {
      const key = await s.made('element/folder', { name, parent: null })
      if (name !== 'Empty') await s.made('element/folder', { name: 'In it', parent: { id: key } })
      expect((await s.bin(key)).status).toBe(200)
      binned.push({ key, name })
    }
    const said = await s.announced()
    expect(said.map(({ kind, page }) => ({ kind, page }))).toEqual(
      binned.map((page) => ({ kind: 'delete', page })),
    )
    expect(said.map((c) => c.key)).toEqual((await s.edits()).map((e) => e.key))
  })
})
