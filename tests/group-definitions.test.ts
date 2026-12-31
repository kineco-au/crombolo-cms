/** What a change makes of a user group, decided with no site (story 1255). */
import { describe, expect, test } from 'bun:test'
import type { UserGroupRecord } from '@crombolo/data'
import type { SchemaUserGroup } from '@crombolo/schema'
import {
  type GroupsHere,
  groupsListed,
  groupToChange,
  groupToExport,
  groupToMake,
  groupToRemove,
  placesKept,
} from '@crombolo/server'
import { placedAs } from '../packages/server/src/group-places.ts'

const file = (alias: string, more: Partial<SchemaUserGroup> = {}): SchemaUserGroup => ({
  alias,
  name: alias,
  sections: ['site'],
  permissions: [],
  languages: 'all',
  ...more,
})
const none = { root: false, key: null }
const record = (alias: string): UserGroupRecord => ({
  id: 1,
  key: `key-${alias}`,
  alias,
  name: alias,
  description: null,
  icon: null,
  sections: ['site'],
  languages: [],
  hasAccessToAllLanguages: true,
  sharedFields: true,
  startNodes: { document: none, media: none, element: none, blueprint: none },
  permissions: [],
  granular: [],
  owners: [],
})
const here: GroupsHere = {
  own: [file('reviewers'), file('owned', { owners: ['reviewers'] }), file('alone')],
  database: [
    { group: record('reviewers'), users: 2 },
    { group: record('owned'), users: 1 },
    { group: record('writer'), users: 0 },
    { group: record('admin'), users: 1 },
  ],
}

describe('what a change makes of a user group (story 1255)', () => {
  test('they are listed by alias, with where each is kept', () => {
    expect(groupsListed(here).map((g) => [g.alias, g.source, g.users])).toEqual([
      ['admin', 'back office', 1],
      ['alone', 'site', null],
      ['owned', 'site', 1],
      ['reviewers', 'site', 2],
      ['writer', 'back office', 0],
    ])
  })

  test('each refusal', () => {
    const cases: Array<[string, () => unknown, string, RegExp]> = [
      ['make a taken one', () => groupToMake(here, file('Reviewers')), 'conflict', /already has/],
      ['make one of the back office', () => groupToMake(here, file('writer')), 'conflict', /back/],
      ['make the administrators', () => groupToMake(here, file('admin')), 'refused', /administra/],
      ['export its own', () => groupToExport(here, 'reviewers'), 'conflict', /already one of/],
      ['export nobody', () => groupToExport(here, 'nobody'), 'not_found', /nobody/],
      ['export the administrators', () => groupToExport(here, 'Admin'), 'refused', /administra/],
      ['change the back office’s', () => groupToChange(here, 'writer', {}), 'refused', /back/],
      ['change nobody', () => groupToChange(here, 'nobody', {}), 'not_found', /nobody/],
      [
        'change the administrators',
        () => groupToChange(here, 'admin', {}),
        'refused',
        /administra/,
      ],
      [
        'take a section it has not',
        () => groupToChange(here, 'reviewers', { removeSections: ['media'] }),
        'refused',
        /no section media/,
      ],
      [
        'remove one with people',
        () => groupToRemove(here, 'owned', undefined),
        'refused',
        /1 user/,
      ],
      ['move to nobody', () => groupToRemove(here, 'owned', 'nobody'), 'not_found', /nobody/],
      ['move to itself', () => groupToRemove(here, 'owned', 'Owned'), 'refused', /another group/],
      [
        'remove an owner of another',
        () => groupToRemove(here, 'reviewers', 'writer'),
        'refused',
        /owns "owned"/,
      ],
    ]
    for (const [what, decide, kind, words] of cases) {
      let refusal: { kind?: string; message?: string } = {}
      try {
        decide()
      } catch (error) {
        refusal = error as typeof refusal
      }
      expect(refusal.kind, what).toBe(kind)
      expect(refusal.message, what).toMatch(words)
    }
  })

  test('a change says which fields differ, and what of it the database keeps', () => {
    const changed = groupToChange(
      here,
      'OWNED',
      { name: 'Owned', addSections: ['media'] },
      { content: '/Blog', removeOwners: ['reviewers'] },
    )
    expect(changed.next).toEqual(
      file('owned', { name: 'Owned', sections: ['site', 'media'], owners: [] }),
    )
    expect(changed.changed).toEqual(['name', 'sections', 'owners'])
    expect(changed.database).toEqual({ content: '/Blog' })
    expect(groupToChange(here, 'alone', { name: 'alone' }).changed).toEqual([])
    expect(groupToRemove(here, 'owned', 'WRITER')).toMatchObject({ users: 1, to: 'writer' })
  })

  test('owners, shared fields and blueprints are the file’s only where it names them', () => {
    const place = { content: 'root', sharedFields: true, blueprints: 'none', addOwners: ['writer'] }
    expect(placesKept(file('a'), place)).toEqual({ inFile: {}, database: place })
    expect(
      placesKept(file('a', { owners: [], sharedFields: false, blueprints: 'all' }), place),
    ).toEqual({
      inFile: { sharedFields: true, blueprints: 'none', addOwners: ['writer'] },
      database: { content: 'root' },
    })
  })

  test('places already so are no change', () => {
    const found = { starts: { document: none }, addOwners: [], removeOwners: ['key-x'] }
    expect(placedAs(record('writer'), found).changed).toEqual([])
    expect(
      placedAs(record('writer'), {
        starts: { document: { root: true, key: null } },
        sharedFields: false,
        addOwners: ['key-x', 'key-x'],
        removeOwners: [],
      }),
    ).toMatchObject({
      changed: ['content', 'sharedFields', 'owners'],
      places: { owners: ['key-x'], sharedFields: false },
    })
  })
})
