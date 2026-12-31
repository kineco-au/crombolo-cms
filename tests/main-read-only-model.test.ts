/**
 * Story 1114: what a workspace can hold is read only in Main. Which of Umbraco's screens, the
 * buttons that show in a workspace alone or nowhere, the one button each bar has in Main, and
 * what that button asks the server and names a new workspace.
 */
import { describe, expect, test } from 'bun:test'
import {
  registerEditInWorkspace,
  registerMainReadOnly,
} from '../packages/backoffice-host/plugin/main-read-only.js'
import {
  askedFor,
  EDIT_ACTIONS,
  EDIT_WORDS,
  editInNew,
  editInWorkspaceManifests,
  HELD_WORKSPACES,
  IN_WORKSPACE,
  newName,
  PUBLISHES_ONE,
  SAVES,
} from '../packages/backoffice-host/plugin/main-read-only-model.js'
import {
  filesInMain,
  maySave,
  opensReadOnly,
} from '../packages/backoffice-host/plugin/type-tabs.js'

const registry = () => {
  const conditions: Record<string, unknown[]> = {}
  const excluded: string[] = []
  const registered: Array<{ alias: string }> = []
  return {
    conditions,
    excluded,
    registered,
    register: (manifest: { alias: string }) => registered.push(manifest),
    registerMany: (all: Array<{ alias: string }>) => registered.push(...all),
    appendCondition: (alias: string, condition: unknown) => {
      conditions[alias] = [...(conditions[alias] ?? []), condition]
    },
    exclude: (alias: string) => excluded.push(alias),
  }
}

describe('Main read only on Umbraco’s screens (story 1114)', () => {
  test('pages, media, the Library, types and code; not member types, languages or the dictionary', () => {
    expect(HELD_WORKSPACES).toEqual(
      [
        'Document',
        'DocumentBlueprint',
        'Media',
        'Element',
        'DocumentType',
        'MediaType',
        'DataType',
        'Template',
        'PartialView',
        'Script',
        'Stylesheet',
      ].map((name) => `Umb.Workspace.${name}`),
    )
  })

  test('each of their saves shows in a workspace alone, and nothing publishes one item', () => {
    const extensions = registry()
    registerMainReadOnly(extensions)
    for (const alias of SAVES)
      expect(extensions.conditions[alias]).toEqual([{ alias: IN_WORKSPACE, match: true }])
    for (const name of HELD_WORKSPACES.map((alias) => alias.replace('Umb.Workspace.', '')))
      expect(SAVES).toContain(`Umb.WorkspaceAction.${name}.Save`)
    expect(SAVES).toContain('Umb.WorkspaceAction.Document.SaveAndPreview')
    // The plugin's own, which Umbraco's would show again in place of.
    for (const name of ['DocumentType', 'MediaType', 'DataType'])
      expect(SAVES).toContain(`Crombolo.WorkspaceAction.${name}.Save`)
    expect(SAVES.some((alias) => alias.includes('MemberType'))).toBe(false)
    expect(extensions.excluded).toEqual(PUBLISHES_ONE)
    // Story 1118: in Main its place is *Unpublish…*'s.
    expect(extensions.conditions['Umb.EntityAction.Document.Unpublish']).toEqual([
      { alias: IN_WORKSPACE, match: true },
    ])
    // The rule and the condition alone: no button where the person may work in no workspace.
    expect(extensions.registered.map((m) => m.alias)).toEqual([
      IN_WORKSPACE,
      'Crombolo.WorkspaceContext.MainReadOnly',
    ])
  })

  test('each bar holds Edit in workspace in Main, for whoever may change the item', () => {
    const manifests = editInWorkspaceManifests({ element: class {}, api: class {} })
    expect(manifests.map((m) => m.alias)).toEqual(EDIT_ACTIONS)
    expect(manifests).toHaveLength(HELD_WORKSPACES.length)
    for (const [i, manifest] of manifests.entries()) {
      expect(manifest.meta.label).toBe('Edit in workspace')
      expect(manifest.conditions).toContainEqual({ alias: IN_WORKSPACE, match: false })
      expect(manifest.conditions[0]).toEqual({
        alias: 'Umb.Condition.WorkspaceAlias',
        match: HELD_WORKSPACES[i],
      })
    }
    const may = (name: string) =>
      manifests.find((m) => m.alias.includes(`.${name}.`))?.conditions.at(-1)
    expect(may('Document') as object).toEqual({
      alias: 'Umb.Condition.UserPermission.Document',
      allOf: ['Umb.Document.Update'],
    })
    expect(may('Media')).toMatchObject({ allOf: ['Crombolo.Media.Update'] })
    expect(may('Element')).toMatchObject({ allOf: ['Umb.Element.Update'] })
    expect(may('DocumentType')).toEqual({ alias: 'Crombolo.Condition.Type.CanSave' })
    expect(typeof registerEditInWorkspace).toBe('function')
  })

  test('a type’s template and file are read only in Main too, and may still be edited in a workspace', () => {
    const files = { editable: { type: true, template: true, source: false }, template: 'x' }
    const main = filesInMain(files, 'document', false)
    expect(main.editable).toEqual({ type: false, template: false, source: false })
    expect(opensReadOnly(main)).toBe(true)
    expect(maySave(main)).toBe(true)
    const locked = { editable: { type: false, template: false, source: false } }
    expect(maySave(filesInMain(locked, 'document', false))).toBe(false)
    expect(filesInMain(files, 'document', true)).toBe(files)
    // No workspace holds a member type, so Main changes one as before.
    expect(filesInMain(files, 'member', false)).toBe(files)
    expect(filesInMain(null, 'document', false)).toBe(null)
  })
})

describe('Edit in workspace (story 1114)', () => {
  test('asks of a page by its key, one being made by its place, anything else by kind and name', () => {
    expect(askedFor({ kind: 'page', isNew: false, unique: 'k' })).toEqual({ page: 'k' })
    expect(askedFor({ kind: 'page', isNew: true, unique: 'k', type: 't' })).toEqual({
      parent: '',
      type: 't',
      name: '',
    })
    expect(askedFor({ kind: 'types', isNew: false, unique: '%2Fsite%dot%css' })).toEqual({
      kind: 'types',
      item: '%2Fsite%dot%css',
    })
    expect(askedFor({ kind: 'media', isNew: true, unique: 'new' })).toEqual({
      kind: 'media',
      item: '',
    })
  })

  test('a new one is named after the item', () => {
    expect(newName(' About us ')).toBe('About us')
    expect(newName('')).toBe(EDIT_WORDS.create)
    expect(newName(undefined)).toBe('New workspace')
    expect(newName('n'.repeat(300))).toHaveLength(255)
  })

  test('opens under a free name and takes the tab there; a tab that stayed leaves none behind', async () => {
    const did: unknown[] = []
    const deps = {
      named: 'About us',
      open: async (name: string, more: object) => {
        did.push(['open', name, more])
        return { key: 'w1', name: 'About us 2' }
      },
      discard: async (key: string) => did.push(['discard', key]),
    }
    const opened = await editInNew({
      ...deps,
      switchTo: async (key: string) => did.push(['switch', key]),
    })
    expect(opened.name).toBe('About us 2')
    expect(did).toEqual([
      ['open', 'About us', { free: true }],
      ['switch', 'w1'],
    ])
    did.length = 0
    const refused = editInNew({
      ...deps,
      switchTo: async () => {
        throw new Error('Stayed')
      },
    })
    expect(refused).rejects.toThrow('Stayed')
    await refused.catch(() => {})
    expect(did.at(-1)).toEqual(['discard', 'w1'])
  })
})
