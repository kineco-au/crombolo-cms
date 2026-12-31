/**
 * Story 650: one set of permissions, directly and at a merge. Each kind of change asks the
 * same thing made directly as it does when a workspace holding it is merged: one table of
 * cases, each tried with and without what it needs, both ways.
 */
import { describe, expect, test } from 'bun:test'
import {
  authorize,
  type ChangeAct,
  type ChangeKind,
  mayChangeArea,
  mayChangeAt,
  type NodeLookup,
  type Principal,
} from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import {
  DocumentPermissions as D,
  DEPRECATED_PERMISSIONS,
  ElementPermissions as E,
  type GroupGrant,
  LISTED_PERMISSION_NAMES,
  MediaPermissions as M,
  PERMISSION_NAMES,
  permissionVerb,
  RemotePermissions,
  SECTION_ALIASES,
  type StartNodes,
  WorkspacePermissions,
} from '@crombolo/core'
import type { Workspace } from '@crombolo/data'
import {
  areaOfFile,
  fileRefusals,
  holdsApplyChanges,
  mayMerge as mayMergeAs,
} from '@crombolo/server'

const everywhere: StartNodes = { root: true, keys: [] }
const group = (defaults: string[]): GroupGrant => ({
  key: 'g',
  alias: 'g',
  defaults,
  granular: new Map(),
})

function person(
  sections: string[],
  verbs: string[] = [],
  start: Partial<Principal['startNodes']> = {},
  more: Partial<Principal> = {},
): Principal {
  return {
    id: 'u',
    userName: 'u',
    name: 'u',
    email: 'u@example.test',
    isAdmin: false,
    languageIsoCode: undefined,
    avatarUrls: [],
    allowedSections: sections.map((s) => SECTION_ALIASES[s as keyof typeof SECTION_ALIASES] ?? s),
    permissions: verbs,
    groupKeys: ['g'],
    hasAccessToAllLanguages: true,
    languages: [],
    startNodes: {
      document: everywhere,
      media: everywhere,
      element: everywhere,
      blueprint: everywhere,
      ...start,
    },
    groups: [group(verbs)],
    ...more,
  }
}

const operations = listOperations(loadSpec())
/** Every node sits under `parent`, so a start place there holds it and one elsewhere does not. */
const chain = (k: string) => ({ chain: ['parent', k], trashed: false })
const nodes: NodeLookup = {
  documents: async (keys) => new Map(keys.map((k) => [k.toLowerCase(), chain(k)])),
  media: async (keys) => new Map(keys.map((k) => [k.toLowerCase(), chain(k)])),
  blueprints: async (keys) => new Map(keys.map((k) => [k.toLowerCase(), chain(k)])),
  elements: async (keys) => new Map(keys.map((k) => [k.toLowerCase(), chain(k)])),
  documentDescendants: async () => [],
  versionDocument: async () => undefined,
}

/** Whether the operation is allowed directly, on `node-1` under `parent`. */
function direct(operationId: string, principal: Principal): Promise<boolean> {
  const operation = operations.find((o) => o.operationId === operationId)
  if (!operation) throw new Error(operationId)
  const path = operation.path.replace('{id}', 'node-1')
  const request = new Request(`http://localhost${path}`, {
    method: operation.method.toUpperCase(),
    headers: { 'content-type': 'application/json' },
    body: operation.method === 'get' ? null : JSON.stringify({ parent: { id: 'parent' } }),
  })
  return authorize(operation, { id: 'node-1' }, request, principal, nodes)
}

