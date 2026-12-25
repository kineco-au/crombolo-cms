/**
 * Story 807: what a page's head says, read from the page as it was sent: what is in it and what only
 * looks to be, which component's comments are round it, what is missing, and where structured data
 * that does not parse stops. Then what the panel lists of it.
 */
import { describe, expect, test } from 'bun:test'
import type { ReportHead } from '@crombolo/common'
import { languageVersions } from '@crombolo/render'
import { jsonStop, jsonStopAt } from '../packages/server/src/json-stop.ts'
import { readHead } from '../packages/server/src/report-head.ts'

const page = (head: string, body = '<body><h1>Home</h1></body>') =>
  `<!DOCTYPE html><!--c:1--><html lang="en"><head>${head}</head>${body}</html><!--/c:1-->`
const WHOLE =
  '<title>Home</title><meta name="description" content="Bread"><link rel="canonical" href="/">'
const said = ({ entries }: ReportHead) =>
  entries.map(({ kind, name, value }) => [kind, ...(name ? [name] : []), value])
const missing = ({ missing }: ReportHead) =>
  missing.map((one) => (one.kind === 'language' ? one.culture : one.kind))

describe('what the head holds', () => {
  test('is each thing with the component whose comments are nearest round it', async () => {
    const head = await readHead(
      page(
        `<title>Home</title><!--c:2--><meta name="description" content="Bread"><!--c:3--><meta property="og:title" content="Home"><!--/c:3--><meta name="twitter:card" content="summary"><!--/c:2--><link rel="canonical" href="https://a.example/"><!--c:4--><link rel="alternate" hreflang="es" href="/es"><script type="application/ld+json">{"@type":"Bakery"}</script><!--/c:4-->`,
      ),
    )
    expect(head.missing).toEqual([])
    expect(head.entries).toEqual([
      { kind: 'title', value: 'Home', by: 1 },
      { kind: 'description', value: 'Bread', by: 2 },
      { kind: 'sharing', name: 'og:title', value: 'Home', by: 3 },
      { kind: 'sharing', name: 'twitter:card', value: 'summary', by: 2 },
      { kind: 'canonical', value: 'https://a.example/', by: 1 },
      { kind: 'language', name: 'es', value: '/es', by: 4 },
      { kind: 'structuredData', value: 'Bakery', by: 4 },
    ])
    expect((await readHead('<title>Home</title>')).entries).toEqual([
      { kind: 'title', value: 'Home', by: null },
    ])
  })

  test('is read in any order, case, quotes and entities, as text and not as markup', async () => {
    const head = await readHead(
      page(`<TITLE>
        Fish &amp; chips &lt;b&gt; <i>now</i> &#8212; &#x41;</TITLE>
        <META content='a "b" &quot;c&quot; &amp;amp;' NAME=Description>
        <link href=/x?a=1&amp;b=2 rel="nofollow CANONICAL">`),
    )
    expect(said(head)).toEqual([
      ['title', 'Fish & chips <b> <i>now</i> — A'],
      ['description', 'a "b" "c" &amp;'],
      ['canonical', '/x?a=1&b=2'],
    ])
  })

  test('is not what only looks like a tag, or is in the page’s body', async () => {
    const decoys = `<!-- <title>no</title> --><script>document.write('<title>no</title><meta name="description" content="no">')</script><style>/* <link rel="canonical" href="/no"> */</style><template><title>no</title><meta name="description" content="no"><script type="application/ld+json">{no</script><div>no</div></template><noscript><meta name="description" content="no"></noscript><link rel="alternate" type="application/rss+xml" hreflang="es" href="/feed"><meta name="viewport" content="no">`
    const outside =
      '<body><title>no</title><meta name="description" content="no"><link rel="canonical" href="/no"></body>'
    const head = await readHead(page(decoys, outside))
    expect(head.entries).toEqual([])
    expect(missing(head)).toEqual(['title', 'description', 'canonical'])
    expect(said(await readHead(page(`${decoys}<title>Home</title>`, outside)))).toEqual([
      ['title', 'Home'],
    ])
  })

  test('ends where a browser starts the body, and not at a tag that says so', async () => {
    const early = await readHead(page(`<title>Home</title><div>box</div>${WHOLE}`))
    expect(said(early)).toEqual([['title', 'Home']])
    expect(said(await readHead(page(`<title>Home</title>stray${WHOLE}`)))).toEqual([
      ['title', 'Home'],
    ])
    expect(missing(await readHead(`<!DOCTYPE html>${WHOLE}<h1>No head tag</h1>`))).toEqual([])
    expect(missing(await readHead(`<html><head></head>${WHOLE}<body></body></html>`))).toEqual([])
  })

  test('withholds a value whose name says secret', async () => {
    const head = await readHead(page('<meta property="fb:access_token" content="sk-1">'))
    expect(said(head)).toEqual([['sharing', 'fb:access_token', { $: 'withheld' }]])
  })
})

