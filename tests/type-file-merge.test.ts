import { describe, expect, test } from 'bun:test'
import type { SchemaContentType, SchemaProperty } from '@crombolo/schema'
import { mergeTypeModels } from '../packages/server/src/type-file-merge.ts'

const prop = (alias: string, type = 'textstring'): SchemaProperty => ({
  alias,
  name: alias,
  type,
  mandatory: false,
  variesByCulture: false,
  variesBySegment: false,
  labelOnTop: false,
})

const typeFile = (
  props: SchemaProperty[],
  header: { key?: string; icon?: string; allowChildren?: string[] } = {},
): SchemaContentType => ({
  ...(header.key ? { key: header.key } : {}),
  alias: 'event',
  name: 'Event',
  icon: header.icon ?? 'icon-document',
  allowAtRoot: false,
  isElement: false,
  allowInLibrary: false,
  variesByCulture: false,
  variesBySegment: false,
  compositions: [],
  allowChildren: header.allowChildren ?? [],
  cleanup: { prevent: false },
  properties: [],
  tabs: [{ name: 'Content', properties: props, groups: [] }],
})

const aliases = (t: SchemaContentType) =>
  t.tabs.flatMap((tab) => tab.properties.map((p) => p.alias))

const mergeTypeFile = (
  base: SchemaContentType | null,
  mine: SchemaContentType,
  theirs: SchemaContentType,
  options: { otherType: boolean },
) => mergeTypeModels(base ?? undefined, mine, theirs, options)

const merged = (
  base: SchemaContentType | null,
  mine: SchemaContentType,
  theirs: SchemaContentType,
  otherType = false,
) => {
  const result = mergeTypeFile(base, mine, theirs, { otherType })
  if (!('model' in result)) throw new Error(`not merged: ${JSON.stringify(result)}`)
  return result.model
}

describe('the order of what a type is composed of (story 936)', () => {
  const of = (...compositions: string[]) => ({ ...typeFile([prop('title')]), compositions })
  const order = (b: string[], m: string[], t: string[]) =>
    merged(of(...b), of(...m), of(...t)).compositions

  test('is the side’s that changed it, with what each added', () => {
    expect(order(['a', 'b'], ['b', 'a'], ['a', 'b'])).toEqual(['b', 'a'])
    expect(order(['a', 'b'], ['a', 'b'], ['b', 'a'])).toEqual(['b', 'a'])
    expect(order(['a', 'b'], ['b', 'a'], ['b', 'a'])).toEqual(['b', 'a'])
    expect(order(['a', 'b'], ['b', 'a'], ['a', 'b', 'c'])).toEqual(['b', 'a', 'c'])
    expect(order(['a', 'b', 'c'], ['c', 'b', 'a'], ['a', 'c'])).toEqual(['c', 'a'])
    expect(order(['a', 'b'], ['a', 'b', 'c'], ['b', 'a'])).toEqual(['b', 'a', 'c'])
  })

  test('changed otherwise on each side is a contradiction, or Main’s where it is preferred', () => {
    const [b, m, t] = [of('a', 'b', 'c'), of('c', 'a', 'b'), of('b', 'a', 'c')]
    expect(mergeTypeModels(b, m, t, { otherType: false })).toEqual({ conflict: 'contradiction' })
    const preferred = mergeTypeModels(b, m, t, { otherType: false, prefer: 'theirs' })
    expect('model' in preferred && preferred.model.compositions).toEqual(['b', 'a', 'c'])
  })
})

