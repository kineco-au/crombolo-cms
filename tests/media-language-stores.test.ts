/**
 * Story 581: each language's file in every media store.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { CromboloConfig } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { DE, EN, type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'
import {
  azureStoreOn,
  blobService,
  KEY,
  s3Service,
  s3StoreOn,
  stopStores,
} from './support/media-stores.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
  stopStores()
})

const STORES: Array<[string, () => { store: CromboloConfig['mediaStore']; keys: () => string[] }]> =
  [
    [
      'S3',
      () => {
        const service = s3Service()
        return { store: s3StoreOn(service.endpoint), keys: () => [...service.objects.keys()] }
      },
    ],
    [
      'Azure',
      () => {
        const service = blobService('key')
        return {
          store: azureStoreOn(service.endpoint, { accountKey: KEY }),
          keys: () => [...service.blobs.keys()],
        }
      },
    ],
  ]

describe(`each language’s file in a store (${dialectUnderTest})`, () => {
  test.each(STORES)(
    '%s: kept, served, replaced, cleared and deleted by language',
    async (_, on) => {
      const { store, keys: all } = on()
      // An upload no save has taken waits here until it expires.
      const keys = () => all().filter((each) => !each.startsWith('.temp/'))
      const s = await mediaLanguageSite({
        type: { varies: true },
        config: { mediaStore: store as NonNullable<typeof store> },
      })
      open.push(s)
      const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
        await s.file(EN, 'hours.png'),
        await s.file(DE, 'hours.png'),
      ])
      const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
      const holds = (url: string) => keys().includes(url.replace(/^\/media\//, ''))
      expect([en, de].map(holds)).toEqual([true, true])
      expect([await s.served(en), await s.served(de)]).toEqual([200, 200])

      await s.save(key, { [DE]: 'Zeiten' }, [await s.file(DE, 'neu.png')])
      const newer = await s.src(key, DE)
      expect([en, de, newer].map(holds)).toEqual([true, false, true])

      const before = keys().length
      const refused = await s.trySave(key, { 'xx-XX': 'No' }, [await s.file('xx-XX', 'no.png')])
      expect(refused.status).toBe(400)
      expect(keys()).toHaveLength(before)

      await s.save(key, { [DE]: '' }, [])
      expect([en, newer].map(holds)).toEqual([true, false])
      await s.done(await s.h.del(`${V1}/media/${key}`))
      expect(keys()).toEqual([])
    },
  )
})
