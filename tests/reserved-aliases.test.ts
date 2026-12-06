/**
 * Story 509: a content file calls `page`, `element`, `media`, `folder`,
 * `dictionary` and `html`, and imports its type by its alias, so no page, block or
 * media type may take one of those names. A member type has no content files.
 */
import { describe, expect, test } from 'bun:test'
import {
  CONTENT_HELPERS,
  type SchemaContentType,
  type SchemaSet,
  validateSchemaSet,
} from '@crombolo/schema'

const type = (alias: string): SchemaContentType => ({
  alias,
  name: alias,
  icon: 'icon-document',
  allowAtRoot: true,
  isElement: false,
  allowInLibrary: false,
  variesByCulture: false,
  variesBySegment: false,
  compositions: [],
  allowChildren: [],
  cleanup: { prevent: false },
  properties: [],
  tabs: [],
})

const set = (kinds: Partial<SchemaSet>): SchemaSet => ({
  version: '1.0.0',
  contentTypes: [],
  dataTypes: [],
  languages: [],
  ...kinds,
})

const named = (alias: string) => `"${alias}" is a name content files use`

describe('a type named as a content file’s helper', () => {
  test('the names are the six a content file calls', () => {
    expect([...CONTENT_HELPERS].sort()).toEqual([
      'dictionary',
      'element',
      'folder',
      'html',
      'media',
      'page',
    ])
  })

  test('is refused for a page or block type, naming the alias', () => {
    for (const alias of CONTENT_HELPERS) {
      const problems = validateSchemaSet(set({ contentTypes: [type(alias)] }))
      expect(problems.map((p) => p.message)).toContainEqual(expect.stringContaining(named(alias)))
      expect(problems.find((p) => p.message.includes(named(alias)))?.path).toBe(
        'content-type.alias',
      )
    }
  })

  test('is refused for a media type', () => {
    const problems = validateSchemaSet(set({ mediaTypes: [type('folder')] }))
    expect(problems.map((p) => p.message)).toContainEqual(expect.stringContaining(named('folder')))
  })

  test('is taken for a member type, which has no content files', () => {
    const problems = validateSchemaSet(set({ memberTypes: [type('page')] }))
    expect(problems.map((p) => p.message)).not.toContainEqual(
      expect.stringContaining('a name content files use'),
    )
  })

  test('a name that only contains one is taken', () => {
    expect(validateSchemaSet(set({ contentTypes: [type('landingPage')] }))).toEqual([])
  })
})
