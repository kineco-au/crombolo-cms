/**
 * Story 734: a person's temporary records as the workspace's page and the command line list
 * them, each by its name and kind, and the Temporary records tab's toggles, a kind turned off
 * hiding its records.
 */
import { describe, expect, test } from 'bun:test'
import type { ScratchRecord } from '@crombolo/data'
import {
  recordToggles,
  recordWords,
  shownRecords,
} from '../packages/backoffice-host/plugin/workspace-records-model.js'
import { kindCounts, kindsOf, listedRecord } from '../packages/server/src/scratch-listed.ts'

const at = new Date('2026-12-22T10:00:00Z')
const record = (
  kind: 'entry' | 'page' | 'member' | 'order' | 'own',
  data: unknown,
): ScratchRecord => ({
  visit: 'v',
  workspace: 'w',
  kind,
  key: `${kind}-key`,
  email: null,
  username: null,
  person: 'p',
  data,
  madeAt: at,
  seenAt: at,
})

const ada = {
  made: true,
  deleted: false,
  name: 'Ada Lovelace',
  email: 'ada@example.test',
}
const page = (more: object) => ({
  made: false,
  deleted: false,
  published: true,
  variants: [
    { culture: 'fr', segment: null, name: 'Offre' },
    { culture: null, segment: null, name: 'Spring offer' },
  ],
  ...more,
})

describe('a record as it is listed', () => {
  test('a member by their name, told apart by their e-mail address', () => {
    expect(listedRecord(record('member', ada))).toEqual({
      kind: 'member',
      key: 'member-key',
      name: 'Ada Lovelace',
      detail: 'ada@example.test',
      state: 'made',
      madeAt: at.toISOString(),
    })
    expect(listedRecord(record('member', { ...ada, name: '' })).name).toBe('ada@example.test')
  })

  test('a page by its invariant name, made, changed or deleted', () => {
    expect(listedRecord(record('page', page({})))).toMatchObject({
      name: 'Spring offer',
      detail: null,
      state: 'changed',
    })
    expect(listedRecord(record('page', page({ made: true }))).state).toBe('made')
    expect(listedRecord(record('page', page({ deleted: true }))).state).toBe('deleted')
    const french = page({ variants: [{ culture: 'fr', segment: null, name: 'Offre' }] })
    expect(listedRecord(record('page', french)).name).toBe('Offre')
  })

  test('each kind it holds counted, in the toggles’ order; one it lacks left out', () => {
    expect(kindCounts([{ kind: 'page' }, { kind: 'member' }, { kind: 'page' }])).toEqual([
      { kind: 'member', count: 1 },
      { kind: 'page', count: 2 },
    ])
    expect(kindCounts([{ kind: 'page' }])).toEqual([{ kind: 'page', count: 1 }])
    expect(kindCounts([])).toEqual([])
  })

  test('a developer’s own record is listed by its key, under the developer’s kind (story 733)', () => {
    const own = { kind: 'payment', key: 'pay-1', value: { amount: 12 } }
    expect(listedRecord(record('own', own))).toMatchObject({
      kind: 'payment',
      key: 'pay-1',
      name: 'pay-1',
      detail: null,
      state: 'made',
    })
  })

  test('an order by how many items it is of and what they come to (story 738)', () => {
    const order = { quantity: 3, total: { amount: '115.20', currency: 'GBP' } }
    expect(listedRecord(record('order', { made: true, culture: null, order }))).toMatchObject({
      kind: 'order',
      name: '3 items, £115.20',
      detail: null,
      state: 'made',
    })
  })

  test('an entry by what it is listed under, and by none of its answers (story 743)', () => {
    const held = { made: true, formName: 'Trade sign-up', formAlias: 'Trade sign-up', values: [] }
    expect(listedRecord(record('entry', held))).toMatchObject({
      kind: 'entry',
      name: 'Trade sign-up',
      detail: null,
      state: 'made',
    })
  })

  test('orders are a kind where the site has a shop, or the list holds one (story 738)', () => {
    expect(kindsOf([], true)).toEqual(['entry', 'member', 'order', 'page'])
    expect(kindsOf([{ kind: 'order' }])).toEqual(['entry', 'member', 'order', 'page'])
  })

  test('a kind asked for is an entry, a member, a page, or a developer’s the list holds', () => {
    expect(kindsOf([])).toEqual(['entry', 'member', 'page'])
    const held = [{ kind: 'payment' }, { kind: 'page' }, { kind: 'booking' }, { kind: 'payment' }]
    expect(kindsOf(held)).toEqual(['entry', 'member', 'page', 'booking', 'payment'])
    expect(kindCounts(held)).toEqual([
      { kind: 'page', count: 1 },
      { kind: 'booking', count: 1 },
      { kind: 'payment', count: 2 },
    ])
  })
})

describe('the Temporary records tab', () => {
  const kinds = [
    { kind: 'member', count: 1 },
    { kind: 'page', count: 2 },
  ]
  const items = [
    { kind: 'member', name: 'Ada Lovelace', detail: 'ada@example.test', state: 'made' },
    { kind: 'page', name: 'Spring offer', detail: null, state: 'made' },
    { kind: 'page', name: 'Cottage', detail: null, state: 'changed' },
  ]

  test('a toggle for each kind, with its count, on until turned off', () => {
    expect(recordToggles(kinds)).toEqual([
      { kind: 'member', label: 'Members', count: 1, on: true },
      { kind: 'page', label: 'Pages', count: 2, on: true },
    ])
    expect(recordToggles(kinds, new Set(['page'])).map((t) => t.on)).toEqual([true, false])
  })

  test('a kind turned off hides its records, and its count stays', () => {
    const hidden = new Set(['page'])
    expect(shownRecords(items, hidden).map((r) => r.name)).toEqual(['Ada Lovelace'])
    expect(shownRecords(items).length).toBe(3)
    expect(recordToggles(kinds, hidden)[1]?.count).toBe(2)
  })

  test('each record says its kind, and what tells it apart', () => {
    expect(items.map(recordWords)).toEqual([
      'Member, ada@example.test',
      'Page, new',
      'Page, changed',
    ])
    expect(recordWords({ ...items[0], state: 'deleted' })).toBe('Member, ada@example.test, deleted')
    expect(recordWords({ ...items[0], state: 'changed' })).toBe('Member, ada@example.test, changed')
    const order = { kind: 'order', name: '3 items, £115.20', detail: null, state: 'made' }
    expect(recordWords(order)).toBe('Order')
    expect(recordToggles([{ kind: 'order', count: 1 }])[0]?.label).toBe('Orders')
    expect(recordWords({ ...order, kind: 'entry', name: 'Table booking' })).toBe('Entry')
    expect(recordToggles([{ kind: 'entry', count: 2 }])[0]?.label).toBe('Entries')
  })
})
