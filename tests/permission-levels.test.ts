/**
 * Story 338: a user group is set up in levels, and the verbs story 338 took out
 * are rewritten wherever they were stored.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  KNOWN_PERMISSIONS,
  kindVerbs,
  levelOfVerbs,
  levelsOf,
  levelVerbs,
  type PermissionKind,
  PRUNED_PERMISSIONS,
  RemotePermissions,
  WorkspacePermissions,
  withLevel,
  withoutPrunedPermissions,
} from '@crombolo/core'
import { type Db, prunedPermissionsMigration } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import {
  AREAS,
  exceptionSentence,
  exceptionSummary,
  formEntriesOf,
  KIND_AREA,
  KIND_LABEL,
  LEVELS,
  levelOf,
  libraryFollowsPages,
  needsContent,
  OWNED_VERBS,
  SYSTEM_GROUPS,
  shownLevel,
  systemGroupNote,
  TRANSFER,
  withLevel as wordsWithLevel,
} from '../packages/backoffice-host/plugin/group-editor-words.js'
import { keptFields } from '../packages/backoffice-host/plugin/sensitive-fields-model.js'
import { migratedDb } from './support/db.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const KINDS: PermissionKind[] = ['pages', 'library', 'media', 'forms']

describe('levels', () => {
  test('each level reads back as itself, and each adds to the one before', () => {
    for (const kind of KINDS) {
      let before: string[] = []
      for (const level of levelsOf(kind)) {
        const verbs = levelVerbs(kind, level)
        expect([kind, level, levelOfVerbs(kind, verbs)]).toEqual([kind, level, level])
        expect(before.every((verb) => verbs.includes(verb))).toBe(true)
        before = verbs
      }
    }
  })

  test('any other set is custom, and other kinds are left alone', () => {
    expect(levelOfVerbs('pages', [D.Read, D.Delete])).toBe('custom')
    const mixed = [...levelVerbs('pages', 'full'), ...levelVerbs('media', 'see'), 'Acme.Thing']
    const narrowed = withLevel(mixed, 'pages', 'see')
    expect(levelOfVerbs('pages', narrowed)).toBe('see')
    expect(levelOfVerbs('media', narrowed)).toBe('see')
    expect(narrowed).toContain('Acme.Thing')
  })

  test('only Full control deletes, protects, sets hostnames or changes permissions', () => {
    const publish = levelVerbs('pages', 'publish')
    for (const verb of [D.Delete, D.PublicAccess, D.CultureAndHostnames, D.Permissions])
      expect([verb, publish.includes(verb), levelVerbs('pages', 'full').includes(verb)]).toEqual([
        verb,
        false,
        true,
      ])
  })

  test('every verb a level names is a verb a group can hold', () => {
    for (const kind of KINDS)
      for (const verb of kindVerbs(kind))
        expect([verb, KNOWN_PERMISSIONS.has(verb)]).toEqual([verb, true])
  })

  test('the editor offers exactly the levels the server defines', () => {
    for (const kind of KINDS) {
      expect(LEVELS[kind].map((level: { id: string }) => level.id)).toEqual([...levelsOf(kind)])
      for (const level of LEVELS[kind] as { id: string; verbs: string[] }[])
        expect([kind, level.id, [...level.verbs].sort()]).toEqual([
          kind,
          level.id,
          levelVerbs(kind, level.id as never).sort(),
        ])
      for (const verb of kindVerbs(kind)) expect(OWNED_VERBS.has(verb)).toBe(true)
    }
    const verbs = wordsWithLevel([], 'pages', 'edit')
    expect(levelOf('pages', verbs)).toBe('edit')
  })

  test('the Library follows Pages when it holds the same level', () => {
    const both = wordsWithLevel(wordsWithLevel([], 'pages', 'publish'), 'library', 'publish')
    expect(libraryFollowsPages(both)).toBe(true)
    expect(libraryFollowsPages(wordsWithLevel(both, 'library', 'see'))).toBe(false)
  })
})

describe('the words', () => {
  test('an exception says where, and what is different there', () => {
    const defaults = levelVerbs('pages', 'publish')
    expect(
      exceptionSentence({ kind: 'pages', name: 'Press releases', verbs: [D.Read] }, defaults),
    ).toEqual({
      where: 'Press releases',
      whereNote: 'and everything below it',
      what: 'Pages: See, instead of Edit and publish',
    })
    expect(
      exceptionSentence(
        { kind: 'field', typeName: 'Product', fieldName: 'Price', verbs: [] },
        defaults,
      ).what,
    ).toBe("Can see it but can't change it")
    expect(exceptionSummary('Editors', 'pages', 'News', 'see')).toBe(
      'Editors will see, but not change, pages under News.',
    )
  })
})

describe('the places under Site (story 385)', () => {
  const area = (label: string) => AREAS.find((a) => a.label === label) as (typeof AREAS)[number]

  test('each is listed under Site, Settings among the site-wide areas', () => {
    expect(AREAS.filter((a) => a.under === 'Umb.Section.Content').map((a) => a.label)).toEqual([
      'Pages',
      'Media',
      'Library',
      'Translation',
      'Code',
    ])
    expect(area('Settings').under).toBeUndefined()
    // Story 854: no Types and forms, no Approvals, and no heading; Form entries is a switch.
    for (const gone of ['Types and forms', 'Approvals']) expect(area(gone)).toBeUndefined()
    expect(AREAS.some((a) => 'heading' in a)).toBe(false)
    expect(area('Form entries')).toMatchObject({ kind: 'forms' })
  })

  test('a place held without Content is flagged; with Content, or not held, it is not', () => {
    expect(needsContent(area('Media'), ['Umb.Section.Media'])).toBe(
      'Media is under Content, so the group needs Content too.',
    )
    expect(
      needsContent(area('Media'), ['Umb.Section.Content', 'Umb.Section.Media']),
    ).toBeUndefined()
    expect(needsContent(area('Media'), ['Umb.Section.Settings'])).toBeUndefined()
    expect(needsContent(area('Settings'), ['Umb.Section.Settings'])).toBeUndefined()
    expect(needsContent(area('Users'), ['Umb.Section.Users'])).toBe(
      'Users is in Settings, so the group needs Settings too.',
    )
  })
})

describe('form entries (story 542)', () => {
  test('are read or reviewed, and designing a form is no level of theirs', () => {
    expect(
      LEVELS.forms.map((level: { id: string; label: string }) => [level.id, level.label]),
    ).toEqual([
      ['none', 'None'],
      ['see', 'Read'],
      ['sensitive', 'See sensitive answers'],
      ['manage', 'Approve, reject and delete'],
    ])
    expect(levelVerbs('forms', 'see')).toEqual(['Crombolo.FormEntry.Read'])
    expect(levelVerbs('forms', 'manage').sort()).toEqual([
      'Crombolo.FormEntry.Manage',
      'Crombolo.FormEntry.Read',
      'Crombolo.FormEntry.Sensitive',
    ])
    expect(KIND_LABEL.forms).toBe('Form entries')
    expect('forms' in KIND_AREA).toBe(false)
    expect(AREAS.some((a) => a.section === 'Crombolo.Section.Forms')).toBe(false)
  })

  test('approving needs seeing sensitive answers, and both need the switch (854)', () => {
    const [read, manage, sensitive] = [
      'Crombolo.FormEntry.Read',
      'Crombolo.FormEntry.Manage',
      'Crombolo.FormEntry.Sensitive',
    ]
    const shown = (...verbs: string[]) => formEntriesOf(verbs, 'mine')
    expect(shown()).toEqual({ on: false, sensitive: false, review: false })
    expect(shown(read)).toEqual({ on: true, sensitive: false, review: false })
    expect(shown(read, manage)).toEqual({ on: true, sensitive: false, review: false })
    expect(shown(read, sensitive)).toEqual({ on: true, sensitive: true, review: false })
    expect(shown(read, sensitive, manage)).toEqual({ on: true, sensitive: true, review: true })
    expect(shown(sensitive, manage)).toEqual({ on: false, sensitive: false, review: false })
    expect(formEntriesOf([], 'admin')).toEqual({ on: true, sensitive: true, review: true })
    // Unticking the first unticks the second; switching off takes all three away.
    const all = [read, manage, sensitive, 'Umb.Document.Read']
    expect(wordsWithLevel(all, 'forms', 'see').sort()).toEqual([read, 'Umb.Document.Read'].sort())
    expect(wordsWithLevel(all, 'forms', 'none')).toEqual(['Umb.Document.Read'])
  })

  test('the verbs for seeing and designing forms are dropped wherever they are stored', () => {
    expect(PRUNED_PERMISSIONS['Crombolo.Form.Read']).toBeNull()
    expect(PRUNED_PERMISSIONS['Crombolo.Form.Manage']).toBeNull()
    expect(
      withoutPrunedPermissions([
        'Crombolo.Form.Read',
        'Crombolo.Form.Manage',
        'Crombolo.FormEntry.Read',
      ]),
    ).toEqual(['Crombolo.FormEntry.Read'])
  })
})

describe('built-in groups', () => {
  test('Administrators show the top level of every kind, whatever they hold', () => {
    expect(shownLevel('pages', ['Umb.Document.Read'], 'admin')).toBe('full')
    expect(shownLevel('media', [], 'admin')).toBe('edit')
    expect(shownLevel('forms', [], 'admin')).toBe('manage')
    expect(shownLevel('pages', ['Umb.Document.Read'], 'editor')).toBe('see')
  })

  test('their permissions are shown but never changed, and say why', () => {
    expect([...SYSTEM_GROUPS].sort()).toEqual(['admin', 'sensitiveData', 'translator'])
    expect(systemGroupNote('admin')).toBe('This is a system group - settings are locked')
    expect(systemGroupNote('translator')).toContain('built-in groups')
  })
})

describe('pruned verbs (story 338)', () => {
  test('each is replaced or dropped, never left', () => {
    const before = [...Object.keys(PRUNED_PERMISSIONS), E.Read]
    const after = withoutPrunedPermissions(before)
    for (const verb of Object.keys(PRUNED_PERMISSIONS)) expect(after).not.toContain(verb)
    expect(after.sort()).toEqual([D.Create, E.Create, E.Delete, E.Move, E.Read, E.Update].sort())
    for (const verb of Object.keys(PRUNED_PERMISSIONS))
      expect(KNOWN_PERMISSIONS.has(verb)).toBe(false)
  })

  test('a group file naming one loads with its replacement', () => {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-pruned-'))
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'schema/user-groups/old.ts': `import { userGroup } from '@crombolo/crombolo/schema'

export const old = userGroup({
  name: 'Old',
  permissions: [
    'Umb.Document.Read',
    'Umb.Document.Notifications',
    'Umb.ElementContainer.Read',
    'Umb.Document.CreateBlueprint',
  ],
})
`,
    })
    const loaded = loadSchemaDirectory(join(root, 'schema'))
    rmSync(root, { recursive: true, force: true })
    expect(loaded.problems).toEqual([])
    const group = loaded.set.userGroups?.[0]
    expect(group?.permissions.sort()).toEqual([D.Create, D.Read, E.Read].sort())
  })
})

describe('migration 075 rewrites what groups hold', () => {
  const dbs: Db[] = []
  afterEach(async () => {
    while (dbs.length > 0) await dbs.pop()?.close()
  })

  test('defaults and per-page sets are rewritten, and a set left empty denies rather than widens', async () => {
    const db = await migratedDb()
    dbs.push(db)
    const group = crypto.randomUUID()
    const now = new Date().toISOString()
    await db.q
      .insertInto('user_group')
      .values({
        key: group,
        alias: 'pruned',
        name: 'Pruned',
        has_access_to_all_languages: db.dialect.boolValue(true) as boolean,
        create_date: now,
        update_date: now,
      } as never)
      .execute()
    for (const permission of [
      'Umb.Document.Read',
      'Umb.Document.Notifications',
      'Umb.ElementContainer.Update',
      'Umb.Element.Update',
    ])
      await db.q
        .insertInto('user_group_permission')
        .values({ user_group_key: group, permission })
        .execute()
    const page = crypto.randomUUID()
    const field = crypto.randomUUID()
    const granular = [
      { unique_id: page, context: 'Document', permission: 'Umb.Document.Notifications' },
      { unique_id: page, context: 'Document', permission: 'Umb.Document.CreateBlueprint' },
      {
        unique_id: field,
        context: 'DocumentTypeProperty',
        permission: 'Umb.Document.PropertyValue.Read',
      },
    ]
    for (const row of granular)
      await db.q
        .insertInto('user_group_granular_permission')
        .values({ user_group_key: group, ...row })
        .execute()

    await prunedPermissionsMigration.up(db)

    const defaults = await db.q
      .selectFrom('user_group_permission')
      .select('permission')
      .where('user_group_key', '=', group)
      .execute()
    expect(defaults.map((r) => r.permission).sort()).toEqual([
      'Umb.Document.Read',
      'Umb.Element.Update',
    ])
    const rows = await db.q
      .selectFrom('user_group_granular_permission')
      .select(['unique_id', 'permission'])
      .where('user_group_key', '=', group)
      .execute()
    const of = (id: string) => rows.filter((r) => r.unique_id === id).map((r) => r.permission)
    expect(of(page)).toEqual(['Umb.Document.Create'])
    // A field that only held Read is now an explicit "nothing", not a fall back to the defaults
    expect(of(field)).toEqual([''])
  })
})

describe('Data Transfer (story 650)', () => {
  test('Import members is offered under Members, and the merge permission nowhere', () => {
    const entry = TRANSFER.find((t) => t.verb === RemotePermissions.ImportMembers)
    expect(entry).toMatchObject({
      group: 'Members',
      label: 'Import members to this site',
      line: 'A members file: adds and changes the people who sign in to the site, their passwords included.',
    })
    expect(OWNED_VERBS.has(RemotePermissions.ImportMembers)).toBe(true)
    expect(TRANSFER.some((t) => t.verb === WorkspacePermissions.Publish)).toBe(false)
    expect(OWNED_VERBS.has(WorkspacePermissions.Publish)).toBe(false)
  })
})

describe('a member type’s fields kept from someone (story 854)', () => {
  const saved = {
    properties: [{ unique: 'name' }, { unique: 'tax', isSensitive: true }],
  }
  test('are those saved as sensitive, to anyone outside the group, once both are known', () => {
    expect([...keptFields(saved, { hasAccessToSensitiveData: false })]).toEqual(['tax'])
    expect([...keptFields(saved, {})]).toEqual(['tax'])
    expect(keptFields(saved, { hasAccessToSensitiveData: true }).size).toBe(0)
    expect(keptFields(saved, undefined).size).toBe(0)
    expect(keptFields(undefined, {}).size).toBe(0)
  })
})