/** What a workspace's file asks, and the operation that changes the same thing directly. */
const FILE_CASES: Array<{
  what: string
  file: string
  needs: string[]
  operation?: string
}> = [
  {
    what: 'a page type',
    file: 'components/content-types/page.type.ts',
    needs: ['components'],
    operation: 'PostDocumentType',
  },
  {
    what: 'a data type',
    file: 'components/data-types/picker.type.ts',
    needs: ['components'],
    operation: 'PostDataType',
  },
  {
    what: 'a media type',
    file: 'components/media-types/photo.type.ts',
    needs: ['components'],
    operation: 'PostMediaType',
  },
  {
    what: 'a member type',
    file: 'schema/member-types/member.type.ts',
    needs: ['members'],
    operation: 'PostMemberType',
  },
  {
    what: 'a template',
    file: 'components/content-types/page.tsx',
    needs: ['components'],
    operation: 'PostTemplate',
  },
  {
    what: 'shared code',
    file: 'components/parts/heading.tsx',
    needs: ['components'],
    operation: 'PostPartialView',
  },
  {
    what: 'a stylesheet',
    file: 'stylesheets/site.css',
    needs: ['components'],
    operation: 'PostStylesheet',
  },
  { what: 'a script', file: 'scripts/site.js', needs: ['components'], operation: 'PostScript' },
  {
    what: 'the languages',
    file: 'schema/languages.ts',
    needs: ['translation'],
    operation: 'PostLanguage',
  },
  {
    what: 'the dictionary',
    file: 'content/dictionary.jsonl',
    needs: ['translation'],
    operation: 'PostDictionary',
  },
  { what: 'a form', file: 'components/forms/contact.form.ts', needs: ['components'] },
  {
    what: 'a workflow',
    file: 'components/workflows/review.ts',
    // Story 674: Settings and Code.
    needs: ['settings', 'components'],
  },
  { what: 'a webhook', file: 'schema/webhooks/notify.ts', needs: ['settings'] },
  { what: 'the SEO settings', file: 'settings/seo.jsonl', needs: ['settings'] },
  { what: 'synonyms', file: 'settings/synonyms.jsonl', needs: ['settings'] },
  { what: 'an extension’s settings', file: 'settings/extensions/shop.jsonl', needs: ['settings'] },
  { what: 'hand-made redirects', file: 'content/redirects.jsonl', needs: ['settings'] },
  { what: 'who may see media', file: 'settings/media-access.jsonl', needs: ['media'] },
]

const ADMIN_FILES = [
  'schema/schema.ts',
  'schema/user-groups/editors.ts',
  // Story 657: in any casing, as a disk that ignores case would write it.
  'schema/User-Groups/editors.ts',
]

describe('a file a workspace carries asks what changing it directly does (story 650)', () => {
  for (const c of FILE_CASES)
    test(c.what, async () => {
      const holding = person(['site', ...c.needs])
      expect(fileRefusals(holding, { [c.file]: 'x' })).toEqual([])
      expect(mayChangeArea(holding, areaOfFile(c.file) as never)).toBe(true)
      if (c.operation) expect(await direct(c.operation, holding)).toBe(true)
      for (const missing of c.needs) {
        const lacking = person(['site', ...c.needs.filter((n) => n !== missing)])
        expect(fileRefusals(lacking, { [c.file]: 'x' }), missing).toHaveLength(1)
        if (c.operation) expect(await direct(c.operation, lacking), missing).toBe(false)
      }
    })

  test('the site’s own code is an administrator’s, or whoever’s may install code (story 1220)', () => {
    const files = { 'site/crombolo.config.ts': 'x', 'site/routes/hello.ts': 'x' }
    const every = Object.keys(SECTION_ALIASES)
    expect(fileRefusals(person(every), files)).toEqual([
      'Publishing a change to the site’s own code needs "Install code on this site".',
    ])
    expect(fileRefusals(person(['site'], [RemotePermissions.InstallCode]), files)).toEqual([])
    expect(fileRefusals({ ...person(['site']), isAdmin: true }, files)).toEqual([])
  })

  test('the site’s settings file and user groups are an administrator’s', () => {
    const all = person(Object.keys(SECTION_ALIASES), [RemotePermissions.InstallCode])
    for (const file of ADMIN_FILES) {
      expect(fileRefusals(all, { [file]: 'x' }), file).toHaveLength(1)
      expect(fileRefusals({ ...all, isAdmin: true }, { [file]: 'x' }), file).toEqual([])
    }
  })

  test('a site’s table rows come in with a staged change, and otherwise only with an administrator', () => {
    const rows = { 'data/site/bottlings.jsonl': 'x' }
    const all = person(Object.keys(SECTION_ALIASES))
    expect(fileRefusals(all, rows)).toEqual([
      'Only an administrator publishes a change to the site’s own tables.',
    ])
    expect(fileRefusals(all, rows, true)).toEqual([])
    expect(fileRefusals({ ...all, isAdmin: true }, rows)).toEqual([])
  })

  test('each area is named once, however many of its files change', () => {
    const lacking = person(['site'])
    expect(
      fileRefusals(lacking, {
        'stylesheets/a.css': 'x',
        'stylesheets/b.css': 'x',
        'scripts/a.js': 'x',
      }),
    ).toEqual([
      'You may not change the site’s templates, actions, routes, middleware, stylesheets, scripts or public files.',
    ])
  })
})

