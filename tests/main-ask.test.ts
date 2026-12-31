/**
 * Story 1114: a change asked for in Main's trees is asked where before it is made. Which requests
 * those are, held to the server's own list; one asking for what is done together; what a cancel, a
 * refusal and a person with no workspaces leave; and the screen of a new item, asked before it opens.
 */
import { describe, expect, test } from 'bun:test'
import { WORKSPACE_OPERATIONS } from '../packages/api-management/src/document-writes.ts'
import {
  asksBeforeNew,
  fileNamed,
  heldWrite,
  mainAsk,
  makes,
  nameSent,
} from '../packages/backoffice-host/plugin/main-ask-model.js'

const KEY = '11111111-1111-4111-8111-111111111111'
const V1 = 'http://site.test/admin/management/api/v1'
const OWN = 'http://site.test/admin/crombolo/api'
const HEADER = 'Crombolo-Workspace'

/** In the server's list, and changed in Main without asking, with why. */
const NOT_ASKED: Array<[RegExp, string]> = [
  [/Validate$|AvailableCompositions$/, 'checks, and changes nothing'],
  [/PreventCleanup$/, 'keeps an old version of Main’s, and changes no item'],
  [/Dictionary/, 'its own screens are story 918’s'],
  [/Language/, 'stays in Main (story 946)'],
  [/^Delete(Document|Media|Element)ById$/, 'deletes from the recycle bin, at once (story 1152)'],
  [/MemberType/, 'no workspace holds one (story 906)'],
]

describe('which requests are asked about (story 1114)', () => {
  test('every write a workspace takes, and no other, but for those left in Main', async () => {
    const { paths } = await Bun.file(
      new URL('../packages/contracts/OpenApi.json', import.meta.url),
    ).json()
    const wrong: string[] = []
    let asked = 0
    for (const [path, methods] of Object.entries(paths as Record<string, object>))
      for (const [method, { operationId }] of Object.entries(
        methods as Record<string, { operationId: string }>,
      )) {
        const url = path.replace(/^\/umbraco/, '/admin').replace(/\{[^}]+\}/g, KEY)
        const held = heldWrite(method.toUpperCase(), url) !== undefined
        if (held) asked += 1
        const should =
          method !== 'get' &&
          WORKSPACE_OPERATIONS.has(operationId) &&
          !NOT_ASKED.some(([name]) => name.test(operationId))
        if (held !== should) wrong.push(operationId)
      }
    expect(wrong).toEqual([])
    expect(asked).toBeGreaterThan(50)
  })

  test('the back office’s own routes: forms, code and the settings a workspace holds', () => {
    const held = (method: string, path: string) => heldWrite(method, `${OWN}/${path}`)?.kind
    expect(held('POST', 'site-forms/new')).toBe('types')
    expect(held('PUT', `types/${KEY}/template`)).toBe('types')
    expect(held('POST', `types/${KEY}/kind`)).toBe('types')
    expect(held('PUT', 'seo/type')).toBe('types')
    expect(held('POST', 'middleware/move')).toBe('types')
    expect(held('PUT', 'seo/settings')).toBe('settings')
    expect(held('PUT', `media-access/${KEY}`)).toBe('settings')
    expect(held('DELETE', 'synonyms/4')).toBe('settings')
    expect(held('POST', `history/content/versions/${KEY}/rollback`)).toBe('page')
    expect(held('POST', `media-history/${KEY}/versions/9/rollback`)).toBe('media')
    for (const [method, path] of [
      ['GET', 'seo/settings'],
      ['POST', 'types/tree-folders'],
      ['POST', 'types/tree-move'],
      ['PUT', `types/member/${KEY}/source`],
      ['POST', `types/${KEY}/template/check`],
      ['POST', 'forms/tree-folders'],
      ['POST', 'site-forms/file'],
      ['PUT', 'middleware/switch'],
      ['POST', 'actions/folders'],
      ['POST', `history/content/versions/${KEY}/plan`],
      ['POST', 'schema-transfer/import/apply'],
      ['PUT', 'workflows/sign-off'],
    ] as const)
      expect([path, held(method, path)]).toEqual([path, undefined])
  })

  test('says the item as its tree names it, and a version by its own key', () => {
    expect(heldWrite('PUT', `${V1}/document/${KEY}/move`)).toEqual({
      kind: 'page',
      type: 'document',
      item: KEY,
    })
    expect(heldWrite('DELETE', `${V1}/partial-view/%2Factions%2Fpay.ts`)).toEqual({
      kind: 'types',
      type: 'partial-view',
      item: '/actions/pay.ts',
    })
    expect(heldWrite('POST', `${V1}/document-version/${KEY}/rollback`)).toEqual({
      kind: 'page',
      type: 'document-version',
      item: '',
      version: KEY,
    })
    expect(fileNamed('/actions/pay.ts')).toBe('pay.ts')
    expect(nameSent({ variants: [{ name: '' }, { name: ' About ' }] })).toBe('About')
    expect(nameSent({ target: null })).toBeUndefined()
  })
})

