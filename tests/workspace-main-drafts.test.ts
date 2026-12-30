/**
 * Story 926: a page or Library item with a draft in Main and what a workspace does: when the draft
 * is saved, and what copying, moving, deleting, a type's change, an update, a conflict, an undo and
 * a discard make of it. The draft is never published unasked, and never lost unsaid.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ChangeRepository, DocumentRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const DRAFT = 'publishes-shared-draft'
const ELEMENT = { ...PAGE, element: true }
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

type Kind = 'document' | 'element'
type Fields = { name?: string; title?: string; intro?: string }
type Asked = { id: string; accept?: string; says: string; pages?: number; loses?: string }

let s: OperationsSite
/** A page type and a block type with a title and an intro. */
const types = {} as Record<Kind, string>
beforeAll(async () => {
  s = await operationsSite()
  const fields = () => [property('title', 'Title'), property('intro', 'Intro')]
  types.document = await makeType(s, PAGE, undefined, { properties: fields() })
  types.element = await makeType(s, ELEMENT, undefined, { properties: fields() })
})
afterAll(() => s.close())

const written = ({ name, ...values }: Fields) => ({
  values: Object.entries(values).map(([alias, value]) => ({
    alias,
    culture: null,
    segment: null,
    value,
  })),
  variants: [{ culture: null, segment: null, name }],
})
const make = async (
  kind: Kind,
  fields: Fields,
  workspace?: string,
  type = types[kind],
  parent: string | null = null,
) =>
  s.keyOf(
    await s.ok(
      'POST',
      `/${kind}`,
      {
        documentType: { id: type },
        parent: parent ? { id: parent } : null,
        ...written(fields),
      },
      workspace,
    ),
  )
/** What an editor reads of it: Main's draft, or the workspace's copy. */
const read = async (kind: Kind, key: string, workspace?: string): Promise<Fields> => {
  const one = await s.read<{
    values: Array<{ alias: string; value: string }>
    variants: Array<{ name: string }>
  }>(`/${kind}/${key}`, workspace)
  return {
    name: one.variants[0]?.name as string,
    ...Object.fromEntries(one.values.map((v) => [v.alias, v.value])),
  }
}
const save = async (kind: Kind, key: string, fields: Fields, workspace?: string) => {
  const now = await read(kind, key, workspace)
  await s.ok('PUT', `/${kind}/${key}`, written({ ...now, ...fields }), workspace)
}
const goLive = (kind: Kind, key: string) =>
  s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
const takeDown = (kind: Kind, key: string, workspace?: string) =>
  s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, workspace)
/** What visitors are given of it, or nothing. */
const served = async (kind: Kind, key: string): Promise<Fields | null> => {
  const repo = new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
  const one = (await repo.loadPublished()).find((p) => p.key === key)
  return one
    ? { name: one.name, ...Object.fromEntries(one.values.map((v) => [v.alias, v.value as string])) }
    : null
}
const live = async (kind: Kind, fields: Fields, type?: string, parent: string | null = null) => {
  const key = await make(kind, fields, undefined, type, parent)
  await goLive(kind, key)
  return key
}
const plan = async (workspace: string) =>
  s.read<{
    findings: Array<{ id: string }>
    conflicts: Array<{ key: string; field: string }>
    toAccept: Asked[]
  }>(`${WORKSPACES}/${workspace}/publish`)
/** The drafts of Main's a publish asks about, by page. */
const asks = async (workspace: string) =>
  (await plan(workspace)).findings.flatMap(({ id }) =>
    id.startsWith(`${DRAFT}:`) ? [id.slice(DRAFT.length + 1)] : [],
  )
const publishAt = (workspace: string) => ['POST', `${WORKSPACES}/${workspace}/publish`] as const
/** Refused until the draft is accepted, Main untouched, and then published. */
const publishAsked = async (workspace: string, kind: Kind, key: string) => {
  const before = [await read(kind, key), await served(kind, key)]
  expect(await asks(workspace)).toEqual([key])
  await s.refused('were not published', ...publishAt(workspace), { accept: ['page-deleted'] })
  expect([await read(kind, key), await served(kind, key)]).toEqual(before)
  await s.publishing(workspace, [DRAFT])
}
/** The latest change in Main's history. */
const lastChange = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string