/** What each kind's change needs, with the operation making it directly. */
const NODE_CASES: Array<{
  kind: ChangeKind
  sections: string[]
  verbs: string[]
  acts: ChangeAct[]
  operation: string
}> = [
  {
    kind: 'document',
    sections: ['pages'],
    verbs: [D.Update],
    acts: ['update'],
    operation: 'PutDocumentById',
  },
  {
    kind: 'document',
    sections: ['pages'],
    verbs: [D.PublicAccess],
    acts: ['access'],
    operation: 'PutDocumentByIdPublicAccess',
  },
  {
    kind: 'media',
    sections: ['media'],
    verbs: [M.Update],
    acts: ['update'],
    operation: 'PutMediaById',
  },
  {
    kind: 'element',
    sections: ['library'],
    verbs: [E.Update],
    acts: ['update'],
    operation: 'PutElementById',
  },
  {
    kind: 'element',
    sections: ['library'],
    verbs: [E.Create],
    acts: ['create'],
    operation: 'PostElement',
  },
  {
    kind: 'blueprint',
    sections: ['library'],
    verbs: [],
    acts: ['update'],
    operation: 'PutDocumentBlueprintById',
  },
]

const START: Record<ChangeKind, keyof Principal['startNodes']> = {
  document: 'document',
  media: 'media',
  element: 'element',
  blueprint: 'blueprint',
}

describe('a page, media, Library item or blueprint asks what it does directly (story 650)', () => {
  for (const c of NODE_CASES)
    test(`${c.kind}: ${c.acts.join(', ')}`, async () => {
      const at = ['parent', 'node-1']
      const holding = person(c.sections, c.verbs)
      expect(mayChangeAt(holding, c.kind, at, c.acts)).toBe(true)
      expect(await direct(c.operation, holding)).toBe(true)
      for (const missing of c.sections) {
        const lacking = person(
          c.sections.filter((s) => s !== missing),
          c.verbs,
        )
        expect(mayChangeAt(lacking, c.kind, at, c.acts), missing).toBe(false)
        expect(await direct(c.operation, lacking), missing).toBe(false)
      }
      for (const missing of c.verbs) {
        const lacking = person(
          c.sections,
          c.verbs.filter((v) => v !== missing),
        )
        expect(mayChangeAt(lacking, c.kind, at, c.acts), missing).toBe(false)
        expect(await direct(c.operation, lacking), missing).toBe(false)
      }
      // Its own start place: within it, and elsewhere.
      const within = person(c.sections, c.verbs, {
        [START[c.kind]]: { root: false, keys: ['parent'] },
      })
      expect(mayChangeAt(within, c.kind, at, c.acts)).toBe(true)
      expect(await direct(c.operation, within)).toBe(true)
      const elsewhere = person(c.sections, c.verbs, {
        [START[c.kind]]: { root: false, keys: ['other'] },
      })
      expect(mayChangeAt(elsewhere, c.kind, at, c.acts)).toBe(false)
      expect(await direct(c.operation, elsewhere)).toBe(false)
    })

  test('media and the Library are not checked against Content or the pages’ start place', () => {
    const at = ['parent', 'node-1']
    const noPages = { document: { root: false, keys: [] } }
    expect(mayChangeAt(person(['media'], [M.Update], noPages), 'media', at, ['update'])).toBe(true)
    expect(mayChangeAt(person(['library'], [E.Update], noPages), 'element', at, ['update'])).toBe(
      true,
    )
    const pagesOnly = person(['site', 'pages'], Object.values(D))
    expect(mayChangeAt(pagesOnly, 'media', at, ['update'])).toBe(false)
    expect(mayChangeAt(pagesOnly, 'element', at, ['update'])).toBe(false)
  })
})