describe('what is missing', () => {
  const versions = (...cultures: string[]) =>
    languageVersions(
      cultures.map((culture, index) => ({ culture, url: index === 0 ? '/' : `/${culture}` })),
      'https://a.example',
    )
  const links = (...pairs: Array<[string, string]>) =>
    pairs.map(([tag, href]) => `<link rel="alternate" hreflang="${tag}" href="${href}">`).join('')

  test('is a title, description or canonical address that is not there or is empty', async () => {
    expect(missing(await readHead(page(WHOLE)))).toEqual([])
    const empty =
      '<title> </title><meta name="description" content=""><link rel="canonical" href="">'
    for (const head of ['', empty]) {
      const read = await readHead(page(head))
      expect(missing(read)).toEqual(['title', 'description', 'canonical'])
      expect(read.entries).toEqual([])
    }
  })

  test('is each of the page’s languages with no link, where it has two or more', async () => {
    const of = async (head: string, ...cultures: string[]) =>
      missing(await readHead(page(WHOLE + head), versions(...cultures)))
    expect(await of('', 'en-US')).toEqual([])
    expect(await of('', 'en-US', 'es')).toEqual(['en-US', 'es'])
    expect(await of(links(['EN-us', 'https://live.example/']), 'en-US', 'es')).toEqual(['es'])
    // By a broader tag, where one language alone could be meant, or by the address.
    const broad = links(['en', 'https://live.example/'], ['es', 'https://live.example/es'])
    expect(await of(broad, 'en-US', 'es')).toEqual([])
    expect(await of(broad, 'en-US', 'en-AU')).toEqual(['en-US', 'en-AU'])
    expect(await of(links(['zh-Hans', '/zh-CN'], ['en', '/']), 'en', 'zh-CN')).toEqual([])
    // `x-default` names no language.
    expect(await of(links(['x-default', '/'], ['es', '/es']), 'en-US', 'es')).toEqual(['en-US'])
  })

  test('is structured data that does not parse, by where it stops and who wrote it', async () => {
    const script = (text: string) => `<script type="Application/LD+JSON">${text}</script>`
    const head = await readHead(
      page(
        `${WHOLE}<!--c:5-->${script('\n{\n  "@type": "Bakery",\n  "name": "Harbour" Bakery"\n}\n')}<!--/c:5-->${script('{"@graph":[{"@type":"WebSite"},{"@type":["Store","Bakery"]},{"@type":"WebSite"}]}')}`,
      ),
    )
    expect(head.missing).toEqual([{ kind: 'structuredData', line: 3, column: 21, by: 5 }])
    expect(head.entries.at(-1)).toEqual({
      kind: 'structuredData',
      value: 'WebSite, Store, Bakery',
      by: 1,
    })
    // Text drawn as text, as JSX writes it, is not JSON.
    const escaped = await readHead(page(`${WHOLE}${script('{&quot;@type&quot;:1}')}`))
    expect(escaped.missing).toEqual([{ kind: 'structuredData', line: 1, column: 2, by: 1 }])
  })
})