/** No two pages side by side have one name, so each test has its own. */
let BEGAN: Required<Fields>
let named: { drafted: string; there: string }
beforeEach(() => {
  const n = s.fresh('')
  BEGAN = { name: `Began${n}`, title: 'Began', intro: 'Began' }
  named = { drafted: `Drafted${n}`, there: `There${n}` }
})
/** When Main's draft is saved, about what is done in the workspace. */
const WHEN = ['before it opened', 'before it was changed there', 'after it was changed there']

for (const kind of ['document', 'element'] as const) {
  const what = kind === 'document' ? 'a page' : 'a Library item'
  describe(`${what} with a draft in Main (${dialectUnderTest}, story 926)`, () => {
    /** One of Main's, a draft of it saved at a time, and `act` done to it in a workspace. */
    const tried = async (
      when: string,
      key: string,
      draft: Fields,
      act: (workspace: string) => Promise<unknown>,
    ) => {
      if (when === WHEN[0]) await save(kind, key, draft)
      const here = await s.opened()
      if (when === WHEN[1]) await save(kind, key, draft)
      await act(here)
      if (when === WHEN[2]) await save(kind, key, draft)
      return here
    }

    for (const when of WHEN) {
      test(`saved ${when}: asked about, and live with the change only once accepted`, async () => {
        aboutMain('1123')
        const key = await live(kind, BEGAN)
        const draft = { name: named.drafted, intro: 'Drafted' }
        const here = await tried(when, key, draft, (at) => save(kind, key, { title: 'There' }, at))
        expect(await served(kind, key)).toEqual(BEGAN)
        await publishAsked(here, kind, key)
        const now = { name: named.drafted, title: 'There', intro: 'Drafted' }
        expect(await read(kind, key)).toEqual(now)
        expect(await served(kind, key)).toEqual(now)
      })

      test(`saved ${when}, never published or taken down: kept as a draft with the change, unasked`, async () => {
        aboutMain('1123')
        for (const once of [false, true]) {
          const began = { ...BEGAN, name: `${BEGAN.name} ${once}` }
          const key = await make(kind, began)
          if (once) await goLive(kind, key)
          if (once) await takeDown(kind, key)
          const draft = { name: `${named.drafted} ${once}` }
          const here = await tried(when, key, draft, (at) =>
            save(kind, key, { title: 'There' }, at),
          )
          expect(await asks(here)).toEqual([])
          await s.publishing(here)
          expect(await read(kind, key)).toEqual({ ...BEGAN, ...draft, title: 'There' })
          expect(await served(kind, key)).toBeNull()
        }
      })

      test(`saved ${when}, taken down there: comes down, the draft kept`, async () => {
        const key = await live(kind, BEGAN)
        const here = await tried(when, key, { title: 'Drafted' }, (at) => takeDown(kind, key, at))
        expect(await asks(here)).toEqual([])
        await s.publishing(here)
        expect(await read(kind, key)).toEqual({ ...BEGAN, title: 'Drafted' })
        expect(await served(kind, key)).toBeNull()
      })

      test(`saved ${when}, taken down in Main and brought back there: asked about, then live`, async () => {
        const key = await live(kind, BEGAN)
        await takeDown(kind, key)
        const draft = { title: 'Drafted' }
        const here = await tried(when, key, draft, (at) =>
          kind === 'document'
            ? s.ok('POST', `${BACKOFFICE}/crombolo/api/publishing/bring-back`, { page: key }, at)
            : Promise.resolve(),
        )
        if (kind === 'element') return
        // What was brought back is what the workspace showed; a draft saved since is asked about.
        const asked = await asks(here)
        if (when === WHEN[2]) expect(asked).toEqual([key])
        await s.publishing(here, asked.length > 0 ? [DRAFT] : [])
        expect(await served(kind, key)).toEqual({ ...BEGAN, title: 'Drafted' })
      })

      test(`saved ${when}, saved there with nothing changed: left as Main has it`, async () => {
        aboutMain('1123')
        const key = await live(kind, BEGAN)
        const here = await tried(when, key, { title: 'Drafted' }, (at) => save(kind, key, {}, at))
        expect(await asks(here)).toEqual([])
        await s.publishing(here)
        expect(await read(kind, key)).toEqual({ ...BEGAN, title: 'Drafted' })
        expect(await served(kind, key)).toEqual(BEGAN)
      })
    }

    test('saved after the publish was looked at: refused, and asked about', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const here = await s.opened()
      await save(kind, key, { title: 'There' }, here)
      expect(await asks(here)).toEqual([])
      await save(kind, key, { intro: 'Drafted' })
      await publishAsked(here, kind, key)
      expect(await served(kind, key)).toEqual({ ...BEGAN, title: 'There', intro: 'Drafted' })
    })

    test('accepted as it was looked at, then edited: refused until it is accepted as it is', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      await save(kind, key, { intro: 'Drafted' })
      const here = await s.opened()
      await save(kind, key, { title: 'There' }, here)
      const agreed = async () => (await plan(here)).toAccept.map((a) => a.accept ?? a.id)
      const first = await agreed()
      await save(kind, key, { intro: 'Half writ' })
      await s.refused('were not published', ...publishAt(here), { accept: first })
      expect(await served(kind, key)).toEqual(BEGAN)
      await s.ok(...publishAt(here), { accept: await agreed() })
      expect(await served(kind, key)).toEqual({ ...BEGAN, title: 'There', intro: 'Half writ' })
    })

    test('the same words in both: asked about, and live', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const here = await s.opened()
      await save(kind, key, { title: 'The same' }, here)
      await save(kind, key, { title: 'The same' })
      await publishAsked(here, kind, key)
      expect(await served(kind, key)).toEqual({ ...BEGAN, title: 'The same' })
    })

    for (const keep of ['mine', 'theirs'] as const)
      test(`a conflict with the draft, answered ${keep}: what was answered goes live, the rest asked about`, async () => {
        aboutMain('1123')
        const key = await live(kind, BEGAN)
        const here = await s.opened()
        await save(kind, key, { title: 'There', name: named.there }, here)
        await save(kind, key, { title: 'Drafted', intro: 'Drafted' })
        const { conflicts } = await plan(here)
        expect(conflicts.map((c) => c.field)).toEqual(['title||'])
        await s.refused('changed in both', ...publishAt(here), { accept: [DRAFT] })
        await s.ok('POST', `${WORKSPACES}/${here}/conflicts`, {
          page: key,
          answers: { 'title||': keep },
        })
        expect(await served(kind, key)).toEqual(BEGAN)
        await publishAsked(here, kind, key)
        const title = keep === 'mine' ? 'There' : 'Drafted'
        const now = { name: named.there, title, intro: 'Drafted' }
        expect(await read(kind, key)).toEqual(now)
        expect(await served(kind, key)).toEqual(now)
      })

    test('a conflict answered with the draft, nothing else changed: the draft is not published unasked', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const here = await s.opened()
      await save(kind, key, { title: 'There' }, here)
      await save(kind, key, { title: 'Drafted' })
      await s.ok('POST', `${WORKSPACES}/${here}/conflicts`, {
        page: key,
        answers: { 'title||': 'theirs' },
      })
      const asked = await asks(here)
      await s.publishing(here)
      expect(asked).toEqual([])
      expect(await read(kind, key)).toEqual({ ...BEGAN, title: 'Drafted' })
      expect(await served(kind, key)).toEqual(BEGAN)
    })

    test('Update from Main brings the draft in, and the publish still asks about it', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const here = await s.opened()
      await save(kind, key, { title: 'There' }, here)
      await save(kind, key, { intro: 'Drafted' })
      const item = { page: key }
      await s.ok('POST', `${WORKSPACES}/${here}/changes/update`, item)
      const both = { ...BEGAN, title: 'There', intro: 'Drafted' }
      expect(await read(kind, key, here)).toEqual(both)
      expect(await served(kind, key)).toEqual(BEGAN)
      await publishAsked(here, kind, key)
      expect(await served(kind, key)).toEqual(both)
    })

    test('undoing a publish that took a draft puts back what was live, and the draft', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const draft = { ...BEGAN, intro: 'Drafted' }
      await save(kind, key, draft)
      const here = await s.opened()
      await save(kind, key, { title: 'There' }, here)
      await publishAsked(here, kind, key)
      await s.ok('POST', `${CHANGES}/${await lastChange()}/revert`, {})
      expect(await served(kind, key)).toEqual(BEGAN)
      expect(await read(kind, key)).toEqual(draft)
    })

    test('undoing one that put it in the recycle bin brings back what was live, and the draft', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const draft = { ...BEGAN, intro: 'Drafted' }
      await save(kind, key, draft)
      const here = await s.opened()
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, here)
      await s.publishing(here)
      await s.ok('POST', `${CHANGES}/${await lastChange()}/revert`, {})
      expect(await served(kind, key)).toEqual(BEGAN)
      expect(await read(kind, key)).toEqual(draft)
    })

    // A Library item deleted straight in Main is not in the list of changes to undo.
    if (kind === 'document')
      test('undoing one deleted straight in Main brings back what was live, and the draft', async () => {
        aboutMain('1123')
        const key = await live(kind, BEGAN)
        const draft = { ...BEGAN, intro: 'Drafted' }
        await save(kind, key, draft)
        await s.ok('DELETE', `/${kind}/${key}`)
        await s.ok('POST', `${CHANGES}/${await lastChange()}/revert`, {})
        expect(await served(kind, key)).toEqual(BEGAN)
        expect(await read(kind, key)).toEqual(draft)
      })

    test('undoing one recorded before what was live was kept brings it back as a draft, and says so', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const draft = { ...BEGAN, intro: 'Drafted' }
      await save(kind, key, draft)
      const here = await s.opened()
      await s.ok('DELETE', `/${kind}/${key}`, undefined, here)
      await s.publishing(here)
      const id = await lastChange()
      let kept = 0
      await new ChangeRepository(s.db).reword('pages/', (text) => {
        const { live, ...before } = JSON.parse(text)
        if (!live || live.key !== key) return text
        kept += 1
        return JSON.stringify(before)
      })
      expect(kept).toBe(1)
      const undone = await (await s.ok('POST', `${CHANGES}/${id}/revert`, {})).json()
      expect(JSON.stringify(undone)).toContain(key)
      expect(await served(kind, key)).toBeNull()
      expect(await read(kind, key)).toEqual(draft)
    })

    test('undone in a workspace, one deleted is live there as it was, its draft said not to be back', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      await save(kind, key, { intro: 'Drafted' })
      const here = await s.opened()
      await s.ok('DELETE', `/${kind}/${key}`, undefined, here)
      await s.publishing(here)
      const undone = await s.ok('POST', `${CHANGES}/${await lastChange()}/revert`, {
        inWorkspace: true,
      })
      const { undoWorkspace, notBack } = (await undone.json()) as {
        undoWorkspace: { key: string }
        notBack: Array<{ what: string }>
      }
      expect(notBack.map((n) => n.what)).toEqual(['draft'])
      await s.publishing(undoWorkspace.key)
      expect(await served(kind, key)).toEqual(BEGAN)
      expect(await read(kind, key)).toEqual(BEGAN)
    })

    test('undoing one that deleted it brings back what was live, and the draft', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const draft = { ...BEGAN, intro: 'Drafted' }
      await save(kind, key, draft)
      const here = await s.opened()
      await s.ok('DELETE', `/${kind}/${key}`, undefined, here)
      await s.publishing(here)
      expect(await served(kind, key)).toBeNull()
      await s.ok('POST', `${CHANGES}/${await lastChange()}/revert`, {})
      expect(await served(kind, key)).toEqual(BEGAN)
      expect(await read(kind, key)).toEqual(draft)
    })

    for (const act of ['binned', 'deleted'] as const)
      test(`${act} there, a draft saved since stops the publish; one there before is said to go`, async () => {
        aboutMain('1123')
        const key = await live(kind, BEGAN)
        await save(kind, key, { intro: 'Drafted' })
        const here = await s.opened()
        await (act === 'binned'
          ? s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, here)
          : s.ok('DELETE', `/${kind}/${key}`, undefined, here))
        const [asked] = (await plan(here)).toAccept
        // The recycle bin keeps the draft; a deletion does not.
        expect(asked?.says.includes('not published')).toBe(act === 'deleted')
        await save(kind, key, { intro: 'More' })
        await s.refused('was changed in Main since', ...publishAt(here), {
          accept: ['page-deleted'],
        })
        expect(await read(kind, key)).toEqual({ ...BEGAN, intro: 'More' })
      })

    test('put in the recycle bin by a publish and restored, it has its draft', async () => {
      const key = await live(kind, BEGAN)
      const draft = { ...BEGAN, intro: 'Drafted' }
      await save(kind, key, draft)
      const here = await s.opened()
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, here)
      await s.publishing(here)
      await s.ok('PUT', `/recycle-bin/${kind}/${key}/restore`, { target: null })
      expect(await read(kind, key)).toEqual(draft)
    })

    test('discarding the workspace leaves the draft and what is live', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const draft = { ...BEGAN, intro: 'Drafted' }
      await save(kind, key, draft)
      const here = await s.opened()
      await save(kind, key, { title: 'There', intro: 'There' }, here)
      await s.ok('DELETE', `${WORKSPACES}/${here}`)
      expect(await read(kind, key)).toEqual(draft)
      expect(await served(kind, key)).toEqual(BEGAN)
    })

    test('copied to another workspace, the change goes and the draft is asked about there too', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      const draft = { ...BEGAN, intro: 'Drafted' }
      const from = await s.opened()
      await save(kind, key, { title: 'There' }, from)
      await save(kind, key, draft)
      const to = await s.opened()
      await s.ok('POST', `${WORKSPACES}/${from}/changes/copy`, { page: key, to })
      expect(await read(kind, key)).toEqual(draft)
      expect((await read(kind, key, to)).title).toBe('There')
      await publishAsked(to, kind, key)
      expect(await served(kind, key)).toEqual({ ...BEGAN, title: 'There', intro: 'Drafted' })
    })

    test('copied to another workspace, a field the draft changed too is still in conflict there', async () => {
      const key = await live(kind, BEGAN)
      const from = await s.opened()
      await save(kind, key, { title: 'There' }, from)
      await save(kind, key, { title: 'Drafted' })
      const to = await s.opened()
      await s.ok('POST', `${WORKSPACES}/${from}/changes/copy`, { page: key, to })
      expect((await plan(to)).conflicts.map((c) => c.field)).toEqual(['title||'])
      expect((await read(kind, key)).title).toBe('Drafted')
    })

    test('copied to another workspace, what Main published since is not put back', async () => {
      const key = await live(kind, BEGAN)
      const from = await s.opened()
      await save(kind, key, { title: 'There' }, from)
      await save(kind, key, { intro: 'Newer', name: named.drafted })
      await goLive(kind, key)
      const to = await s.opened()
      await s.ok('POST', `${WORKSPACES}/${from}/changes/copy`, { page: key, to })
      await s.publishing(to)
      const now = { name: named.drafted, title: 'There', intro: 'Newer' }
      expect(await served(kind, key)).toEqual(now)
    })

    test('rolled back there to what is live: the draft is replaced only once accepted', async () => {
      aboutMain('1123')
      const key = await live(kind, BEGAN)
      await save(kind, key, { intro: 'Drafted' })
      const here = await s.opened()
      const { versions } = await s.read<{ versions: Array<{ id: string }> }>(
        `${BACKOFFICE}/crombolo/api/history/content/${key}/history`,
        here,
      )
      const first = versions.at(-1)?.id
      await s.ok('POST', `/${kind}-version/${first}/rollback`, undefined, here)
      expect(await read(kind, key, here)).toEqual(BEGAN)
      expect(await read(kind, key)).toEqual({ ...BEGAN, intro: 'Drafted' })
      await publishAsked(here, kind, key)
      expect(await read(kind, key)).toEqual(BEGAN)
      expect(await served(kind, key)).toEqual(BEGAN)
    })
  })

  describe(`a type changed there while ${what} has a draft (${dialectUnderTest}, story 926)`, () => {
    const of = kind === 'document' ? PAGE : ELEMENT
    /** Live with a title, and a draft that alone gives it an intro. */
    const typed = async () => {
      const type = await makeType(s, of, undefined, {
        properties: [property('title', 'Title'), property('intro', 'Intro')],
      })
      const key = await live(kind, { name: BEGAN.name, title: 'Began' }, type)
      await save(kind, key, { intro: 'Drafted' })
      return { type, key, here: await s.opened() }
    }
    const alter = async (
      type: string,
      workspace: string,
      change: (p: Record<string, unknown>) => Record<string, unknown> | undefined,
      more = {},
    ) => {
      const now = await s.read<{ properties: Array<Record<string, unknown>> }>(
        `/document-type/${type}`,
        workspace,
      )
      const properties = now.properties.flatMap((p) =>
        p.alias === 'intro' ? (change(p) ?? []) : p,
      )
      await s.ok('PUT', `/document-type/${type}`, { ...now, ...more, properties }, workspace)
    }

    test('a field removed: what only the draft has is counted, and back with the field', async () => {
      aboutMain('1123')
      const { type, key, here } = await typed()
      await alter(type, here, () => undefined)
      const counted = (await plan(here)).toAccept[0]
      expect(counted?.loses).toContain(kind === 'document' ? '1 page' : '1 Library item')
      expect(await read(kind, key)).toMatchObject({ intro: 'Drafted' })
      await s.publishing(here)
      expect(await read(kind, key)).toEqual({ name: BEGAN.name, title: 'Began' })
      expect(await served(kind, key)).toEqual({ name: BEGAN.name, title: 'Began' })
      await s.ok('POST', `${CHANGES}/${await lastChange()}/revert`, {})
      expect(await read(kind, key)).toMatchObject({ intro: 'Drafted' })
      expect(await served(kind, key)).toEqual({ name: BEGAN.name, title: 'Began' })
    })

    test('a field renamed: the draft keeps its value, and is not published', async () => {
      aboutMain('1123')
      const { type, key, here } = await typed()
      await alter(type, here, (p) => ({ ...p, alias: 'opening', name: 'Opening' }))
      await s.publishing(here, ['property-renamed'])
      const { intro: _, ...now } = (await read(kind, key)) as Fields & { opening?: string }
      expect(now).toEqual({ name: BEGAN.name, title: 'Began', opening: 'Drafted' } as Fields)
      expect(await served(kind, key)).toEqual({ name: BEGAN.name, title: 'Began' })
    })

    test('a field made to vary by language: the draft keeps its value, and is not published', async () => {
      aboutMain('1123')
      const { type, key, here } = await typed()
      await alter(type, here, (p) => ({ ...p, variesByCulture: true }), { variesByCulture: true })
      await s.publishing(here)
      expect(await read(kind, key)).toMatchObject({ name: BEGAN.name, intro: 'Drafted' })
      expect(await served(kind, key)).toEqual({ name: BEGAN.name, title: 'Began' })
    })
  })
}