const workspace = (over: Partial<Workspace> = {}): Workspace =>
  ({
    id: 1,
    key: 'w',
    name: 'Sale',
    ownerKey: 'owner',
    memberKeys: ['member'],
    groupKeys: ['shared-group'],
    personal: false,
    state: 'open',
    stagedChanges: null,
    stagedReadOnly: false,
    visibility: 'editors',
    ...over,
  }) as Workspace

describe('who may merge a workspace (story 650)', () => {
  const mayMerge = (
    w: Workspace,
    principal: Principal,
    mayApply: (principal: Principal) => boolean = holdsApplyChanges,
  ) => mayMergeAs(w, principal, mayApply)
  const as = (id: string, more: Partial<Principal> = {}) =>
    person(['site', 'pages'], [], {}, { id, ...more })

  test('its owner, a member, someone in a group it is shared with, and an administrator', () => {
    expect(mayMerge(workspace(), as('owner'))).toBe(true)
    expect(mayMerge(workspace(), as('member'))).toBe(true)
    expect(mayMerge(workspace(), as('other', { groupKeys: ['shared-group'] }))).toBe(true)
    expect(mayMerge(workspace(), as('admin', { isAdmin: true }))).toBe(true)
  })

  test('not an editor it is only shown to, whatever their groups hold, and not a merged one', () => {
    expect(mayMerge(workspace(), as('other'))).toBe(false)
    const holding = as('other', { permissions: [WorkspacePermissions.Publish] })
    expect(mayMerge(workspace(), holding)).toBe(false)
    expect(mayMerge(workspace({ state: 'merged' }), as('owner'))).toBe(false)
  })

  test('a staged change needs Apply changes as well', () => {
    const staged = workspace({ stagedChanges: [{ key: 'c', name: 'From staging' }] })
    expect(mayMerge(staged, as('owner'))).toBe(false)
    expect(mayMerge(staged, as('owner', { permissions: [RemotePermissions.ApplyChanges] }))).toBe(
      true,
    )
    expect(mayMerge(staged, as('admin', { isAdmin: true }))).toBe(true)
    // As the site says Apply changes is held, by an exchange only where it asks so.
    expect(mayMerge(staged, as('admin', { isAdmin: true }), () => false)).toBe(false)
  })
})

describe('the merge permission is deprecated (story 650)', () => {
  test('still read where a group names it, listed nowhere, and going in 1.0', () => {
    expect(permissionVerb('workspaces:publish')).toEqual({
      ok: true,
      verb: WorkspacePermissions.Publish,
    })
    expect(DEPRECATED_PERMISSIONS.get(WorkspacePermissions.Publish)).toBe('1.0')
    expect(LISTED_PERMISSION_NAMES.some((p) => p.verb === WorkspacePermissions.Publish)).toBe(false)
    expect(PERMISSION_NAMES.find((p) => p.verb === WorkspacePermissions.Publish)?.deprecated).toBe(
      true,
    )
  })

  test('Import members is listed, by the name the group editor gives it', () => {
    expect(LISTED_PERMISSION_NAMES.find((p) => p.verb === RemotePermissions.ImportMembers)).toEqual(
      expect.objectContaining({ name: 'remote:import-members' }),
    )
  })
})
