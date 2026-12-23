import { expect, test } from 'bun:test'
import * as helpers from '@crombolo/crombolo/schema'
import {
  type BlockType,
  blockType,
  composition,
  dataType,
  type PropertiesOfType,
  pageType,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { ALL_SEEDED_DATA_TYPES } from '@crombolo/data'
import { BUILT_IN_GROUPS, builtInDefinitions, SETUP_HELPERS } from '@crombolo/schema'

/**
 * Story 496: what the helpers a definition calls let through and refuse. Most of
 * this file is checked by the compiler, not run: an unused `@ts-expect-error`
 * fails `bun run check`.
 */

const seoFields = composition({
  name: 'SEO',
  properties: { metaTitle: { type: textstring, name: 'Meta title' } },
})

const heroBlock = blockType({
  name: 'Hero',
  properties: { heading: { type: textstring, name: 'Heading' } },
})

const pageBlocks = dataType({
  name: 'Page blocks',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: heroBlock, label: 'Hero' }],
})

const contentPage = pageType({
  name: 'Content Page',
  compositions: [seoFields],
  get allowChildren() {
    return [contentPage, sectionPage]
  },
  tabs: [
    {
      name: 'Content',
      properties: {
        title: { type: textstring, name: 'Title', mandatory: true },
        blocks: { type: pageBlocks, name: 'Blocks' },
      },
      groups: [{ name: 'More', properties: { summary: { type: textarea, name: 'Summary' } } }],
    },
  ],
})

const sectionPage = pageType({
  name: 'Section',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})

test("a type's properties are its own, its groups', its tabs' and its compositions'", () => {
  type Has = keyof PropertiesOfType<typeof contentPage>
  const has: Has[] = ['title', 'blocks', 'summary', 'metaTitle']
  // @ts-expect-error: not a property of the type
  const not: Has = 'subtitle'
  expect([...has, not]).toHaveLength(5)
})

test('each helper takes only what its kind may say', () => {
  // @ts-expect-error: a block type is never at the root
  blockType({ name: 'Block', allowAtRoot: true })
  // @ts-expect-error: a composition has no children
  composition({ name: 'Part', siteSettings: true })
  // A page type may be composed, as in Umbraco (story 507).
  pageType({ name: 'Page', compositions: [contentPage] })
  // @ts-expect-error: a block list offers block types
  dataType({ name: 'Blocks', editor: 'Umbraco.BlockList', blocks: [{ element: contentPage }] })
  // @ts-expect-error: a property's type is a data type
  pageType({ name: 'Page', properties: { title: { type: 'textstring', name: 'Title' } } })
  const block: BlockType = heroBlock
  expect(block).toBeDefined()
})

test('everything that ships has a name to import, of the kind the reader takes it for', () => {
  const functions = [
    'pageType',
    'blockType',
    'composition',
    'formType',
    'mediaType',
    'memberType',
    'dataType',
    'extensionField',
    ...Object.values(SETUP_HELPERS),
  ]
  const exported = Object.entries(helpers)
    .filter(([name]) => !functions.includes(name))
    .map(([name, value]) => [name, (value as { kind: string }).kind])
  expect(exported.filter(([, kind]) => kind !== 'userGroup').sort()).toEqual(
    [...builtInDefinitions()].sort(),
  )
  expect(exported.filter(([, kind]) => kind === 'userGroup').map(([name]) => name)).toEqual(
    [...BUILT_IN_GROUPS].sort(),
  )
  expect(ALL_SEEDED_DATA_TYPES.every((d) => d.alias in helpers)).toBe(true)
})
