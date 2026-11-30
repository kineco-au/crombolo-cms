/**
 * Story 455: Tailwind's classes in a view coloured by kind: a class's kind from the CSS it
 * sets, the site's own first, and where the classes are in the view's text.
 */
import { describe, expect, test } from 'bun:test'
import {
  classesIn,
  classKind,
  classStringsIn,
} from '../packages/backoffice-host/plugin/tailwind-classes-highlight.js'
import { indexClassList } from '../packages/backoffice-host/plugin/tailwind-completion.js'

const index = indexClassList({
  classes: [
    ['flex', '.flex {\n  display: flex;\n}'],
    ['p-4', '.p-4 {\n  padding: calc(var(--spacing) * 4);\n}'],
    ['bg-red-500', '.bg-red-500 {\n  background-color: var(--color-red-500);\n}', '#fb2c36'],
    ['text-lg', '.text-lg {\n  font-size: var(--text-lg);\n  line-height: var(--tw-leading);\n}'],
    ['shadow', '.shadow {\n  --tw-shadow: 0 1px 3px;\n  box-shadow: var(--tw-shadow);\n}'],
    ['bg-brand', '.bg-brand {\n  background-color: var(--color-brand);\n}', '#ff6600', true],
    ['card', '.card {\n  border-radius: 1rem;\n}', '', true],
  ],
  variants: ['md', 'hover', 'dark'],
})

describe('the kind of a Tailwind class (story 455)', () => {
  test('layout, colour, type and effect by what its CSS sets; the site’s own first', () => {
    const kind = (name: string) => {
      const found = index.byName.get(name) as { css: string; own: boolean }
      return classKind(found.css, found.own)
    }
    expect(kind('flex')).toBe('layout')
    expect(kind('p-4')).toBe('layout')
    expect(kind('bg-red-500')).toBe('color')
    expect(kind('text-lg')).toBe('type')
    expect(kind('shadow')).toBe('effect')
    expect(kind('bg-brand')).toBe('own')
    expect(kind('card')).toBe('own')
  })
})

describe('where the classes are (story 455)', () => {
  test('in class and className values, and strings in clsx and cn calls, template text too', () => {
    const view = [
      '<div className="flex p-4">',
      "<p class='text-lg'>",
      `<a className={clsx("shadow", on && \`bg-red-500 \${extra} md:flex\`)}>`,
      '<b className={cn(\'card\')} title="flex">',
    ].join('\n')
    const strings = classStringsIn(view).map((s) => view.slice(s.start, s.end))
    expect(strings).toEqual(['flex p-4', 'text-lg', 'shadow', 'bg-red-500 ', ' md:flex', 'card'])
  })

  test('each class it knows, its variants apart and its colour; an unknown class left alone', () => {
    const view = '<div className="md:hover:bg-red-500 nonsense !flex bg-brand">'
    const found = classesIn(index, view).map((c) => ({
      word: view.slice(c.start, c.end),
      variants: view.slice(c.start, c.variantsEnd),
      kind: c.kind,
      color: c.color,
    }))
    expect(found).toEqual([
      { word: 'md:hover:bg-red-500', variants: 'md:hover:', kind: 'color', color: '#fb2c36' },
      { word: '!flex', variants: '', kind: 'layout', color: undefined },
      { word: 'bg-brand', variants: '', kind: 'own', color: '#ff6600' },
    ])
  })

  test('only the class strings that begin in the stretch asked for', () => {
    const view = `<i className="flex">\n${'x\n'.repeat(100)}<i className="p-4">`
    const late = view.lastIndexOf('<i')
    expect(classesIn(index, view, late).map((c) => view.slice(c.start, c.end))).toEqual(['p-4'])
  })
})
