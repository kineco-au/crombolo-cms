/**
 * Story 382: each kind of change to the definitions and files has its class, by a
 * table in `@crombolo/core`, and what a removal or a rename is must be accepted
 * by a person. A file's change is told item by item, each with an id to accept
 * it by.
 */
import { describe, expect, test } from 'bun:test'
import { ACCEPTED_BY_NAME, CHANGE_CLASSES, costlier, needsAcceptance } from '@crombolo/core'
import { describeFileChange, unaccepted } from '@crombolo/schema'

const page = (properties: string, imports = 'textstring') =>
  `import { pageType, ${imports} } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  properties: {
${properties}  },
})
`
const TITLE = "    title: { type: textstring, name: 'Title' },\n"
const SUMMARY = "    summary: { type: textstring, name: 'Summary' },\n"
const PAGE = page(TITLE + SUMMARY)

const describe_ = (before: string | null, after: string | null) =>
  describeFileChange('components/content-types/article.type.ts', before, after)

describe('the classes of a change', () => {
  test('every kind has one of the four, and every removal or rename is accepted by name', () => {
    for (const cls of Object.values(CHANGE_CLASSES))
      expect(['none', 'additive', 'data-requiring', 'breaking']).toContain(cls)
    for (const kind of ACCEPTED_BY_NAME) expect(needsAcceptance(kind)).toBe(true)
    expect(needsAcceptance('property-added')).toBe(false)
    expect(needsAcceptance('property-editor-changed')).toBe(true)
    expect(costlier('additive', 'breaking')).toBe('breaking')
    expect(costlier('data-requiring', 'none')).toBe('data-requiring')
  })

  test('a change that only adds needs nothing accepted', () => {
    const items = describe_(
      PAGE,
      page(`${TITLE + SUMMARY}    intro: { type: textstring, name: 'Intro' },\n`),
    )
    expect(items.map((i) => i.id)).toEqual(['property-added:article.intro'])
    expect(unaccepted(items, [])).toEqual([])
  })

  test('a removed property is retired, and a changed editor loses data: each accepted', () => {
    const after = page("    title: { type: textarea, name: 'Title' },\n", 'textarea')
    const items = describe_(PAGE, after)
    expect(items.map((i) => [i.id, i.class])).toEqual([
      ['property-editor-changed:article.title', 'breaking'],
      ['property-retired:article.summary', 'additive'],
    ])
    expect(unaccepted(items, []).map((i) => i.id)).toHaveLength(2)
    expect(
      unaccepted(items, ['property-retired', 'property-editor-changed:article.title']),
    ).toEqual([])
  })

  test('renames, rules and variation are told apart', () => {
    const keyed = PAGE.replace(
      'title: { type',
      "title: { key: '11111111-1111-4111-8111-111111111111', type",
    )
    const items = describe_(
      keyed,
      keyed
        .replace('title: {', 'heading: {')
        .replace("name: 'Summary' }", "name: 'Summary', mandatory: true }"),
    )
    expect(items.map((i) => i.kind)).toEqual(['property-renamed', 'property-made-mandatory'])
  })

  test('a type and a file added or removed', () => {
    expect(describe_(null, PAGE).map((i) => i.kind)).toEqual(['type-added'])
    expect(describe_(PAGE, null).map((i) => [i.kind, i.accept])).toEqual([['type-retired', true]])
    expect(describeFileChange('components/old.tsx', 'x', null).map((i) => i.id)).toEqual([
      'file-removed:components/old.tsx',
    ])
  })
})
