/**
 * Story 982: a field's value for each environment is its own to an import: compared, remembered,
 * kept and answered apart from the shared one and from the others.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  type AppliedState,
  ContentAppliedRepository,
  ExtensionItemRepository,
} from '@crombolo/data'
import { upgradeChanges } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  closeSites,
  EN,
  importingSite,
  type TypeAlias,
  WAYS,
  type Way,
} from './support/import-ways.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

const TYPES = ['plain', 'quote', 'photo'] as const
const FILE = {
  name: 'Item',
  address: 'Shared',
  'address@production': 'Live',
  'address@staging': 'Test',
}

/** What 0.116.0 remembered of it: one value for the field, whichever came last. */
const BEFORE = {
  values: { 'address||': 'Live' },
  names: { '': 'Item' },
  parent: null,
  bundleSortOrder: 0,
  sortOrder: 0,
} as AppliedState

/** An item with a shared address and one for each environment, and a file of it. */
async function addressed(way: Way, type: TypeAlias = 'plain') {
  const s = await importingSite(way)
  const key = await s.make(type, { name: 'Item', address: 'Shared' })
  const set = async (address: string, environment: string | null = null) => {
    await s.save(key, { address }, null, environment)
    if (type !== 'photo') await s.publish(key)
  }
  await set('Live', 'production')
  await set('Test', 'staging')
  return { s, key, set, file: await s.file() }
}

/** A file with the shared address alone, and the item given one for production since. */
async function bare(way: Way, type: TypeAlias) {
  const s = await importingSite(way)
  const key = await s.make(type, { name: 'Item', address: 'Shared' })
  const file = await s.file()
  await s.save(key, { address: 'Here' }, null, 'production')
  if (type !== 'photo') await s.publish(key)
  return { s, key, file }
}

for (const way of WAYS)
  describe(`values for each environment through an import, ${way} (story 982, ${dialectUnderTest})`, () => {
    for (const type of TYPES) {
      test(`an answer keeps one environment’s and takes the rest (${type})`, async () => {
        const { s, key, set, file } = await addressed(way, type)
        for (const at of [null, 'production', 'staging']) await set('Here', at)
        await s.take(file, { resolutions: { [key]: { 'address@production': 'keep-local' } } })
        expect(await s.draft(key)).toEqual({ ...FILE, 'address@production': 'Here' })
      })

      test(`a replace takes away one the file lacks (${type})`, async () => {
        const { s, key, file } = await bare(way, type)
        await s.take(file, { replace: 'replace' })
        expect(await s.draft(key)).toEqual({ name: 'Item', address: 'Shared' })
      })

      test(`and leaves it where an answer keeps it (${type})`, async () => {
        const { s, key, file } = await bare(way, type)
        await s.save(key, { title: 'Here' })
        if (type !== 'photo') await s.publish(key)
        await s.take(file, {
          replace: 'replace',
          resolutions: { [key]: { 'address@production': 'keep-local' } },
        })
        expect(await s.draft(key)).toEqual({
          name: 'Item',
          address: 'Shared',
          'address@production': 'Here',
        })
      })
    }

    test('an answer names an environment’s value in one language', async () => {
      const s = await importingSite(way)
      const key = await s.make('localised', { name: 'Page', address: 'Shared' })
      await s.save(key, { address: 'Live' }, EN, 'production')
      await s.publish(key)
      const file = await s.file()
      await s.save(key, { address: 'Here' }, EN)
      await s.save(key, { address: 'Here' }, EN, 'production')
      await s.publish(key)
      await s.take(file, {
        resolutions: { [key]: { [`address@production@${EN}`]: 'keep-local' } },
      })
      expect(await s.draft(key)).toMatchObject({
        [`address@${EN}`]: 'Shared',
        [`address@production@${EN}`]: 'Here',
      })
    })
  })

describe(`values for each environment since the last import (story 982, ${dialectUnderTest})`, () => {
  for (const type of TYPES)
    test(`an edit to one is kept, and asked about by itself (${type})`, async () => {
      const { s, key, set, file } = await addressed('straight to Main', type)
      await s.take(file)
      await set('Newer', 'production')
      const newer = await s.file()
      await set('Here', 'production')
      const asked = await s.asks(newer)
      expect(asked.map((f) => [f.code, f.propertyAlias])).toEqual([
        ['local-edit', 'address@production'],
      ])
      expect(asked[0]?.message).toContain('production')
      await s.take(file, { resolveAll: undefined })
      expect(await s.draft(key)).toEqual({ ...FILE, 'address@production': 'Here' })
      await s.take(newer, {
        resolveAll: undefined,
        resolutions: { [key]: { 'address@production': 'take-bundle' } },
      })
      expect(await s.draft(key)).toEqual({ ...FILE, 'address@production': 'Newer' })
    })

  test('what an earlier release remembered is not taken for the shared value', async () => {
    const { s, key, set, file } = await addressed('straight to Main')
    const { runId } = await s.take(file)
    const applied = new ContentAppliedRepository(s.db)
    await applied.record(key, runId as string, BEFORE)
    await set('Live')
    const asked = await s.asks(file)
    expect(asked.map((f) => f.propertyAlias)).toEqual(['address'])
  })

  test('an extension’s upgrade says a page is changed where one environment’s value is', async () => {
    const { s, key, set, file } = await addressed('straight to Main')
    const { runId } = await s.take(file)
    const owner = { id: 'acme-part', name: 'Part', packageName: '@acme/part' }
    await new ExtensionItemRepository(s.db).record(owner, [{ kind: 'page', key }], ['page'])
    const changed = async () =>
      (
        await upgradeChanges(s.db, s.h.server.config, {
          id: owner.id,
          name: owner.name,
          version: '1.0.0',
          contentDir: undefined,
        })
      ).pages.map((page) => page.key)
    expect(await changed()).toEqual([])
    await set('Here', 'production')
    expect(await changed()).toEqual([key])
    await set('Live', 'production')
    expect(await changed()).toEqual([])
    await new ContentAppliedRepository(s.db).record(key, runId as string, BEFORE)
    expect(await changed()).toEqual([])
  })
})
