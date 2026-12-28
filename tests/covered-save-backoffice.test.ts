/**
 * Story 716: a covered page's bottom bar in Main, by its model: which buttons show for whom,
 * the workspaces offered, the two saves (and what a save not taken leaves), the menus, and the
 * headers the plain Save and *Publish without approval* send. Story 720: the same for media,
 * Library items and the types, code and settings a workflow covers by kind. Story 777: Umbraco's own
 * Save and Save and preview hold the two saves where nothing covers the item.
 */
import { describe, expect, test } from 'bun:test'
import {
  SETTINGS_MEDIA_ACCESS_FILE,
  SETTINGS_SEO_FILE,
  SETTINGS_SYNONYMS_FILE,
} from '@crombolo/data'
import {
  coveredPrompt,
  DRAFT_IN_MAIN_HEADER,
  SAVED_FROM_MAIN_HEADER,
  SAVED_ITEM_HEADER,
} from '../packages/backoffice-host/plugin/covered-prompt-model.js'
import {
  askedOf,
  askedOfKind,
  COVERED_KIND_CONDITION,
  COVERED_SAVE_ACTIONS,
  COVERED_SAVE_CONDITION,
  COVERED_SAVE_WORDS,
  coveredKindManifests,
  coveredSaveManifests,
  KIND_BARS,
  kindActions,
  OFFERED_SAVE_ACTIONS,
  openedIn,
  openThereAddress,
  pageAddress,
  SETTINGS_FILES,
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
  ['split', 'menu', 'publish', 'umbraco-publish', 'offered', 'into'].filter((m) => shown(answer, m))

describe('which buttons show (story 716)', () => {
  test('a page nothing covers, or not asked yet, keeps Umbraco’s', () => {
    expect(bar(UNCOVERED)).toEqual(['umbraco-publish'])
    expect(bar(undefined)).toEqual(['umbraco-publish'])
  })

  test('a page nothing covers, where Main can be changed: Umbraco’s, holding the two saves (story 777)', () => {
    const offered = { covered: false, saveInMain: false, publish: 'keep', offered: true }
    expect(bar({ ...offered, into: true })).toEqual(['umbraco-publish', 'offered', 'into'])
    expect(bar({ ...offered, into: false })).toEqual(['umbraco-publish', 'offered'])
    expect(bar({ ...offered, offered: false, into: true })).toEqual(['umbraco-publish'])
  })

  test('an editor: Save only opens its menu, and no publish button', () => {
    const editor = { covered: true, saveInMain: false, publish: 'none', into: false }
    expect(bar(editor)).toEqual(['menu'])
    expect(bar({ ...editor, into: true })).toEqual(['menu', 'into'])
  })

  test('a publisher every workflow lets skip it: Publish without approval in Save and publish’s place', () => {
    expect(bar({ covered: true, saveInMain: false, publish: 'skip', into: false })).toEqual([
      'menu',
      'publish',
    ])
  })

  test('an administrator: a plain Save as well, and Publish without approval', () => {
    expect(bar({ covered: true, saveInMain: true, publish: 'reason', into: true })).toEqual([
      'split',
      'publish',
      'into',
    ])
  })

  test('where Main takes changes only from a workspace, Save is the menu and the publish button is as before', () => {
    expect(bar({ covered: true, saveInMain: false, publish: 'keep', into: false })).toEqual([
      'menu',
      'umbraco-publish',
    ])
  })

  test('somebody who may not save keeps Publish unless no publish is theirs (story 993)', () => {
    const covered = { covered: true, saveInMain: false, into: false }
    expect(shown(UNCOVERED, 'publish-alone')).toBe(true)
    expect(shown({ ...covered, publish: 'skip' }, 'publish-alone')).toBe(true)
    expect(shown({ ...covered, publish: 'none' }, 'publish-alone')).toBe(false)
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
    const address = openThereAddress(pageAddress('https://site.test/crombolo/', 'page-key'), SPRING)
    expect(address).toStartWith(
      'https://site.test/crombolo/section/content/workspace/document/edit/page-key?',
    )
    expect(openedIn(address)).toEqual({
      workspace: { key: 'spring', name: 'Spring campaign' },
      href: 'https://site.test/crombolo/section/content/workspace/document/edit/page-key',
    })
    expect(openedIn('https://site.test/crombolo/section/content')).toBeUndefined()
    // An item of a kind opens at its own address.
    const media = 'https://site.test/crombolo/section/media/workspace/media/edit/m/view/info'
    expect(openedIn(openThereAddress(media, SPRING))).toEqual({
      workspace: { key: 'spring', name: 'Spring campaign' },
      href: media,
    })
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
    // An upload and a validation the server takes are not the save (story 777).
    const checked = await p.inWorkspace('spring', async () => {
      const at = (path: string) =>
        new Request(`http://site.test/admin/management/api/v1/${path}`, { method: 'POST' })
      for (const path of ['temporary-file', 'document/validate', 'document/abc/validate']) {
        const request = p.onRequest(at(path))
        expect(request.headers.get('Crombolo-Workspace')).toBe('spring')
        await p.onResponse(new Response(null, { status: 200 }), request)
      }
    })
    expect(checked).toEqual({ wrote: false, failed: false, saved: false })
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

describe('the two saves on Umbraco’s own buttons (story 777)', () => {
  type Manifest = {
    type: string
    alias: string
    weight: number
    overwrites?: string[]
    forWorkspaceActions?: string | string[]
    meta: { label: string; does?: string; preview?: boolean; inner?: string }
    conditions: Array<{ alias: string; match?: string; kind?: string }>
  }
  const on = (manifests: unknown[], alias: string) =>
    (manifests as Manifest[])
      .filter(
        (m) =>
          m.type === 'workspaceActionMenuItem' && [m.forWorkspaceActions].flat().includes(alias),
      )
      .map((m) => [m.meta.label, m.conditions.map((c) => c.match).join()])
  const TWO = [
    ['Save as new workspace', 'offered'],
    ['Save into workspace', 'into'],
  ]

  test('a page’s Save and Save and preview hold them; Save and publish holds none of them', () => {
    const manifests = coveredSaveManifests({})
    expect(on(manifests, UMBRACO.save)).toEqual(TWO)
    expect(on(manifests, UMBRACO.preview)).toEqual(TWO)
    expect(on(manifests, UMBRACO.publish)).toEqual([])
    const items = manifests as Manifest[]
    expect(
      items.filter((m) => m.alias.startsWith(OFFERED_SAVE_ACTIONS.preview)).map((m) => m.meta),
    ).toMatchObject([{ preview: true }, { preview: true }])
    // Nothing takes the place of Umbraco's button on an item nothing covers.
    expect(
      items.some(
        (m) => m.type === 'workspaceAction' && m.conditions.some((c) => c.match === 'offered'),
      ),
    ).toBe(false)
  })

  test('media, Library items and every type and file hold them on the Save that shows', () => {
    const manifests = coveredKindManifests({})
    for (const kind of KIND_BARS)
      for (const save of [kind.inner, ...('also' in kind ? [kind.also as string] : [])])
        expect([save, on(manifests, save)]).toEqual([save, TWO])
    expect(on(manifests, 'Umb.WorkspaceAction.Element.SaveAndPublish')).toEqual([])
  })
})

describe('items of a kind (story 720)', () => {
  const kindBar = (answer: unknown) =>
    ['split', 'menu', 'publish', 'umbraco-publish', 'into', 'without'].filter((m) =>
      shown(answer, m),
    )
  const media = { covered: true, saveInMain: false, publish: 'keep', into: false }

  test('an editor: Save only opens its two saves', () => {
    expect(kindBar({ ...media, withoutApproval: false })).toEqual(['menu', 'umbraco-publish'])
    expect(kindBar({ ...media, withoutApproval: false, into: true })).toEqual([
      'menu',
      'umbraco-publish',
      'into',
    ])
  })

  test('an administrator on media, types and code or settings: Save without approval too, never a plain Save', () => {
    expect(kindBar({ ...media, withoutApproval: true })).toEqual([
      'menu',
      'umbraco-publish',
      'without',
    ])
  })

  test('an administrator on a Library item: a plain Save, and Publish without approval', () => {
    expect(
      kindBar({ covered: true, saveInMain: true, withoutApproval: false, publish: 'reason' }),
    ).toEqual(['split', 'publish'])
    expect(
      kindBar({ covered: true, saveInMain: false, withoutApproval: false, publish: 'none' }),
    ).toEqual(['menu'])
  })

  test('nothing covers it: the bar is as it was', () => {
    expect(kindBar(UNCOVERED)).toEqual(['umbraco-publish'])
  })

  test('the server is asked of the kind, and of the item by its tree’s name', () => {
    expect(askedOfKind('media')).toEqual({ kind: 'media', item: '' })
    expect(askedOfKind('types', '%2Fsite%dot%css')).toEqual({
      kind: 'types',
      item: '%2Fsite%dot%css',
    })
    expect(COVERED_SAVE_WORDS.already('Spring', 'item')).toBe('Spring already changes this item.')
  })

  const manifests = coveredKindManifests({
    kindCondition: 'K',
    save: 'S',
    publish: 'P',
    item: 'I',
    element: 'E',
  }) as Array<{
    type: string
    alias: string
    overwrites?: string[]
    forWorkspaceActions?: string | string[]
    meta?: { label: string; mode?: string; inner?: string; kind?: string; does?: string }
    conditions?: Array<{ alias: string; match?: unknown; kind?: string; allOf?: string[] }>
  }>

  test('each bar takes the place of its workspace’s Save, the plugin’s own where it has one', () => {
    expect(manifests[0]).toMatchObject({ type: 'condition', alias: COVERED_KIND_CONDITION })
    const of = (name: string) => KIND_BARS.find((b) => b.name === name) as (typeof KIND_BARS)[0]
    const menu = (name: string) => manifests.find((m) => m.alias === kindActions(of(name)).menu)
    expect(menu('Media')?.overwrites).toEqual(['Umb.WorkspaceAction.Media.Save'])
    expect(menu('DocumentType')?.overwrites).toEqual([
      'Crombolo.WorkspaceAction.DocumentType.Save',
      'Umb.WorkspaceAction.DocumentType.Save',
    ])
    expect(menu('DocumentType')?.meta?.inner).toBe('Crombolo.WorkspaceAction.DocumentType.Save')
    expect(menu('Stylesheet')?.overwrites).toEqual(['Umb.WorkspaceAction.Stylesheet.Save'])
    expect(
      KIND_BARS.map((b) => [b.kind, b.workspace]).filter(([kind]) => kind !== 'types'),
    ).toEqual([
      ['media', 'Umb.Workspace.Media'],
      ['library', 'Umb.Workspace.Element'],
    ])
    expect(menu('Media')?.conditions).toContainEqual({
      alias: 'Umb.Condition.UserPermission.Fallback',
      allOf: ['Crombolo.Media.Update'],
    })
  })

  test('the menu: the two saves and Save without approval; a Library item’s publish too', () => {
    const menuOf = (alias: string) =>
      manifests
        .filter(
          (m) =>
            m.type === 'workspaceActionMenuItem' && [m.forWorkspaceActions].flat().includes(alias),
        )
        .map((m) => [m.meta?.label, m.conditions?.[0]?.match ?? null])
    const media = kindActions(KIND_BARS[0] as (typeof KIND_BARS)[0])
    expect(menuOf(media.menu)).toEqual([
      ['Save as new workspace', null],
      ['Save into workspace', 'into'],
      ['Save without approval', 'without'],
    ])
    const library = kindActions(KIND_BARS[1] as (typeof KIND_BARS)[0])
    expect(manifests.find((m) => m.alias === library.publish)?.overwrites).toEqual([
      'Umb.WorkspaceAction.Element.SaveAndPublish',
    ])
    expect(menuOf(library.publish).map(([label]) => label)).toEqual([
      'Schedule publish',
      'Unpublish',
    ])
    expect(manifests.some((m) => m.alias === media.publish)).toBe(false)
  })

  test('each settings screen names its setting by the file a workspace keeps it in', () => {
    expect(SETTINGS_FILES).toEqual({
      seo: SETTINGS_SEO_FILE,
      mediaAccess: SETTINGS_MEDIA_ACCESS_FILE,
      synonyms: SETTINGS_SYNONYMS_FILE,
    })
  })

  test('a save into a workspace names the item on its first write alone, past an upload', async () => {
    const p = coveredPrompt({
      ask: async () => undefined,
      open: async () => ({ key: 'x' }),
      send: async () => new Response(null),
      switchTo: async () => {},
      chosen: () => null,
      settle: async () => {},
    })
    const base = 'http://site.test/admin/management/api/v1'
    await p.inWorkspace(
      'harbour',
      async () => {
        const upload = p.onRequest(new Request(`${base}/temporary-file`, { method: 'POST' }))
        expect(upload.headers.get(SAVED_ITEM_HEADER)).toBeNull()
        const first = p.onRequest(new Request(`${base}/document-type/t`, { method: 'PUT' }))
        expect(first.headers.get('Crombolo-Saved-Item')).toBe('t')
        expect(first.headers.get('Crombolo-Saved-From-Main')).toBe('true')
        const second = p.onRequest(new Request(`${base}/template/t`, { method: 'PUT' }))
        expect(second.headers.get('Crombolo-Saved-Item')).toBeNull()
        expect(second.headers.get('Crombolo-Workspace')).toBe('harbour')
      },
      { [SAVED_FROM_MAIN_HEADER]: 'true', [SAVED_ITEM_HEADER]: 't' },
    )
  })
})