describe('a type file merged as a type (story 474)', () => {
  test('a property each side added is in the merged type, Main’s first', () => {
    const base = typeFile([prop('title')])
    const text = merged(
      base,
      typeFile([prop('title'), prop('ticketUrl')]),
      typeFile([prop('title'), prop('venue')]),
    )
    expect(aliases(text)).toEqual(['title', 'venue', 'ticketUrl'])
  })

  test('another field put in place of one of its name keeps the key it has (story 928)', () => {
    const [was, now, other] = [1, 2, 3].map((n) => ({
      ...prop('title'),
      key: `00000000-0000-4000-8000-00000000000${n}`,
    })) as [SchemaProperty, SchemaProperty, SchemaProperty]
    const [base, mine, removed] = [typeFile([was]), typeFile([now]), typeFile([])]
    const keys = (t: SchemaContentType) => t.tabs.flatMap((tab) => tab.properties.map((p) => p.key))
    expect(keys(merged(base, mine, base))).toEqual([now.key])
    expect(keys(merged(base, base, mine))).toEqual([now.key])
    expect(keys(merged(base, mine, removed))).toEqual([now.key])
    expect(keys(merged(base, removed, mine))).toEqual([now.key])
    expect(mergeTypeFile(base, mine, typeFile([other]), { otherType: false })).toEqual({
      conflict: 'contradiction',
    })
  })

  test('a property both changed differently is a contradiction', () => {
    const base = typeFile([prop('title')])
    expect(
      mergeTypeFile(
        base,
        typeFile([prop('title', 'textarea')]),
        typeFile([prop('title', 'richtext')]),
        {
          otherType: false,
        },
      ),
    ).toEqual({ conflict: 'contradiction' })
  })

  test('a property one side changed takes the change', () => {
    const base = typeFile([prop('title'), prop('summary')])
    const text = merged(
      base,
      typeFile([prop('title', 'textarea'), prop('summary')]),
      typeFile([prop('title'), prop('summary'), prop('venue')]),
    )
    expect(text.tabs[0]?.properties.find((p) => p.alias === 'title')?.type).toBe('textarea')
    expect(aliases(text)).toEqual(['title', 'summary', 'venue'])
  })

  test('a property the workspace removed goes, unless Main changed it meanwhile', () => {
    const base = typeFile([prop('title'), prop('summary')])
    expect(
      aliases(
        merged(
          base,
          typeFile([prop('title')]),
          typeFile([prop('title'), prop('summary'), prop('venue')]),
        ),
      ),
    ).toEqual(['title', 'venue'])
    expect(
      mergeTypeFile(
        base,
        typeFile([prop('title')]),
        typeFile([prop('title'), prop('summary', 'textarea')]),
        {
          otherType: false,
        },
      ),
    ).toEqual({ conflict: 'contradiction' })
  })

  test('a property Main removed stays gone, unless the workspace changed it meanwhile', () => {
    const base = typeFile([prop('title'), prop('summary')])
    expect(
      aliases(
        merged(
          base,
          typeFile([prop('title'), prop('summary'), prop('ticketUrl')]),
          typeFile([prop('title')]),
        ),
      ),
    ).toEqual(['title', 'ticketUrl'])
    expect(
      mergeTypeFile(
        base,
        typeFile([prop('title'), prop('summary', 'textarea'), prop('ticketUrl')]),
        typeFile([prop('title')]),
        { otherType: false },
      ),
    ).toEqual({ conflict: 'contradiction' })
  })

  test('allowed children are joined, and a setting one side changed takes the change', () => {
    const base = typeFile([prop('title')], { allowChildren: ['contentPage'], icon: 'icon-a' })
    const text = merged(
      base,
      typeFile([prop('title'), prop('ticketUrl')], {
        allowChildren: ['contentPage', 'offer'],
        icon: 'icon-mine',
      }),
      typeFile([prop('title'), prop('venue')], {
        allowChildren: ['contentPage', 'notice'],
        icon: 'icon-a',
      }),
    )
    expect(text.allowChildren).toEqual(['contentPage', 'notice', 'offer'])
    expect(text.icon).toBe('icon-mine')
  })

  test('a setting both changed differently is a contradiction', () => {
    const base = typeFile([prop('title')], { icon: 'icon-a' })
    expect(
      mergeTypeFile(
        base,
        typeFile([prop('title'), prop('ticketUrl')], { icon: 'icon-mine' }),
        typeFile([prop('title'), prop('venue')], { icon: 'icon-shared' }),
        { otherType: false },
      ),
    ).toEqual({ conflict: 'contradiction' })
  })

  test('two types made under one alias merge only when updating from Main, on Main’s key', () => {
    const mine = typeFile([prop('title'), prop('ticketUrl')], {
      key: '00000000-0000-4000-8000-00000000000b',
    })
    const theirs = typeFile([prop('title'), prop('venue')], {
      key: '00000000-0000-4000-8000-00000000000a',
    })
    expect(mergeTypeFile(null, mine, theirs, { otherType: false })).toEqual({
      conflict: 'other-type',
    })
    const text = merged(null, mine, theirs, true)
    expect(text.key).toBe('00000000-0000-4000-8000-00000000000a')
    expect(aliases(text)).toEqual(['title', 'venue', 'ticketUrl'])
  })

  test('two types made under one alias with a property defined two ways are a contradiction', () => {
    const mine = typeFile([prop('title', 'textarea')], {
      key: '00000000-0000-4000-8000-00000000000b',
    })
    const theirs = typeFile([prop('title')], { key: '00000000-0000-4000-8000-00000000000a' })
    expect(mergeTypeFile(null, mine, theirs, { otherType: true })).toEqual({
      conflict: 'contradiction',
    })
  })
})
