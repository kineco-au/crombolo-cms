/**
 * Story 581: migration 172 on a site with media in use, and on one whose type already said it
 * varied by language.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  extensionJobsMigration,
  keptPlacesMigration,
  mediaLanguagesMigration,
  migrate,
} from '@crombolo/data'
import { dialectUnderTest, MEDIA_LANGUAGES_REWIND } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { DE, EN, type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async (varies: boolean) => {
  const s = await mediaLanguageSite({ type: { varies } })
  open.push(s)
  return s
}
const rewind = async (s: MediaLanguageSite) => {
  for (const statement of MEDIA_LANGUAGES_REWIND) await s.db.exec(statement)
  await s.db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
    extensionJobsMigration.to,
    keptPlacesMigration.to,
  ])
}
const upgrade = async (s: MediaLanguageSite) => {
  expect((await migrate(s.db, cromboloPlan, { by: 'test' })).applied).toEqual([
    'AddMediaLanguages',
    'AddCustomTablesNames',
    'AddRejectionThreads',
    'AddPersonPictures',
    'AddUserHandles',
    'AddKeptBases',
    'RestoredAsDrafts',
    'AddFoldersInBin',
    'AddCompositionOrder',
    'KeepValuesAsTheyAre',
    'AddChangesOnly',
    'AddWorkspaceUntil',
    'AddMovedFromMain',
    'AddPublishRequests',
    'AddUnfinishedWork',
    'AddServerPlace',
    'AddPublicBlobs',
    'AddChangeJobs',
    'AddKeptPlaces',
  ])
  await s.h.server.poll()
}
const rows = (s: MediaLanguageSite) =>
  s.db.q.selectFrom('media_file').select(['node_id', 'url']).orderBy('url').execute()

describe(`migration 172 (${dialectUnderTest})`, () => {
  test('only adds, after 171', () => {
    expect(mediaLanguagesMigration).toMatchObject({
      name: 'AddMediaLanguages',
      kind: 'expand',
      release: '0.113.0',
      from: extensionJobsMigration.to,
    })
  })

  test('media that does not vary has nothing written for it', async () => {
    const s = await site(false)
    const key = await s.create('Hours', [await s.file(null, 'hours.png')])
    const before = await s.read(key)
    await rewind(s)
    await upgrade(s)
    expect(await rows(s)).toEqual([])
    expect(await s.read(key)).toEqual(before)
    expect(await s.served(await s.src(key))).toBe(200)
  })

  test('a type that already varied keeps what its items hold, each file answered for', async () => {
    const s = await site(true)
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    const before = await s.held(key)
    await rewind(s)
    await upgrade(s)
    expect((await rows(s)).map((row) => row.url)).toEqual([en, de].sort())
    expect(await s.held(key)).toEqual(before)
    expect([await s.served(en), await s.served(de)]).toEqual([200, 200])
    await s.done(await s.h.del(`${V1}/media/${key}`))
    expect([en, de].map(s.stored)).toEqual([false, false])
  })

  test('an item of one that was named in no language is the default language’s', async () => {
    const s = await site(true)
    const key = await s.create({ [EN]: 'Hours' }, [await s.file(EN, 'en.png')])
    await rewind(s)
    await s.db.q.deleteFrom('document_culture_variation').execute()
    await s.db.q.deleteFrom('content_version_culture_variation').execute()
    await upgrade(s)
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours' })
    await s.save(key, { [DE]: 'Zeiten' }, [await s.file(DE, 'de.png')])
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    expect(s.stored(await s.src(key, EN))).toBe(true)
  })
})
