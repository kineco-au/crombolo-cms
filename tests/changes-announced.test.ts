/** Story 1025: a change finished in Main without a page is announced as a page's is, once. */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ChangeRepository, DbDate, TransferRunRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { undone } from './support/undone.ts'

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
  const h = await signedInServer({ eachPublished: true })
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
  const changes = new ChangeRepository(db)
  const me = (await h.json<{ id: string }>(`${V1}/user/current`)).id
  let words = ''
  /** A word in the administrator's edit in Main, as one of an earlier release may still be open. */
  const word = (name: string, translation: string) => {
    const before = words
    words += `${JSON.stringify({ name, translation })}\n`
    return changes.recordEdit(me, {
      path: 'content/dictionary.jsonl',
      kind: 'file-changed',
      class: 'none',
      before,
      after: words,
    })
  }
  /** A page's draft in an edit. */
  const drafted = (runId: string, nodeKey: string) =>
    new TransferRunRepository(db).record({
      runId,
      nodeKey,
      kind: 'document',
      action: 'update',
      beforeEventId: null,
      beforePublishedEventId: null,
      eventId: null,
    })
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
  return { h, announced, edits, made, me, word, drafted, file, bring, bin }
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

  describe('an open edit closed without its author finishing it', () => {
    const OTHER = '0000000a-0000-4000-8000-000000001025'
    const file = (path: string, before: string | null, after: string | null) => ({
      path,
      kind: 'file-changed',
      class: 'none',
      before,
      after,
    })
    /** Eleven minutes pass. */
    const later = (s: Awaited<ReturnType<typeof site>>) =>
      s.h.server.db.q
        .updateTable('content_transfer_run')
        .set({ finished_at: DbDate.toDb(new Date(Date.now() - 11 * 60_000)) })
        .where('closed_at', 'is', null)
        .execute()
    const page = async (s: Awaited<ReturnType<typeof site>>, name: string) => {
      const alias = `p${crypto.randomUUID().slice(0, 8)}`
      const type = await s.made('document-type', {
        alias,
        name: alias,
        icon: 'icon-document',
        allowedAsRoot: true,
        properties: [],
        containers: [],
      })
      return s.made('document', {
        documentType: { id: type },
        parent: null,
        variants: [{ culture: null, segment: null, name }],
        values: [],
      })
    }

    test('of words, once its time is over: once, as its author’s', async () => {
      const s = await site()
      await s.word('Nav', 'Menu')
      await later(s)
      expect(await s.announced()).toEqual([])
      await s.word('Foot', 'Footer')
      const [first, second] = await s.edits()
      expect([first?.finished, second?.finished]).toEqual([true, false])
      const said = await s.announced()
      expect(said.map((c) => c.key)).toEqual([first?.key as string])
      expect(said[0]).toMatchObject({ by: 'person' })
      expect(said[0]?.who).toBe('Administrator')
      await s.word('Third', 'Third')
      expect((await s.announced()).length).toBe(1)
    })

    test('of a file somebody else then changes', async () => {
      const s = await site()
      await s.word('Nav', 'Menu')
      const changes = new ChangeRepository(s.h.server.db)
      await changes.recordEdit(OTHER, file('styles/site.css', 'a', 'b'))
      expect(await s.announced()).toEqual([])
      await changes.recordEdit(OTHER, file('content/dictionary.jsonl', '', '{}'))
      const edits = await s.edits()
      expect((await s.announced()).map((c) => c.key)).toEqual(
        edits.filter((e) => e.finished).map((e) => e.key),
      )
      expect((await s.announced()).length).toBe(1)
    })

    test('of a page and a file, once another change takes the page', async () => {
      const s = await site()
      const key = await page(s, 'Draft')
      await s.drafted(await s.word('Nav', 'Menu'), key)
      const { db } = s.h.server
      const changes = new ChangeRepository(db)
      const other = await changes.begin({ kind: 'merge', name: 'Theirs', madeBy: OTHER })
      await s.drafted(other, key)
      await db
        .transaction(async (tx) => {
          await new ChangeRepository(tx).closeEditsHolding(other)
          throw new Error('refused')
        })
        .catch(() => {})
      expect(await s.announced()).toEqual([])
      await changes.closeEditsHolding(other)
      const [edit] = await s.edits()
      expect(edit?.finished).toBe(true)
      expect((await s.announced()).map((c) => c.key)).toEqual([edit?.key as string])
    })

    test('not of drafts alone, nor of a file put back as it was', async () => {
      const s = await site()
      const { db } = s.h.server
      const changes = new ChangeRepository(db)
      const key = await page(s, 'Draft')
      const draftsAlone = async () => {
        const id = await changes.recordEdit(s.me, file('styles/none.css', 'a', 'a'))
        await db.q.deleteFrom('change_item').where('run_id', '=', id).execute()
        await s.drafted(id, key)
      }
      await draftsAlone()
      await later(s)
      await s.word('Nav', 'Menu')
      await later(s)
      await draftsAlone()
      const before = (await s.announced()).length
      expect(before).toBe(1)
      await later(s)
      await changes.recordEdit(OTHER, file('styles/site.css', 'a', 'b'))
      await changes.recordEdit(OTHER, file('styles/site.css', 'b', 'a'))
      await later(s)
      await changes.recordEdit(OTHER, file('styles/other.css', 'a', 'b'))
      await s.word('Foot', 'Footer')
      expect((await s.edits()).filter((e) => e.finished).length).toBe(4)
      expect((await s.announced()).length).toBe(before)
    })
  })

  test('undone, by a workspace that is published: it is still announced once', async () => {
    const s = await site()
    await s.bring(s.file({ Hello: 'Hello' }))
    const [edit] = await s.edits()
    await undone(s.h, edit?.key as string)
    const { items } = await s.h.json<{ items: unknown[] }>(`${V1}/dictionary?skip=0&take=10`)
    expect(items).toEqual([])
    expect((await s.announced()).map((c) => c.key)).toEqual([edit?.key as string])
  })
})