const asking = (more: object = {}) => {
  const did: unknown[] = []
  const wait: Array<() => void> = []
  const deps = {
    inWorkspace: () => false,
    stands: async () => ({ locked: false, offered: true }),
    ask: async (write: { item: string }) => {
      did.push(['ask', write.item])
      return { create: true }
    },
    nameOf: async () => 'About us',
    open: async (name: string, given: object) => {
      did.push(['open', name, given])
      return { key: 'w1', name }
    },
    discard: async (key: string) => did.push(['discard', key]),
    switchTo: async ({ key }: { key: string }) => did.push(['switch', key]),
    stopped: () => did.push(['stopped']),
    settle: () => new Promise<void>((resolve) => wait.push(resolve)),
    ...more,
  }
  /** Lets each settling pass, and what follows it run. */
  const settled = async () => {
    for (let i = 0; i < 6; i += 1) {
      for (const go of wait.splice(0)) go()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  return { did, settled, main: mainAsk(deps as never) }
}

const move = (key = KEY) => new Request(`${V1}/document/${key}/move`, { method: 'PUT', body: '{}' })
const ok = () => new Response(null, { status: 200 })

describe('asked before it is made (story 1114)', () => {
  test('New workspace is named after the item, the change goes there, and the tab follows', async () => {
    const { did, settled, main } = asking()
    const sent = await main.onRequest(move())
    expect(sent.headers.get(HEADER)).toBe('w1')
    main.onResponse(ok(), sent)
    await settled()
    expect(did).toEqual([
      ['ask', KEY],
      ['open', 'About us', { free: true }],
      ['switch', 'w1'],
    ])
  })

  test('several moved together are asked once and go to one workspace', async () => {
    const { did, settled, main } = asking({ ask: async () => ({ key: 'spring', name: 'Spring' }) })
    const both = await Promise.all([main.onRequest(move()), main.onRequest(move())])
    expect(both.map((r) => r.headers.get(HEADER))).toEqual(['spring', 'spring'])
    main.onResponse(ok(), both[0])
    await settled()
    // One is still to be answered.
    expect(did).toEqual([])
    main.onResponse(ok(), both[1])
    await settled()
    expect(did).toEqual([['switch', 'spring']])
    // The next is asked again.
    const read = await main.onRequest(new Request(`${V1}/document/${KEY}`))
    expect(read.headers.get(HEADER)).toBeNull()
  })

  test('refused there, the tab stays in Main and a workspace made for it is discarded', async () => {
    const { did, settled, main } = asking()
    const sent = await main.onRequest(move())
    main.onResponse(new Response('{}', { status: 400 }), sent)
    await settled()
    expect(did.at(-1)).toEqual(['discard', 'w1'])
    expect(did).not.toContainEqual(['switch', 'w1'])
  })

  test('Cancel sends nothing, and does not ask again for the rest of what was asked together', async () => {
    let asks = 0
    const { settled, main } = asking({
      ask: async () => {
        asks += 1
      },
    })
    for (let i = 0; i < 3; i += 1)
      expect(await main.onRequest(move()).catch((error: Error) => error.name)).toBe('AbortError')
    expect(asks).toBe(1)
    await settled()
    await main.onRequest(move()).catch(() => {})
    expect(asks).toBe(2)
  })

  test('someone with no workspaces is told, and nothing is sent; a locked site answers for itself', async () => {
    const none = asking({ stands: async () => ({ locked: false, offered: false }) })
    expect(await none.main.onRequest(move()).catch((e: Error) => e.name)).toBe('AbortError')
    expect(none.did).toEqual([['stopped']])
    const locked = asking({ stands: async () => ({ locked: true, offered: false }) })
    expect((await locked.main.onRequest(move())).headers.get(HEADER)).toBeNull()
    expect(locked.did).toEqual([])
  })

  test('in a workspace, and for what no workspace holds, nothing is asked', async () => {
    const { did, main } = asking({ inWorkspace: () => true })
    await main.onRequest(move())
    const other = asking()
    for (const path of ['member-type', 'user', 'webhook', 'document-type/folder', 'language'])
      await other.main.onRequest(new Request(`${V1}/${path}`, { method: 'POST', body: '{}' }))
    for (const path of [`document/${KEY}/domains`, `recycle-bin/document/${KEY}/restore`])
      await other.main.onRequest(new Request(`${V1}/${path}`, { method: 'PUT', body: '{}' }))
    await other.main.onRequest(new Request(`${V1}/recycle-bin/document`, { method: 'DELETE' }))
    expect([...did, ...other.did]).toEqual([])
  })
})

describe('a new item, asked before its screen opens (story 1114)', () => {
  const at = 'http://site.test/admin/section'
  test('which addresses make one', () => {
    expect(makes(`${at}/content/workspace/document/create/parent/document-root/null/x`)).toEqual({
      kind: 'library',
      named: 'New page',
    })
    expect(makes(`${at}/settings/workspace/media-type/create/parent/x`)?.named).toBe(
      'New media type',
    )
    expect(makes(`${at}/content/structure/actions?new=`)?.named).toBe('New action')
    expect(makes(`${at}/content/structure/actions?module=pay.ts`)).toBeUndefined()
    expect(makes(`${at}/content/workspace/document/edit/${KEY}`)).toBeUndefined()
    expect(makes(`${at}/member/workspace/member-type/create/x`)).toBeUndefined()
    expect(makes(`${at}/settings/workspace/language/create`)).toBeUndefined()
  })

  test('the address waits for the workspace, and Cancel leaves it unopened', async () => {
    const create = `${at}/media/workspace/media/create/parent/media-root/null/t`
    for (const chosen of [{ key: 'w1' }, undefined]) {
      const target = new EventTarget()
      const did: unknown[] = []
      let here = `${at}/media`
      asksBeforeNew({
        target,
        here: () => here,
        inWorkspace: () => false,
        choose: async (write: object, body: object) => {
          did.push(['choose', write, body])
          return chosen
        },
        switchTo: async (key: string) => did.push(['switch', key]),
        discard: async () => {},
        go: (url: string) => {
          did.push(['go', url])
          // Going there is not asked about again.
          expect(send(url)).toBe(true)
        },
      } as never)
      const send = (url: string) =>
        target.dispatchEvent(
          new CustomEvent('willchangestate', { cancelable: true, detail: { url } }),
        )
      expect(send(create)).toBe(false)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(did).toEqual([
        ['choose', { kind: 'media', item: '' }, { name: 'New media' }],
        ...(chosen
          ? [
              ['switch', 'w1'],
              ['go', create],
            ]
          : []),
      ])
      expect(send(`${at}/media/workspace/media/edit/${KEY}`)).toBe(true)
      // A tab of a new item's own screen, opened by its address.
      here = create
      expect(send(`${create}/view/info`)).toBe(true)
    }
  })
})
