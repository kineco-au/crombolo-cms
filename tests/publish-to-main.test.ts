/**
 * Story 703: *Publish to Main* in the back office, by its model: the button a site's merge
 * choices give, the one step (a workspace named after the page, the save and publish made
 * there, merged at once), and what a failed step leaves.
 */
import { describe, expect, test } from 'bun:test'
import { coveredPrompt } from '../packages/backoffice-host/plugin/covered-prompt-model.js'
import {
  buttonOf,
  mergeBody,
  PUBLISH_TO_MAIN_ACTION,
  PUBLISH_TO_MAIN_CONDITION,
  PUBLISH_TO_MAIN_WORDS,
  publishToMain,
  publishToMainManifests,
  reasonOf,
  UMBRACO_SAVE_AND_PUBLISH,
} from '../packages/backoffice-host/plugin/publish-to-main-model.js'

const RELEASE = {
  key: 'site.release',
  label: 'Release',
  options: [
    { key: 'now', label: 'Publish now' },
    { key: 'wait', label: 'Wait for the next release' },
  ],
  default: 'wait',
}

describe('the button (story 703)', () => {
  test('plain with no choice, split by one at its default, none with more', () => {
    expect(buttonOf([])).toEqual({ label: 'Publish to Main', choice: null, options: [] })
    expect(buttonOf(undefined)?.label).toBe(PUBLISH_TO_MAIN_WORDS.plain)
    // The person's default (story 704) labels the main click.
    expect(buttonOf([RELEASE])).toEqual({
      label: 'Wait for the next release',
      choice: 'site.release',
      options: [
        { key: 'now', label: 'Publish now' },
        { key: 'wait', label: 'Wait for the next release' },
      ],
    })
    expect(buttonOf([RELEASE, { ...RELEASE, key: 'site.notify' }])).toBeNull()
  })

  test('the main click sends no choice, so its default is recorded; the menu sends the one picked', () => {
    const button = buttonOf([RELEASE])
    expect(mergeBody(button, undefined)).toEqual({})
    expect(mergeBody(button, 'now') as unknown).toEqual({ choices: { 'site.release': 'now' } })
    expect(mergeBody(buttonOf([]), 'now')).toEqual({})
  })

  test('takes the place of Save and publish, its menu one item per option', () => {
    const apis = { condition: 'C', action: 'A', option: 'O' }
    const manifests = publishToMainManifests([RELEASE], apis)
    expect(manifests.map((m) => [m.type, m.alias])).toEqual([
      ['condition', PUBLISH_TO_MAIN_CONDITION],
      ['workspaceAction', PUBLISH_TO_MAIN_ACTION],
      ['workspaceActionMenuItem', `${PUBLISH_TO_MAIN_ACTION}.now`],
      ['workspaceActionMenuItem', `${PUBLISH_TO_MAIN_ACTION}.wait`],
    ])
    const action = manifests[1] as { overwrites: string[]; meta: { label: string } }
    expect(action.overwrites).toEqual([UMBRACO_SAVE_AND_PUBLISH])
    expect(action.meta.label).toBe('Wait for the next release')
    expect(manifests[2]).toMatchObject({
      forWorkspaceActions: PUBLISH_TO_MAIN_ACTION,
      meta: { label: 'Publish now', option: 'now' },
    })
    expect(publishToMainManifests([], apis)).toHaveLength(2)
    expect(publishToMainManifests([RELEASE, RELEASE], apis)).toEqual([])
  })
})

describe('the one step (story 703)', () => {
  const ports = (over: Record<string, unknown> = {}) => {
    const did: string[] = []
    return {
      did,
      ports: {
        page: 'Summer opening hours',
        option: undefined as string | undefined,
        button: buttonOf([RELEASE]),
        open: async (name: string) => {
          did.push(`open ${name}`)
          return { key: 'ws' }
        },
        inWorkspace: async (key: string) => {
          did.push(`save and publish in ${key}`)
          return { wrote: true, failed: false }
        },
        merge: async (key: string, more: unknown) => {
          did.push(`merge ${key} ${JSON.stringify(more)}`)
        },
        discard: async (key: string) => {
          did.push(`discard ${key}`)
        },
        stay: async () => {
          did.push('stay in Main')
        },
        moveTo: async (key: string, said?: string) => {
          did.push(`move to ${key}${said ? `: ${said}` : ''}`)
        },
        ...over,
      },
    }
  }

  test('a workspace named after the page, saved and published there, merged, and the tab stays', async () => {
    const { did, ports: p } = ports({ option: 'now' })
    expect(await publishToMain(p)).toBe('merged')
    expect(did).toEqual([
      'open Summer opening hours',
      'save and publish in ws',
      'merge ws {"choices":{"site.release":"now"}}',
      'stay in Main',
    ])
  })

  test('a failed merge keeps the change in its workspace, switches there and says why', async () => {
    const { did, ports: p } = ports({
      merge: async () => {
        throw Object.assign(new Error('It cannot be merged as it is.'), {
          body: { blockers: ['Main changed this page since'] },
        })
      },
    })
    expect(await publishToMain(p)).toBe('kept')
    expect(did.at(-1)).toBe(
      'move to ws: Not published to Main: Main changed this page since. Your change is kept here.',
    )
  })

  test('nothing written discards the workspace; a refused save leaves it, switched to', async () => {
    const none = ports({ inWorkspace: async () => ({ wrote: false, failed: false }) })
    expect(await publishToMain(none.ports)).toBe('nothing')
    expect(none.did.at(-1)).toBe('discard ws')
    const refused = ports({ inWorkspace: async () => ({ wrote: true, failed: true }) })
    expect(await publishToMain(refused.ports)).toBe('kept')
    expect(refused.did.at(-1)).toBe('move to ws')
  })

  test('the reason is the refusals or blockers, else the message', () => {
    expect(reasonOf({ body: { refusals: ['You may not make these changes.'] } })).toBe(
      'You may not make these changes.',
    )
    expect(reasonOf({ body: { message: 'Covered' } })).toBe('Covered.')
    expect(reasonOf(new Error('Offline'))).toBe('Offline.')
  })
})

describe("the covered prompt's interceptors carry the one step (story 703)", () => {
  const API = 'http://site.test/admin/management/api/v1/document/abc'
  const prompt = () =>
    coveredPrompt({
      ask: async () => undefined,
      open: async () => ({ key: 'x' }),
      send: async () => new Response(null),
      switchTo: async () => {},
      chosen: () => null,
      settle: async () => {},
    })

  test('what runs inside goes to the workspace, and whether it wrote or failed is answered', async () => {
    const p = prompt()
    const done = await p.inWorkspace('ws', async () => {
      const save = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
      expect(save.headers.get('Crombolo-Workspace')).toBe('ws')
      await p.onResponse(new Response(null, { status: 200 }), save)
      const publish = p.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
      await p.onResponse(new Response(null, { status: 400 }), publish)
    })
    expect(done).toEqual({ wrote: true, failed: true, saved: true })
    const after = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
    expect(after.headers.get('Crombolo-Workspace')).toBeNull()
    expect(await p.inWorkspace('ws', async () => {})).toEqual({
      wrote: false,
      failed: false,
      saved: false,
    })
  })
})