describe(`pages below, copies and links, with a draft in Main (${dialectUnderTest}, story 926)`, () => {
  /** A live page and one below it, each with a draft. */
  const branch = async () => {
    const n = s.fresh('')
    const top = await s.make('document', `Top${n}`)
    await goLive('document', top)
    const below = await s.make('document', 'Below', top)
    await goLive('document', below)
    await s.change('document', below, 'Below drafted')
    await s.change('document', top, `Drafted${n}`)
    const drafted = [
      [`Drafted${n}`, `Top${n}`],
      ['Below drafted', 'Below'],
    ]
    return { top, below, drafted, here: await s.opened() }
  }
  const standing = async (...keys: string[]) => {
    const all = await s.standing()
    return keys.map((key) => [all[key]?.name, all[key]?.served?.name])
  }

  test('moved and put in order, page and the one below keep their drafts, unasked', async () => {
    aboutMain('1123')
    const { top, below, drafted, here } = await branch()
    const [to, beside] = [await s.make('document', 'To'), await s.make('document', 'Beside', top)]
    await goLive('document', to)
    await s.ok('PUT', `/document/${top}/move`, { target: { id: to } }, here)
    const sorting = [beside, below].map((id, sortOrder) => ({ id, sortOrder }))
    await s.ok('PUT', '/document/sort', { parent: { id: top }, sorting }, here)
    await s.publish(here)
    expect(await standing(top, below)).toEqual(drafted)
  })

  test('binned from above and restored, both keep their drafts', async () => {
    const { top, below, drafted, here } = await branch()
    await s.ok('PUT', `/document/${top}/move-to-recycle-bin`, undefined, here)
    await s.publish(here)
    await s.ok('PUT', `/recycle-bin/document/${top}/restore`, { target: null })
    expect((await standing(top, below)).map(([name]) => name)).toEqual(
      drafted.map(([name]) => name),
    )
  })

  test('deleted from above, the drafts below are said to go with it', async () => {
    aboutMain('1123')
    const { top, below, here } = await branch()
    // Only the one below has a draft.
    await goLive('document', top)
    await s.ok('DELETE', `/document/${top}`, undefined, here)
    const [asked] = (await plan(here)).toAccept
    expect(asked?.says).toContain('not published')
    await s.publish(here)
    expect(await s.status(`/document/${below}`)).toBe(404)
  })

  test('deleted from above, accepted, and a draft saved below since: asked again', async () => {
    aboutMain('1123')
    const { top, below, here } = await branch()
    await goLive('document', top)
    await goLive('document', below)
    await s.ok('DELETE', `/document/${top}`, undefined, here)
    const agreed = async () => (await plan(here)).toAccept.map((a) => a.accept ?? a.id)
    const first = await agreed()
    await s.change('document', below, 'Newer')
    await s.refused('not published', ...publishAt(here), { accept: first })
    expect(await s.status(`/document/${below}`)).toBe(200)
    await s.ok(...publishAt(here), { accept: await agreed() })
    expect(await s.status(`/document/${below}`)).toBe(404)
  })

  test('changed there above one with a draft: only the page changed is asked about', async () => {
    aboutMain('1123')
    const { top, below, here } = await branch()
    const there = s.fresh('Top there')
    await s.change('document', top, there, here)
    await publishAsked(here, 'document', top)
    expect(await standing(top, below)).toEqual([
      [there, there],
      ['Below drafted', 'Below'],
    ])
  })

  test('live beneath one taken down: changed there, its draft is asked about all the same', async () => {
    const { top, below, here } = await branch()
    await takeDown('document', top)
    await s.change('document', below, 'Below there', here)
    await s.publish(here)
    expect(await standing(below)).toEqual([['Below there', 'Below there']])
  })

  test('copied there with what is below: the copies hold the drafts’ words, live; Main’s stay', async () => {
    aboutMain('1123')
    const { top, below, drafted, here } = await branch()
    const copy = s.keyOf(
      await s.ok(
        'POST',
        `/document/${top}/copy`,
        { target: null, relateToOriginal: false, includeDescendants: true },
        here,
      ),
    )
    await s.publish(here)
    const all = await s.standing()
    expect(all[copy]?.served?.title).toBe(drafted[0]?.[0])
    expect(await standing(top, below)).toEqual(drafted)
  })

  test('a template taken away that only a draft uses: the page is counted, none live', async () => {
    const page = await s.make('document', 'Never live')
    const here = await s.opened()
    await s.ok('DELETE', `/template/${await templateOf(page)}`, undefined, here)
    const asked = (await plan(here)).toAccept.find((a) => a.id.includes('contentPage'))
    expect(asked?.loses).toMatch(/\d+ pages? loses? (its|their) template/)
    await s.ok('DELETE', `${WORKSPACES}/${here}`)
  })
  const templateOf = async (page: string) =>
    (await s.read<{ template: { id: string } | null }>(`/document/${page}`)).template?.id

  for (const kind of ['document', 'element'] as const)
    test(`${kind === 'document' ? 'a page' : 'a Library item'} only a draft names is used by it, there as in Main`, async () => {
      const type = kind === 'document' ? s.pageType : s.promoType
      const named = s.keyOf(
        await s.ok('POST', `/${kind}`, { ...s.body(kind, 'Named'), documentType: { id: type } }),
      )
      await goLive(kind, named)
      const page = await live('document', BEGAN)
      await save('document', page, { intro: named })
      const here = await s.opened()
      const uses = async (workspace?: string) =>
        (
          await s.read<{ items: Array<{ id: string }> }>(
            `/${kind}/${named}/referenced-by?skip=0&take=20`,
            workspace,
          )
        ).items.map((i) => i.id)
      const inUse = async (workspace?: string) =>
        (
          await s.read<{ items: Array<{ id: string }> }>(
            `/${kind}/are-referenced?id=${named}&skip=0&take=20`,
            workspace,
          )
        ).items.map((i) => i.id)
      expect(await uses()).toEqual([page])
      expect(await uses(here)).toEqual([page])
      expect(await inUse(here)).toEqual([named])
      // Changed there in another field, it still names it.
      await save('document', page, { title: 'There' }, here)
      expect(await uses(here)).toEqual([page])
    })
})
