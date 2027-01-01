/** Story 1256: what an edit of a site's definitions may hold, by who makes it, and whether it goes ahead. */
import { describe, expect, test } from 'bun:test'
import type { SchemaWorkflow } from '@crombolo/core'
import type { AnswersLost, LanguageModel } from '@crombolo/data'
import {
  type EditFound,
  editDecided,
  editProblem,
  languageAsked,
  type SchemaEdit,
  type SchemaEditBy,
  setByCode,
  workflowsChanged,
} from '@crombolo/server'
import { isDefinition } from '../packages/cli/src/support/definitions-there.ts'

const MEMBER = 'member-types/customer.type.ts'
const WORKFLOW = 'components/workflows/news.ts'

describe('what an edit may hold', () => {
  const cases: Array<[SchemaEditBy, string, string | null, number | undefined]> = [
    ['schema', MEMBER, 'x', undefined],
    ['schema', WORKFLOW, 'x', 400],
    ['schema', 'user-groups/editors.ts', 'x', undefined],
    ['administrator', MEMBER, 'x', undefined],
    ['administrator', MEMBER, null, undefined],
    ['administrator', WORKFLOW, 'x', undefined],
    ['administrator', 'components/workflows/legal/news.ts', null, undefined],
    ['administrator', 'components/workflows/../content-types/a.type.ts', 'x', 400],
    ['administrator', 'components/content-types/a.type.ts', 'x', 400],
    ['administrator', 'user-groups/editors.ts', 'x', 400],
    ['administrator', 'schema.ts', null, 400],
    ['host', MEMBER, 'x', undefined],
    ['host', WORKFLOW, 'x', 400],
    ['host', 'user-groups/editors.ts', 'x', 400],
    ['host', 'languages.ts', 'x', 400],
  ]
  for (const [by, path, text, status] of cases)
    test(`${by}: ${path} ${text === null ? 'removed' : 'written'} is ${status ?? 'taken'}`, () => {
      expect(editProblem({ edits: { [path]: text } }, by)?.status).toBe(status)
    })
})

describe('whether an edit goes ahead', () => {
  const lost = (field: string | null, members: number): AnswersLost => ({
    id: `customer${field ? `.${field}` : ''}:${members}`,
    type: 'customer',
    typeName: 'Customer',
    field,
    fieldName: field,
    fieldType: field && 'Textstring',
    members,
  })
  const inUse = {
    kind: 'blocking' as const,
    code: 'type-removed-with-content',
    message: 'in use',
    subjectType: 'member-type' as const,
    subjectName: 'customer',
  }
  const none: EditFound = { problems: [], findings: [], answers: [], unknown: [] }
  type Asked = Pick<SchemaEdit, 'accept' | 'retire' | 'check'>
  const cases: Array<[string, Asked, Partial<EditFound>, string | boolean]> = [
    ['nothing found', {}, {}, false],
    ['a problem', {}, { problems: ['bad'] }, 'problems'],
    ['a group the site lacks', {}, { unknown: ['legal'] }, 'unknown-group'],
    ['answers nobody accepted', {}, { answers: [lost('city', 2)] }, 'loses-answers'],
    ['answers accepted', { accept: ['customer.city:2'] }, { answers: [lost('city', 2)] }, false],
    ['answers, only checked', { check: true }, { answers: [lost('city', 2)] }, false],
    ['a type in use', {}, { findings: [inUse], answers: [lost(null, 3)] }, 'removed-with-content'],
    ['the same, retired', { retire: true }, { findings: [inUse], answers: [lost(null, 3)] }, true],
    [
      'the same, accepted',
      { accept: ['customer:3'] },
      { findings: [inUse], answers: [lost(null, 3)] },
      true,
    ],
    [
      'the same, with more members by now',
      { accept: ['customer:2'] },
      { findings: [inUse], answers: [lost(null, 3)] },
      'removed-with-content',
    ],
    [
      'another kind of type in use',
      { accept: ['customer:3'] },
      { findings: [{ ...inUse, subjectType: 'document-type' }] },
      'removed-with-content',
    ],
    [
      'something else that stops it',
      { retire: true },
      { findings: [{ kind: 'blocking', code: 'other', message: 'no' }] },
      'blocked',
    ],
  ]
  for (const [what, asked, found, is] of cases)
    test(`${what}: ${typeof is === 'string' ? `refused, ${is}` : 'goes ahead'}`, () => {
      const decided = editDecided(asked, { ...none, ...found })
      expect('ok' in decided ? decided.code : decided.retire).toBe(is)
    })
})

