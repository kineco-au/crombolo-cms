/**
 * Story 841: a tab whose workspace was published, deleted or taken away. What it says, which
 * address it asks Main for, when it leaves and when it stays, and that a call refused in a
 * workspace is looked at before its refusal is given to the screen.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  callerAt,
  onWorkspaceRefused,
  WORKSPACE_HEADER,
} from '../packages/backoffice-host/plugin/api.js'
import {
  afterRefusal,
  goneLine,
  itemAt,
  keepGone,
  keptGone,
  saysWhatIsUnsaved,
} from '../packages/backoffice-host/plugin/workspace-gone-model.js'

const EDIT = '/crombolo/section/content/workspace/document/edit'

describe('what it says', () => {
  test('why, and where the tab is now', () => {
    expect(goneLine({ name: 'Sale', state: 'published' })).toBe(
      'Sale was published. You are now in Main.',
    )
    expect(goneLine({ name: 'Sale', state: 'gone' })).toBe(
      'Sale was deleted, or is no longer open to you. You are now in Main.',
    )
    expect(goneLine({ name: 'Sale', state: 'published', workspaceOnly: true })).toBe(
      'Sale was published. You are now in Main. Open a new workspace to make changes.',
    )
    expect(goneLine({ name: 'Sale', state: 'published', held: true, workspaceOnly: true })).toBe(
      'Sale was published. Nothing more can be saved in it.',
    )
    expect(goneLine({ name: '', state: 'gone' })).toStartWith('The workspace was deleted')
  })

  test('kept in the tab until it is closed', () => {
    const map = new Map<string, string>()
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    } as unknown as Storage
    expect(keptGone(storage)).toBeUndefined()
    keepGone({ name: 'Sale', state: 'gone' }, storage)
    expect(keptGone(storage)).toEqual({ name: 'Sale', state: 'gone' })
    keepGone(undefined, storage)
    expect(keptGone(storage)).toBeUndefined()
  })
})

describe('the item an address opens', () => {
  test('a page, one under another, a file, and none', () => {
    const page = { read: '/document/p1', section: '/crombolo/section/content' }
    expect(itemAt(`${EDIT}/p1`)).toEqual(page)
    expect(itemAt(`${EDIT}/p1/en-US/view/info`)).toEqual(page)
    expect(
      itemAt('/crombolo/section/content/workspace/document/create/parent/document/p1/type1'),
    ).toEqual(page)
    expect(
      itemAt('/crombolo/section/settings/workspace/partial-view/edit/%2Fparts%2Fnav%dot%tsx'),
    ).toEqual({
      read: '/partial-view/%2Fparts%2Fnav.tsx',
      section: '/crombolo/section/settings',
    })
    for (const none of [
      '/crombolo/section/content',
      '/crombolo/section/content/workspace/document/create/parent/document-root/null/type1',
      '/crombolo/section/settings/workspace/language/edit/en-US',
      undefined,
    ])
      expect([none, itemAt(none)]).toEqual([none, undefined])
  })

  test('an editor of content says what is unsaved; one with files beside it may not', () => {
    expect(saysWhatIsUnsaved(`${EDIT}/p1`)).toBe(true)
    expect(saysWhatIsUnsaved('/crombolo/section/settings/workspace/document-type/edit/t1')).toBe(
      false,
    )
    expect(saysWhatIsUnsaved('/crombolo/section/settings/forms/contact')).toBe(false)
  })
})

describe('a call refused in a workspace', () => {
  const SALE = { key: 'a1', name: 'Sale' }
  const deps = (more: object = {}) => ({
    current: () => SALE,
    standing: async () => 'published',
    closing: async () => {},
    held: () => false,
    ...more,
  })

  test('leaves for Main; with something unsaved, only says so', async () => {
    const gone = { ...SALE, state: 'published' }
    expect(await afterRefusal('a1', deps())).toEqual({ does: 'leave', gone })
    expect(await afterRefusal('a1', deps({ held: () => true }))).toEqual({ does: 'say', gone })
  })

  test('is left alone where the workspace is open, unknown, not the tab’s, or left meanwhile', async () => {
    const asked: string[] = []
    const standing = async (key: string) => {
      asked.push(key)
      return 'open'
    }
    expect(await afterRefusal('a1', deps({ standing }))).toBeUndefined()
    expect(await afterRefusal('b2', deps({ standing }))).toBeUndefined()
    expect(asked).toEqual(['a1'])
    expect(
      await afterRefusal('a1', deps({ standing: () => Promise.reject(new Error('offline')) })),
    ).toBeUndefined()
    // The tab published it itself, and is in Main by the time that is answered.
    let here: typeof SALE | null = SALE
    expect(
      await afterRefusal(
        'a1',
        deps({
          current: () => here,
          closing: async () => {
            here = null
          },
        }),
      ),
    ).toBeUndefined()
  })

  afterEach(() => onWorkspaceRefused(async () => {}))

  test('is told before the screen has its refusal, only for a call that named a workspace', async () => {
    const order: string[] = []
    onWorkspaceRefused(async (key: string) => void order.push(key))
    const answers = (status: number) => async () =>
      Response.json({ title: 'No' }, { status }) as Response
    const call = (status: number, headers = {}) =>
      callerAt(() => '/x', { send: answers(status) })('', { headers }).catch(() =>
        order.push(`refused ${status}`),
      )
    await call(409, { [WORKSPACE_HEADER]: 'a1' })
    await call(404, { [WORKSPACE_HEADER]: 'a1' })
    await call(403, { [WORKSPACE_HEADER]: 'a1' })
    await call(409)
    expect(order).toEqual(['a1', 'refused 409', 'a1', 'refused 404', 'refused 403', 'refused 409'])
  })
})
