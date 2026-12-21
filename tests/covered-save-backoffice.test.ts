/**
 * Story 716: a covered page's bottom bar in Main, by its model: which buttons show for whom,
 * the workspaces offered, the two saves (and what a save not taken leaves), the menus, and the
 * headers the plain Save and *Publish without approval* send.
 */
import { describe, expect, test } from 'bun:test'
import {
  coveredPrompt,
  DRAFT_IN_MAIN_HEADER,
  SAVED_FROM_MAIN_HEADER,
} from '../packages/backoffice-host/plugin/covered-prompt-model.js'
import {
  askedOf,
  COVERED_SAVE_ACTIONS,
  COVERED_SAVE_CONDITION,
  COVERED_SAVE_WORDS,
  coveredSaveManifests,
  openedIn,
  openThereAddress,
  saveAsNew,
  saveInto,
  shown,
  UMBRACO,
  UNCOVERED,
  withoutApprovalHeaders,
  workspaceRows,
} from '../packages/backoffice-host/plugin/covered-save-model.js'

const SPRING = {
  key: 'spring',
  name: 'Spring campaign',
  mine: false,
  owner: 'Priya Nair',
  changes: 6,
  changesThis: true,
}
const HARBOUR = {
  key: 'harbour',
  name: 'Harbour news',
  mine: true,
  owner: 'Ada',
  changes: 1,
  changesThis: false,
}

const bar = (answer: unknown) =>
  ['split', 'menu', 'publish', 'umbraco-publish', 'into'].filter((m) => shown(answer, m))

describe('which buttons show (story 716)', () => {
  test('a page nothing covers, or not asked yet, keeps Umbraco’s', () => {
    expect(bar(UNCOVERED)).toEqual(['umbraco-publish'])
    expect(bar(undefined)).toEqual(['umbraco-publish'])
  })

  test('an editor: Save only opens its menu, and no publish button', () => {
    const editor = { covered: true, saveInMain: false, publish: 'none', workspaces: [] }
    expect(bar(editor)).toEqual(['menu'])
    expect(bar({ ...editor, workspaces: [HARBOUR] })).toEqual(['menu', 'into'])
  })

  test('a publisher every workflow lets skip it: Publish without approval in Save and publish’s place', () => {
    expect(bar({ covered: true, saveInMain: false, publish: 'skip', workspaces: [] })).toEqual([
      'menu',
      'publish',
    ])
  })

  test('an administrator: a plain Save as well, and Publish without approval', () => {
    expect(
      bar({ covered: true, saveInMain: true, publish: 'reason', workspaces: [HARBOUR] }),
    ).toEqual(['split', 'publish', 'into'])
  })

  test('where Main takes changes only by a merge, Save is the menu and the publish button is as before', () => {
    expect(bar({ covered: true, saveInMain: false, publish: 'keep', workspaces: [] })).toEqual([
      'menu',
      'umbraco-publish',
    ])
  })

  test('the page is asked of by its key, or one being made by its parent and type', () => {
    expect(askedOf({ isNew: false, unique: 'p' })).toEqual({ page: 'p' })
    expect(askedOf({ isNew: true, unique: 'p', parent: 'up', type: 't', name: 'New' })).toEqual({
      parent: 'up',
      type: 't',
      name: 'New',
    })
    expect(askedOf({ isNew: true, unique: 'p', parent: null, type: 't' })).toEqual({
      parent: '',
      type: 't',
      name: '',
    })
    expect(askedOf({ isNew: true, unique: 'p' })).toBeUndefined()
    expect(askedOf({ isNew: undefined, unique: 'p' })).toBeUndefined()
  })
})

describe('the workspaces offered (story 716)', () => {
  test('whose each is and how many changes it holds, as the board words it', () => {
    expect(workspaceRows([SPRING, HARBOUR])).toEqual([
      {
        key: 'spring',
        name: 'Spring campaign',
        line: 'Priya Nair · 6 changes',
        changesThis: true,
      },
      { key: 'harbour', name: 'Harbour news', line: 'Yours · 1 change', changesThis: false },
    ])
    expect(COVERED_SAVE_WORDS.already('Spring campaign')).toBe(
      'Spring campaign already changes this page.',
    )
  })

  test('Open it there opens the page in that workspace, in a tab of its own', () => {
    const address = openThereAddress('https://site.test/crombolo/', 'page-key', SPRING)
    expect(address).toStartWith(
      'https://site.test/crombolo/section/content/workspace/document/edit/page-key?',
    )
    expect(openedIn(address)).toEqual({
      workspace: { key: 'spring', name: 'Spring campaign' },
      href: 'https://site.test/crombolo/section/content/workspace/document/edit/page-key',
    })
    expect(openedIn('https://site.test/crombolo/section/content')).toBeUndefined()
  })
})