test('the workflows an edit writes and removes are told by their keys', () => {
  const one = (alias: string, name = alias, key?: string) =>
    ({ alias, name, stages: [], ...(key ? { key } : {}) }) as unknown as SchemaWorkflow
  const said = (before: SchemaWorkflow[], after: SchemaWorkflow[]) => {
    const { written, gone } = workflowsChanged(before, after)
    return [written.map((w) => w.alias), gone.map((w) => w.alias)]
  }
  expect(said([one('a')], [one('a')])).toEqual([[], []])
  expect(said([one('a')], [one('a', 'A'), one('b')])).toEqual([['a', 'b'], []])
  expect(said([one('a'), one('b')], [one('b')])).toEqual([[], ['a']])
  expect(said([one('a', 'a', 'K')], [one('b', 'a', 'k')])).toEqual([['b'], []])
})

test('a language is added, changed or refused by what the site has', () => {
  const language = (isoCode: string, more: Partial<LanguageModel> = {}): LanguageModel => ({
    isoCode,
    cultureName: isoCode,
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
    ...more,
  })
  const all = [
    language('en-US', { isDefault: true }),
    language('fr-FR', { fallbackIsoCode: 'en-US' }),
    language('fr-CA', { fallbackIsoCode: 'fr-FR' }),
  ]
  const asked = (input: Parameters<typeof languageAsked>[1]) => {
    const said = languageAsked(all, input)
    return 'problem' in said ? 'refused' : said.changed
  }
  expect(asked({ isoCode: 'de-DE' })).toBe(true)
  expect(asked({ isoCode: 'FR-fr' })).toBe(false)
  expect(asked({ isoCode: 'fr-FR', fallback: 'en-US' })).toBe(false)
  expect(asked({ isoCode: 'fr-FR', fallback: null })).toBe(true)
  expect(asked({ isoCode: 'fr-FR', fallback: 'fr-CA' })).toBe('refused')
  expect(asked({ isoCode: 'de-DE', fallback: 'it-IT' })).toBe('refused')
  expect(asked({ isoCode: 'fr-FR', default: true })).toBe(true)
  expect(asked({ isoCode: 'en-US', default: false })).toBe('refused')
  expect(asked({ isoCode: '' })).toBe('refused')
  expect(asked({ isoCode: 'not a code' })).toBe('refused')
})

test('nothing but a definition of a hosted site is written here', () => {
  for (const [key, is] of [
    ['schema/schema.ts', true],
    ['schema/member-types/customer.type.ts', true],
    ['components/workflows/legal/news.ts', true],
    ['crombolo.config.ts', false],
    ['.env', false],
    ['schema', false],
    ['schema/../crombolo.config.ts', false],
    ['schema/.hidden.ts', false],
    ['components\\..\\..\\a.ts', false],
    ['/etc/a.ts', false],
  ] as const)
    expect(isDefinition(key), key).toBe(is)
})

describe('what an edit is told where the site’s code alone sets these', () => {
  const GROUP = 'user-groups/editors.ts'
  const DEPLOY = "This site's schema changes only with a deploy, so it can't be changed here."
  const set = (what: string, folders: string) =>
    `${what} can't be changed here, as this site's code sets them. Change them in ${folders} then restart the server.`

  test.each([
    ['a workflow', [WORKFLOW], set('Workflows', 'components/workflows/')],
    ['a member type', [MEMBER], set('Member types', 'schema/member-types/')],
    ['a user group', [GROUP], set('User groups', 'schema/user-groups/')],
    [
      'two kinds',
      [MEMBER, WORKFLOW],
      set('Workflows and member types', 'components/workflows/ and schema/member-types/'),
    ],
    ['any other file with one', [GROUP, 'languages.ts'], DEPLOY],
    ['nothing', [], DEPLOY],
  ])('%s', (_, paths, says) => {
    expect(setByCode(paths)).toBe(says)
  })
})
