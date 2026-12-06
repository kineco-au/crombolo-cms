/**
 * JSX in a view's code editor is coloured: monaco's TypeScript grammar gains
 * states for tags, attributes and `{…}`, and keeps every rule it had. The
 * browser suite checks the tokens monaco makes (`settings.browser.ts`).
 */
import { describe, expect, test } from 'bun:test'
import {
  CONSTANT,
  FUNCTION_ASSIGNED,
  FUNCTION_CALLED,
  FUNCTION_DECLARED,
  TAG_START,
  TYPE_ARGUMENTS,
  withJsx,
} from '../packages/backoffice-host/plugin/tsx-highlighting.js'

const TS = {
  defaultToken: 'invalid',
  tokenizer: {
    root: [[/[{}]/, 'delimiter.bracket'], { include: 'common' }] as unknown[],
    common: [[/[a-z_$][\w$]*/, 'identifier']] as unknown[],
  },
}

describe('the grammar with JSX', () => {
  test('keeps TypeScript’s own rules and settings, after its own', () => {
    const jsx = withJsx(TS) as unknown as typeof TS & { tokenizer: Record<string, unknown[]> }
    expect(jsx.defaultToken).toBe('invalid')
    expect(jsx.tokenizer.common).toBe(TS.tokenizer.common)
    expect(jsx.tokenizer.root?.slice(-2)).toEqual(TS.tokenizer.root)
    expect(Object.keys(jsx.tokenizer)).toEqual(
      expect.arrayContaining(['jsxTag', 'jsxChildren', 'jsxExpression']),
    )
  })

  test('reads a name and its < as a type argument before a tag can start there', () => {
    const root = withJsx(TS).tokenizer.root as Array<[RegExp, unknown]>
    expect(root[0]?.[0]).toBe(TYPE_ARGUMENTS)
    expect(root[1]?.[0]).toBe(TAG_START)
    expect(TYPE_ARGUMENTS.exec('useState<string>(')?.[0]).toBe('useState<')
    expect(TAG_START.exec('<div className="x">')?.[2]).toBe('div')
    expect(TAG_START.exec('< b')).toBeNull()
  })
})

describe('closing markup', () => {
  test('closes a fragment with no empty group, which monaco cannot tokenise', () => {
    const children = withJsx(TS).tokenizer.jsxChildren as Array<[RegExp, unknown[]]>
    const closing = children.filter(([rule]) => rule.source.startsWith('(<\\/)'))
    expect(closing.map(([rule]) => rule.exec('</>')?.length ?? 0)).toEqual([3, 0])
    for (const [rule, action] of closing) {
      const match = rule.exec(rule.source.includes('A-Za') ? '</FormPage>' : '</>')
      expect(match?.slice(1).every((group) => group !== undefined)).toBe(true)
      expect(match?.length).toBe(action.length + 1)
    }
  })
})

describe('what the grammar tells apart (story 455)', () => {
  const TS_WITH_TEMPLATE = {
    tokenizer: {
      root: [[/[{}]/, 'delimiter.bracket']] as unknown[],
      string_backtick: [
        [/\$\{/, { token: 'delimiter.bracket', next: '@bracketCounting' }],
        [/[^\\`$]+/, 'string'],
      ] as unknown[],
    },
  }

  test('constants, and functions declared, called and assigned', () => {
    expect(CONSTANT.exec('const MAX_ITEMS = 3')?.[0]).toBe('MAX_ITEMS')
    expect(CONSTANT.exec('PageProps')).toBeNull()
    expect(CONSTANT.exec('T')).toBeNull()
    expect(FUNCTION_DECLARED.exec('export default function Template(')?.[3]).toBe('Template')
    expect(FUNCTION_CALLED.exec('items.map((x) => x)')?.[0]).toBe('map')
    expect(FUNCTION_CALLED.exec('PageProps')).toBeNull()
    expect(FUNCTION_ASSIGNED.exec('const go = (a: number) => a')?.[1]).toBe('go')
    expect(FUNCTION_ASSIGNED.exec('const load = async () => {}')?.[1]).toBe('load')
    expect(FUNCTION_ASSIGNED.exec('const total = (a + b) * 2')).toBeNull()
  })

  test('components apart from HTML tags, and the braces around an expression in markup', () => {
    const jsx = withJsx(TS_WITH_TEMPLATE) as unknown as { tokenizer: Record<string, unknown[]> }
    const tag = ((jsx.tokenizer.root as unknown[])[1] as [RegExp, unknown[]])[1][1] as {
      cases: Record<string, { token: string }>
    }
    expect(Object.values(tag.cases).map((c) => c.token)).toEqual([
      'tag.component',
      'tag.component',
      'tag',
    ])
    const brace = (jsx.tokenizer.jsxTag as Array<[RegExp, { token: string }]>).find(
      ([rule]) => String(rule) === String(/\{/),
    )
    expect(brace?.[1].token).toBe('delimiter.bracket.jsx')
  })

  test("a template string's expression braces apart from its text, the rest of its rules kept", () => {
    const jsx = withJsx(TS_WITH_TEMPLATE) as unknown as { tokenizer: Record<string, unknown[]> }
    const backtick = jsx.tokenizer.string_backtick as Array<[RegExp, unknown]>
    expect(((backtick[0] as [RegExp, unknown])[1] as { token: string }).token).toBe(
      'delimiter.bracket.template',
    )
    expect(backtick).toHaveLength(2)
    expect(jsx.tokenizer.templateExpression).toBeDefined()
  })
})
