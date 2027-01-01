/**
 * Story 785: `@crombolo/crombolo/publishing`, the five calls as a site's back-office code makes
 * them: one request each, what is typed in the tab's editor saved first, throwing only where it
 * could not ask; and the back office's half, which says what an editor holds.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  EDITOR_VALUES,
  PUBLISHED,
  PUBLISHING_WORDS,
  publish,
  publishWorkspace,
  saveDraft,
  schedule,
  unpublish,
} from '../packages/backoffice-host/plugin/publishing-contract.js'
import {
  editedAt,
  showsPage,
  typedIn,
} from '../packages/backoffice-host/plugin/publishing-editor-model.js'
import { CHOSEN_KEY } from '../packages/backoffice-host/plugin/workspace-contract.js'

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> }

const PAGE = '6f1d2c3b-0a9e-4d8c-b7a6-5f4e3d2c1b0a'
const store = new Map<string, string>()
const storage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
}
const g = globalThis as Record<string, unknown>
const was = { fetch: g.fetch, window: g.window, sessionStorage: g.sessionStorage }
let sent: Sent[] = []
let answer: () => Response | Promise<Response>
let events: Array<{ type: string; detail: unknown }> = []

beforeEach(() => {
  sent = []
  events = []
  store.clear()
  answer = () => Response.json({ outcome: 'done', route: 'to-main', name: 'Hours', pages: [] })
  const target = new EventTarget()
  for (const type of [PUBLISHED])
    target.addEventListener(type, (e) => events.push({ type, detail: (e as CustomEvent).detail }))
  g.window = target
  g.sessionStorage = storage
  g.fetch = async (url: string, init: RequestInit) => {
    sent.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    })
    return answer()
  }
})
afterEach(() => {
  g.fetch = was.fetch
  g.window = was.window
  g.sessionStorage = was.sessionStorage
})

/** An editor open on `page` in the tab, answering the call's ask as the back office does. */
const editorHolds = (typed: unknown) =>
  (g.window as EventTarget).addEventListener(EDITOR_VALUES, (event) => {
    const detail = (event as CustomEvent).detail as { page: string; resolve(v: unknown): void }
    if (detail.page !== PAGE) return
    event.preventDefault()
    detail.resolve(typed)
  })

describe('the calls (story 785)', () => {
  test('one request each, to the action, with what it was given', async () => {
    await publish(PAGE, { cultures: ['en'], below: true, note: 'Today' })
    await schedule(PAGE, { publishAt: new Date('2030-01-01T09:00:00Z') })
    await unpublish(PAGE, { send: false, dryRun: true })
    await saveDraft(PAGE, { into: { name: 'Spring' } })
    await publishWorkspace('a1b2', { withoutApproval: 'Recall' })
    // Story 788: whole at a time, which a site that publishes only now refuses.
    await publishWorkspace('a1b2', { at: new Date('2030-01-01T09:00:00Z') })
    expect(sent.map((s) => [s.url, s.body])).toEqual([
      [
        '/umbraco/crombolo/api/publishing/publish',
        { cultures: ['en'], below: true, note: 'Today', page: PAGE },
      ],
      [
        '/umbraco/crombolo/api/publishing/schedule',
        { publishAt: '2030-01-01T09:00:00.000Z', page: PAGE },
      ],
      ['/umbraco/crombolo/api/publishing/unpublish', { page: PAGE, send: false, dryRun: true }],
      ['/umbraco/crombolo/api/publishing/save-draft', { into: { name: 'Spring' }, page: PAGE }],
      [
        '/umbraco/crombolo/api/publishing/workspace',
        { workspace: 'a1b2', withoutApproval: 'Recall' },
      ],
      [
        '/umbraco/crombolo/api/publishing/workspace',
        { workspace: 'a1b2', publishAt: '2030-01-01T09:00:00.000Z' },
      ],
    ])
    expect(sent.every((s) => !('crombolo-workspace' in s.headers))).toBe(true)
  })

  test("in the tab's workspace, it says so", async () => {
    storage.setItem(CHOSEN_KEY, JSON.stringify({ key: 'w1', name: 'Spring' }))
    await publish(PAGE)
    expect(sent[0]?.headers['crombolo-workspace']).toBe('w1')
  })

  test("what is typed in the tab's editor is saved first; a new page is sent as made", async () => {
    const values = { values: [], variants: [{ culture: null, segment: null, name: 'Hours' }] }
    editorHolds({ page: PAGE, values, made: false })
    await publish(PAGE)
    await saveDraft(PAGE)
    await schedule(PAGE, { unpublishAt: '2030-01-01T09:00:00Z' })
    expect(sent.map((s) => s.body.values)).toEqual([values, values, values])
    // Taking it down saves nothing typed.
    await unpublish(PAGE)
    expect(sent[3]?.body.values).toBeUndefined()
  })

  test('a page made in the editor goes without its key as page, and its values carry it', async () => {
    const values = { id: PAGE, documentType: { id: 't' }, values: [], variants: [] }
    editorHolds({ page: PAGE, values, made: true })
    await publish(PAGE)
    expect(sent[0]?.body).toEqual({ values })
  })

  test('one not open, or open with nothing unsaved, is published as last saved', async () => {
    await publish(PAGE)
    editorHolds(undefined)
    await publish(PAGE)
    expect(sent.map((s) => s.body)).toEqual([{ page: PAGE }, { page: PAGE }])
  })

  test('every answer is returned, a refusal among them, and what did something is told', async () => {
    expect((await publish(PAGE)).outcome).toBe('done')
    expect(events).toEqual([
      {
        type: PUBLISHED,
        detail: {
          action: 'publish',
          page: PAGE,
          answer: { outcome: 'done', route: 'to-main', name: 'Hours', pages: [] },
        },
      },
    ])
    answer = () => Response.json({ outcome: 'refused', reasons: ['No.'], keptIn: null })
    expect(await publish(PAGE)).toEqual({ outcome: 'refused', reasons: ['No.'], keptIn: null })
    answer = () => Response.json({ message: 'Pick a time in the future.' }, { status: 400 })
    expect(await schedule(PAGE, { publishAt: '2020-01-01T00:00:00Z' })).toEqual({
      outcome: 'refused',
      reasons: ['Pick a time in the future.'],
      keptIn: null,
    })
    answer = () => Response.json({ outcome: 'done', dryRun: true, pages: [] })
    await publish(PAGE, { dryRun: true })
    expect(events).toHaveLength(1)
    // Story 792: refused, its work kept in a workspace, which the back office says.
    const keptIn = { key: 'w1', name: 'Hours' }
    answer = () => Response.json({ outcome: 'refused', reasons: ['No.'], keptIn })
    await publish(PAGE)
    expect(events[1]?.detail).toMatchObject({ page: PAGE, answer: { keptIn } })
  })

  test('it throws only where it could not ask: signed out, or no answer', async () => {
    answer = () => new Response(null, { status: 401 })
    await expect(publish(PAGE)).rejects.toThrow(PUBLISHING_WORDS.signedOut)
    answer = () => {
      throw new TypeError('Failed to fetch')
    }
    await expect(publish(PAGE)).rejects.toThrow(PUBLISHING_WORDS.noAnswer)
    answer = () => new Response('<html>', { status: 502 })
    await expect(publish(PAGE)).rejects.toThrow(PUBLISHING_WORDS.noAnswer)
  })
})