describe('the two saves (story 716)', () => {
  const ports = (done: { wrote: boolean; failed: boolean; saved: boolean }) => {
    const did: string[] = []
    return {
      did,
      ports: {
        name: 'Summer opening hours',
        open: async (name: string) => {
          did.push(`open ${name}`)
          return { key: 'new-ws' }
        },
        inWorkspace: async (key: string) => {
          did.push(`save in ${key}`)
          return done
        },
        discard: async (key: string) => {
          did.push(`discard ${key}`)
        },
        moveTo: async (key: string) => {
          did.push(`move to ${key}`)
        },
      },
    }
  }

  test('as a new workspace: opened under the name, saved there, and the person left there', async () => {
    const { did, ports: p } = ports({ wrote: true, failed: false, saved: true })
    expect(await saveAsNew(p)).toBe('moved')
    expect(did).toEqual(['open Summer opening hours', 'save in new-ws', 'move to new-ws'])
  })

  test('a save not taken there discards the new workspace and stays, keeping what was typed', async () => {
    for (const done of [
      { wrote: false, failed: false, saved: false },
      { wrote: true, failed: true, saved: false },
    ]) {
      const { did, ports: p } = ports(done)
      expect(await saveAsNew(p)).toBe('nothing')
      expect(did).toEqual(['open Summer opening hours', 'save in new-ws', 'discard new-ws'])
    }
  })

  test('into a workspace: saved there and left there; refused or failed, the page stays as typed', async () => {
    const taken = ports({ wrote: true, failed: false, saved: true })
    expect(await saveInto({ key: 'harbour', ...taken.ports })).toBe('moved')
    expect(taken.did).toEqual(['save in harbour', 'move to harbour'])
    const refused = ports({ wrote: true, failed: true, saved: false })
    expect(await saveInto({ key: 'spring', ...refused.ports })).toBe('nothing')
    expect(refused.did).toEqual(['save in spring'])
  })
})

describe('what the bar sends (story 716)', () => {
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

  test('the plain Save marks its writes to Main, and only while it runs', async () => {
    const p = prompt()
    await p.marked({ [DRAFT_IN_MAIN_HEADER]: 'true' }, async () => {
      const save = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
      expect(save.headers.get('Crombolo-Draft-In-Main')).toBe('true')
      const read = p.onRequest(new Request(API))
      expect(read.headers.get('Crombolo-Draft-In-Main')).toBeNull()
    })
    const after = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
    expect(after.headers.get('Crombolo-Draft-In-Main')).toBeNull()
  })

  test('Publish without approval says so, with an administrator’s reason', () => {
    expect(withoutApprovalHeaders(undefined)).toEqual({ 'Crombolo-Without-Approval': 'true' })
    expect(withoutApprovalHeaders('Product recall')).toEqual({
      'Crombolo-Without-Approval': 'true',
      'Crombolo-Without-Approval-Reason': 'Product%20recall',
    })
  })

  test('a save into a workspace says it comes from Main, and whether it was taken', async () => {
    const p = prompt()
    const done = await p.inWorkspace(
      'harbour',
      async () => {
        const save = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
        expect(save.headers.get('Crombolo-Workspace')).toBe('harbour')
        expect(save.headers.get('Crombolo-Saved-From-Main')).toBe('true')
        await p.onResponse(new Response(null, { status: 200 }), save)
      },
      { [SAVED_FROM_MAIN_HEADER]: 'true' },
    )
    expect(done).toEqual({ wrote: true, failed: false, saved: true })
    const refused = await p.inWorkspace('spring', async () => {
      const save = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
      expect(save.headers.get('Crombolo-Saved-From-Main')).toBeNull()
      await p.onResponse(new Response(null, { status: 409 }), save)
    })
    expect(refused).toEqual({ wrote: true, failed: true, saved: false })
  })
})

describe('the manifests (story 716)', () => {
  const apis = {
    condition: 'C',
    save: 'S',
    publish: 'P',
    item: 'I',
    element: 'E',
  }
  const manifests = coveredSaveManifests(apis) as Array<{
    type: string
    alias: string
    overwrites?: string[]
    forWorkspaceActions?: string | string[]
    meta?: { label: string; mode?: string }
    conditions?: Array<{ alias: string; match?: unknown }>
  }>
  const byAlias = (alias: string) => manifests.find((m) => m.alias === alias)

  test('each button takes Umbraco’s place while its condition holds', () => {
    const A = COVERED_SAVE_ACTIONS
    expect(manifests[0]).toMatchObject({ type: 'condition', alias: COVERED_SAVE_CONDITION })
    expect(
      [A.save.split, A.save.menu, A.preview.split, A.preview.menu, A.publish].map((alias) => {
        const m = byAlias(alias)
        return [
          m?.meta?.label,
          m?.meta?.mode,
          m?.overwrites?.[0],
          m?.conditions?.find((c) => c.alias === COVERED_SAVE_CONDITION)?.match,
        ]
      }),
    ).toEqual([
      ['Save', 'split', UMBRACO.save, 'split'],
      ['Save', 'menu', UMBRACO.save, 'menu'],
      ['Save and preview', 'split', UMBRACO.preview, 'split'],
      ['Save and preview', 'menu', UMBRACO.preview, 'menu'],
      ['Publish without approval', 'split', UMBRACO.publish, 'publish'],
    ])
  })

  test('the menus: the two saves on Save and on Save and preview; three on Publish without approval', () => {
    const menuOf = (alias: string) =>
      manifests
        .filter(
          (m) =>
            m.type === 'workspaceActionMenuItem' && [m.forWorkspaceActions].flat().includes(alias),
        )
        .map((m) => m.meta?.label)
    expect(menuOf(COVERED_SAVE_ACTIONS.save.menu)).toEqual([
      'Save as new workspace',
      'Save into workspace',
    ])
    expect(menuOf(COVERED_SAVE_ACTIONS.preview.split)).toEqual([
      'Save as new workspace',
      'Save into workspace',
    ])
    expect(menuOf(COVERED_SAVE_ACTIONS.publish)).toEqual([
      'Schedule publish',
      'Publish with descendants',
      'Unpublish',
    ])
    // Save into workspace only where there is one to offer.
    const into = manifests.find((m) => m.alias === `${COVERED_SAVE_ACTIONS.save.split}.Into`)
    expect(into?.conditions).toEqual([{ alias: COVERED_SAVE_CONDITION, match: 'into' }])
  })
})
