/** Story 1002: *Update from Main* asks about languages only where Main changed them too. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { LanguageRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

const FILE = 'schema/languages.ts'
/** As an update names it, within the schema's folder. */
const SHOWN = 'languages.ts'
const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true })
export const daDK = language({ iso: 'da-DK', name: 'Danish' })
`

/** English and Danish, in a languages file or in the database alone, and a workspace. */
async function opened(filed: boolean) {
  const s = await site({ files: filed ? { [FILE]: LANGUAGES } : {} })
  const repo = new LanguageRepository(s.db)
  const inMain = async (isoCode: string, name: string) => {
    const language = { isoCode, name, isDefault: false, isMandatory: false, fallbackIsoCode: null }
    if (!filed) return void (await repo.save({ ...language, cultureName: name }))
    const there = (await repo.all()).some((l) => l.isoCode === isoCode)
    await s.ok(
      await s.call(
        s.admin,
        there ? 'PUT' : 'POST',
        there ? `${V1}/language/${isoCode}` : `${V1}/language`,
        language,
      ),
      there ? 200 : 201,
    )
  }
  if (!filed) await inMain('da-DK', 'Danish')
  expect(existsSync(join(s.root, FILE))).toBe(filed)
  const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Languages' }), 201)
  const { key } = (await made.json()) as { key: string }
  const post = (path: string, body: unknown = {}) =>
    s.call(s.admin, 'POST', `${WORKSPACES}/${key}/${path}`, body)
  return {
    s,
    post,
    inMain,
    /** The names of the languages, in Main or in the workspace. */
    async names(workspace = true) {
      if (!workspace) return (await repo.all()).map((l) => l.cultureName).sort()
      const found = await s.call(s.admin, 'GET', `${V1}/language?take=50`, undefined, key)
      const { items } = (await found.json()) as { items: Array<{ name: string }> }
      return items.map((l) => l.name).sort()
    },
    async named(isoCode: string, name: string, method: 'PUT' | 'POST') {
      const language = {
        isoCode,
        name,
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }
      const path = method === 'PUT' ? `${V1}/language/${isoCode}` : `${V1}/language`
      await s.ok(await s.call(s.admin, method, path, language, key), method === 'PUT' ? 200 : 201)
    },
    async update() {
      const { updated, conflicts } = (await (await s.ok(await post('update'))).json()) as {
        updated: string[]
        conflicts: Array<{ path: string }>
      }
      return { updated, conflicts: conflicts.map((c) => c.path) }
    },
  }
}

const ENGLISH = 'English (United States)'

for (const filed of [true, false])
  describe(`languages updated from Main ${filed ? 'with' : 'without'} a file of them (${dialectUnderTest})`, () => {
    test('nothing is asked where the workspace alone changed them', async () => {
      const { named, update, post, names, s } = await opened(filed)
      await named('fr-FR', 'French', 'POST')
      expect(await update()).toEqual({ updated: [], conflicts: [] })
      expect(await names()).toEqual(['Danish', ENGLISH, 'French'])
      await s.ok(await post('publish'))
      expect(await names(false)).toEqual(['Danish', ENGLISH, 'French'])
    })

    test('what Main alone changed is taken, beside what the workspace did', async () => {
      const { named, inMain, update, post, names, s } = await opened(filed)
      await named('fr-FR', 'French', 'POST')
      await inMain('da-DK', 'Dansk')
      const { conflicts } = await update()
      expect(conflicts).toEqual([])
      expect(await names()).toEqual(['Dansk', ENGLISH, 'French'])
      await s.ok(await post('publish'))
      expect(await names(false)).toEqual(['Dansk', ENGLISH, 'French'])
    })

    for (const [side, kept] of [
      ['mine', 'Danish here'],
      ['theirs', 'Danish in Main'],
    ] as const)
      test(`one both changed is asked about, and answered with ${side}`, async () => {
        const { named, inMain, update, post, names, s } = await opened(filed)
        await named('da-DK', 'Danish here', 'PUT')
        await inMain('da-DK', 'Danish in Main')
        expect((await update()).conflicts).toEqual([SHOWN])
        await s.ok(await post('files/resolve', { path: SHOWN, side }))
        expect((await update()).conflicts).toEqual([])
        expect(await names()).toEqual([kept, ENGLISH].sort())
        await s.ok(await post('publish'))
        expect(await names(false)).toEqual([kept, ENGLISH].sort())
      })
  })