describe("the back office's half (story 785)", () => {
  const data = {
    unique: PAGE,
    documentType: { unique: 'type-1' },
    template: { unique: 'tpl-1' },
    values: [
      { alias: 'title', culture: 'en', segment: null, value: 'Hours', editorAlias: 'x' },
      {
        alias: 'photo',
        culture: null,
        segment: null,
        value: { src: '', temporaryFileId: 'tmp-1' },
        editorAlias: 'y',
      },
    ],
    variants: [
      { culture: 'en', segment: null, name: 'Hours', state: 'Draft' },
      { culture: 'da', segment: null, name: 'Timer', state: 'Draft' },
    ],
  }

  test('what an editor holds, every language and an upload included, as the request takes it', () => {
    expect(typedIn({ data, changed: true })).toEqual({
      page: PAGE,
      made: false,
      values: {
        id: PAGE,
        documentType: { id: 'type-1' },
        template: { id: 'tpl-1' },
        parent: null,
        values: [
          { alias: 'title', culture: 'en', segment: null, value: 'Hours' },
          {
            alias: 'photo',
            culture: null,
            segment: null,
            value: { src: '', temporaryFileId: 'tmp-1' },
          },
        ],
        variants: [
          { culture: 'en', segment: null, name: 'Hours' },
          { culture: 'da', segment: null, name: 'Timer' },
        ],
      },
    })
    expect(typedIn({ data, isNew: true, parent: { unique: 'p-1' } })?.values.parent).toEqual({
      id: 'p-1',
    })
    expect(typedIn({ data })).toBeUndefined()
  })

  test('which editor shows the page, and where a page made there opens', () => {
    expect(showsPage({ getUnique: () => PAGE.toUpperCase() }, PAGE)).toBe(true)
    expect(showsPage({ getUnique: () => 'other' }, PAGE)).toBe(false)
    expect(editedAt('http://x/crombolo/', PAGE)).toBe(
      `/crombolo/section/content/workspace/document/edit/${PAGE}`,
    )
  })

  test('the module reaches the contract by its subpath, which imports only what is pure', async () => {
    const root = join(import.meta.dir, '..')
    const source = (...path: string[]) => readFileSync(join(root, ...path), 'utf8')
    const importsOf = (code: string) =>
      [...code.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/from '([^']+)'/g)].map((m) => m[1])
    expect(importsOf(source('packages', 'crombolo', 'src', 'publishing.ts'))).toEqual([
      '@crombolo/backoffice-host/publishing',
    ])
    expect(
      importsOf(source('packages', 'backoffice-host', 'plugin', 'publishing-contract.js')),
    ).toEqual(['./screen-words.js', './workspace-contract.js'])
    expect(importsOf(source('packages', 'backoffice-host', 'plugin', 'screen-words.js'))).toEqual(
      [],
    )
    const built = await Bun.build({
      entrypoints: [join(root, 'packages', 'crombolo', 'src', 'publishing.ts')],
      target: 'browser',
    })
    expect(built.success).toBe(true)
    const code = await (built.outputs[0] as Blob).text()
    expect(code).toContain('/crombolo/api/publishing/')
    expect(code).not.toMatch(/\bimport\b[^;]*from\s*["']/)
  })
})
