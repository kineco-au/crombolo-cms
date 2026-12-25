/**
 * Story 581: a media type that varies by language, in its file, in the database and back.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory, validateSchemaSet } from '@crombolo/schema'
import { dialectUnderTest } from './support/db.ts'
import {
  brochureTs,
  DE,
  EN,
  type MediaLanguageSite,
  mediaLanguageSite,
} from './support/media-languages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: MediaLanguageSite[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const check = async (path: string, text: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'media-definition-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, [path]: text })
  const loaded = await loadSchemaDirectory(join(root, 'schema'), {
    componentsDir: join(root, 'components'),
  })
  return [...loaded.problems, ...validateSchemaSet(loaded.set)].map((p) => p.message)
}
const media = (type: string, property = '') =>
  check(
    'components/media-types/sheet.type.ts',
    `import { mediaType, textstring } from '@crombolo/crombolo/schema'

export const sheet = mediaType({
  name: 'Sheet',
  ${type}
  properties: { altText: { type: textstring, name: 'Alternative text', ${property} } },
})
`,
  )
const member = (type: string, property = '') =>
  check(
    'schema/member-types/reader.type.ts',
    `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const reader = memberType({
  name: 'Reader',
  ${type}
  properties: { nick: { type: textstring, name: 'Nickname', ${property} } },
})
`,
  )

describe('a media type that varies, in its file', () => {
  test('by language is right, and leaving items out with it', async () => {
    expect(await media('variesByCulture: true,', 'variesByCulture: true')).toEqual([])
    expect(await media('variesByCulture: true, leaveOutWhereMissing: true,')).toEqual([])
  })

  test('by segment is refused, on the type and on a property', async () => {
    const why = 'media varies by language alone, not by segment'
    expect(await media('variesBySegment: true,')).toContain(why)
    expect(await media('variesByCulture: true,', 'variesBySegment: true')).toContain(why)
  })

  test('leaving items out of a language is refused on a type that does not vary', async () => {
    expect(await media('leaveOutWhereMissing: true,')).toEqual([
      'the type does not vary by culture, so no item of it is missing from a language',
    ])
  })

  test('a member type is refused, and its properties', async () => {
    const why = 'a member is one person in every language, so a member type does not vary'
    expect(await member('variesByCulture: true,')).toContain(why)
    expect(await member('variesBySegment: true,')).toContain(why)
    expect(await member('', 'variesBySegment: true')).toContain(
      'a member is one person in every language, so its properties do not vary',
    )
    expect(await member('')).toEqual([])
  })
})

describe(`a media type that varies, in the database (${dialectUnderTest})`, () => {
  test('is kept as its file says, and as the file changes', async () => {
    const s = await mediaLanguageSite({ type: { varies: true, leaveOut: true } })
    open.push(s)
    const saved = async () => {
      const type = await new ContentTypeRepository(s.db, { kind: 'media' }).byAlias('brochure')
      return [type?.variesByCulture, type?.leaveOutWhereMissing ?? false]
    }
    expect(await saved()).toEqual([true, true])
    await s.retype({ varies: true })
    expect(await saved()).toEqual([true, false])
    await s.retype({ varies: false })
    expect(await saved()).toEqual([false, false])
  })

  test('a composition brings its varying properties', async () => {
    const shared = `import { mediaType, textstring } from '@crombolo/crombolo/schema'

export const captioned = mediaType({
  name: 'Captioned',
  variesByCulture: true,
  properties: { caption: { type: textstring, name: 'Caption', variesByCulture: true } },
})
`
    const composing = brochureTs({ varies: true })
      .replace("schema'\n", "schema'\nimport { captioned } from './captioned.type.ts'\n")
      .replace('  allowAtRoot: true,\n', '  allowAtRoot: true,\n  compositions: [captioned],\n')
    const s = await mediaLanguageSite({
      type: { varies: true },
      files: {
        'components/media-types/captioned.type.ts': shared,
        'components/media-types/brochure.type.ts': composing,
      },
    })
    open.push(s)
    const key = await s.create(
      { [EN]: 'Hours', [DE]: 'Zeiten' },
      s.text('caption', { [EN]: 'Summer', [DE]: 'Sommer' }),
    )
    await s.save(key, { [DE]: 'Zeiten' }, s.text('caption', { [DE]: 'Herbst' }))
    expect((await s.held(key)).values).toMatchObject({
      [`caption@${EN}`]: 'Summer',
      [`caption@${DE}`]: 'Herbst',
    })
  })
})