describe('where JSON stops', () => {
  test('is nowhere for what JSON.parse takes, and somewhere for all it refuses', () => {
    const texts = [
      ...['{}', '[]', ' [1, -2.5e+3, "a\\u00e9\\n", {"b": [null, true, false]}] ', '0', '"\u007f"'],
      ...['', ' ', '{', '[', '[1,]', '{"a":1,}', '{a:1}', "{'a':1}", '{"a" 1}', '{"a":}', '01'],
      ...['1.', '-', '.5', '1e', 'nul', 'TRUE', '[1 2]', '{"a":1]', '"a', '"\\x"', '"\\u12"'],
      ...['"a\nb"', '{} {}', '1 // no', '\u00a0{}', '[}', '{"a":1 "b":2}', '{,}', '[,1]'],
    ]
    for (const text of texts) {
      let parses = true
      try {
        JSON.parse(text)
      } catch {
        parses = false
      }
      expect([text, jsonStop(text) === undefined]).toEqual([text, parses])
    }
    expect(jsonStop('['.repeat(200_000))).toBe(200_000)
  })

  test('is told by line and column, from the first line with something on it', () => {
    expect(jsonStopAt('\n \n{\n"a": 1,\n}')).toEqual({ line: 3, column: 1 })
    expect(jsonStopAt('{"a": undefined}')).toEqual({ line: 1, column: 7 })
    expect(jsonStopAt('\n\n')).toEqual({ line: 1, column: 1 })
    expect(jsonStopAt('{}')).toBeUndefined()
  })
})

describe('the panel’s Head', () => {
  // biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
  const load = async () => (await import(HEAD)) as any
  const HEAD = '../packages/backoffice-host/plugin/developer-tools-head-model.js'
  const drawing = (id: number) => ({ id, props: {}, ms: 1, empty: false })
  const components = [
    {
      name: 'Layout',
      file: 'components/shared/layout.tsx',
      drawings: [drawing(1)],
      children: [
        { name: 'Seo', file: 'components/shared/seo.tsx', drawings: [drawing(2)], children: [] },
        { name: 'Tags', file: null, extension: 'acme', drawings: [drawing(3)], children: [] },
      ],
    },
  ]

  test('lists what is missing, then the rest in one order, each with who wrote it', async () => {
    const { headRows } = await load()
    const head: ReportHead = {
      missing: [
        { kind: 'description' },
        { kind: 'language', culture: 'es', name: 'Spanish' },
        { kind: 'language', culture: 'fr' },
        { kind: 'structuredData', line: 7, column: 3, by: 2 },
      ],
      entries: [
        { kind: 'structuredData', value: 'Bakery', by: 2 },
        { kind: 'sharing', name: 'og:title', value: 'Home', by: 2 },
        { kind: 'sharing', name: 'fb:app_id', value: '1', by: 3 },
        { kind: 'sharing', name: 'og:image', value: '/a.png', by: 2 },
        { kind: 'sharing', name: 'og:image', value: '/b.png', by: 2 },
        { kind: 'language', name: 'en', value: '/', by: 1 },
        { kind: 'canonical', value: 'https://a.example/', by: 1 },
        { kind: 'title', value: '<b>Home</b>', by: null },
      ],
    }
    const layout = { name: 'Layout', href: expect.stringContaining('%2Fshared%2Flayout') }
    const seo = { name: 'Seo', href: expect.stringContaining('%2Fshared%2Fseo') }
    const tags = { name: 'Tags', href: undefined }
    expect(headRows({ components, head })).toEqual({
      missing: [
        { label: 'Description' },
        { label: 'Link to Spanish' },
        { label: 'Link to fr' },
        { label: 'Structured data', broken: 'Stops at line 7', by: seo },
      ],
      rows: [
        { label: 'Title', text: '<b>Home</b>', mono: false, by: undefined },
        { label: 'Canonical', text: 'https://a.example/', mono: true, by: layout },
        { label: 'Languages', pairs: [['en', '/']], by: layout },
        { label: 'Sharing', names: ['og:title', 'og:image'], by: seo },
        { label: 'Sharing', names: ['fb:app_id'], by: tags },
        { label: 'Structured data', text: 'Bakery', mono: false, by: seo },
      ],
    })
    expect(headRows({ components })).toEqual({ missing: [], rows: [] })
  })
})
