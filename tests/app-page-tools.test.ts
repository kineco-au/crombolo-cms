/** Story 827: what an app says of its page, read as words, and what it is told to look for. */
import { describe, expect, test } from 'bun:test'
import {
  appPageFrom,
  appParts,
  type HeadTag,
  headHtml,
  headWords,
  piecesOf,
} from '../packages/server/src/app-page-tools.ts'

const ID = '11111111-1111-4111-8111-111111111111'
const BLOCK = '22222222-2222-4222-8222-222222222222'

describe('what the app says', () => {
  test('is kept as far as it is what was asked for', () => {
    const page = appPageFrom(
      JSON.stringify({
        id: ID.toUpperCase(),
        path: '/shop',
        culture: '',
        names: [{ item: 'x', field: 'heading' }, { field: '<b>' }, 7, { item: ID, field: 'a.b' }],
        head: [
          { tag: 'title', text: 'Shop', attributes: { onload: 'x()' } },
          { tag: 'meta', attributes: { name: 'description', content: 5, style: 'x' } },
          { tag: 'iframe', text: '' },
          null,
        ],
      }),
    )
    expect(page).toEqual({
      path: '/shop',
      item: null,
      names: [
        { item: '', field: 'heading' },
        { item: null, field: null },
        { item: null, field: null },
        { item: ID, field: 'a.b' },
      ],
      head: [
        { tag: 'title', text: 'Shop', attributes: {} },
        { tag: 'meta', text: '', attributes: { name: 'description' } },
      ],
      opened: { key: ID, culture: null },
    })
    const huge = JSON.stringify({ id: ID, path: '/', more: 'x'.repeat(1_000_001) })
    for (const other of ['', 'null', '[]', `{"id":"${ID}"}`, `{"id":"${ID}","path":"x"}`, huge])
      expect(appPageFrom(other)).toBeUndefined()
  })

  test('of its head is words, never markup', () => {
    const head: HeadTag[] = [
      { tag: 'title', attributes: {}, text: 'A </title><b>' },
      { tag: 'meta', attributes: { name: 'description', content: '"><script>' }, text: '' },
      { tag: 'script', attributes: { type: 'application/ld+json' }, text: '{"a":"</script>"}' },
    ]
    expect(headHtml(head)).toBe(
      '<html><head><title>A &lt;/title&gt;&lt;b&gt;</title>' +
        '<meta name="description" content="&quot;&gt;&lt;script&gt;">' +
        '<script type="application/ld+json">{"a":"\\u003c/script>"}</script></head></html>',
    )
    expect(headWords(head)).toEqual(['A </title><b>', '"><script>'])
  })
})

describe('what the app is told to look for', () => {
  test('is each paragraph of markup on its own', () => {
    expect(
      piecesOf('<p>Fish &amp; <b>chips</b></p><ul><li>One</li><li> Two\n more </li></ul><p></p>'),
    ).toEqual(['Fish & chips', 'One', 'Two more'])
  })

  test('is what this person may open, but for secrets, the head’s own fields and bare figures', () => {
    const target = (blocks: string[] = []) => ({
      kind: 'page' as const,
      key: ID,
      culture: null,
      page: 'Shop',
      blocks: blocks.map((key) => ({ key, name: 'Note', field: 'f' })),
      field: 'f',
      name: 'Heading',
    })
    const said = (words: string, mark = 1, alias = 'heading', as = 'text' as const) => ({
      as,
      words,
      alias,
      mark,
    })
    const answer = appParts(
      {
        said: [
          said('Fresh  bread'),
          said('One line\nand another', 2),
          { ...said('<p>Hello</p><p>There</p>'), as: 'markup' },
          { ...said('/media/loaf.jpg'), as: 'picture' },
          said('not yours', 9),
          said('hidden', 1, 'apiSecret'),
          said('for engines', 1, 'seoDescription'),
          said('12'),
          said('2024'),
          said('<p>raw</p>'),
        ],
        wholes: new Map([
          [BLOCK, 2],
          ['other', 9],
        ]),
        named: [1, undefined, 9],
      },
      { targets: [target(), target([BLOCK])], marks: { 1: 0, 2: 1 } } as never,
    )
    expect(answer).toEqual({
      parts: [
        { id: 1, text: 'Fresh bread', at: [ID] },
        { id: 2, text: 'One line and another', at: [ID, BLOCK] },
        { id: 2, text: 'One line', at: [ID, BLOCK] },
        { id: 2, text: 'and another', at: [ID, BLOCK] },
        { id: 1, text: 'Hello', at: [ID] },
        { id: 1, text: 'There', at: [ID] },
        { id: 1, picture: '/media/loaf.jpg', at: [ID] },
        { id: 1, text: '2024', at: [ID] },
      ],
      wholes: [{ id: 2, at: [ID, BLOCK] }],
      named: [{ id: 1, at: [ID] }, null, null],
    })
  })
})
