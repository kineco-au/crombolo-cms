/**
 * Story 827: the script an app's page loads in the back office's preview window. It answers that window
 * alone, watches nothing until it is spoken to, and finds the page's parts by the words, pictures and
 * names it is given.
 */
import { describe, expect, test } from 'bun:test'
import {
  DEVELOPER_MESSAGE,
  pageIn,
} from '../packages/backoffice-host/plugin/developer-tools-frame.js'
import { PAGE_TOOLS_SCRIPT } from '../packages/server/src/app-page-script.ts'
import { type TinyElement, tinyDocument, tinyPage } from './support/tiny-dom.ts'

// biome-ignore lint/suspicious/noExplicitAny: stand-ins for a browser's own objects
type Loose = any

const OFFICE = 'https://office.example.com'
const APP = 'https://app.example.com'
const PAGE = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const ONE = '33333333-3333-4333-8333-333333333333'
const TWO = '44444444-4444-4444-8444-444444444444'

function app(html: string, { framed = true, ancestors = [OFFICE] as string[] | undefined } = {}) {
  const root = tinyPage(html)
  const { document, middleOf } = tinyDocument(root, `${OFFICE}/crombolo/page-tools.js`)
  const listeners = new Map<string, Array<(event: Loose) => void>>()
  const sent: Loose[][] = []
  const parent = { postMessage: (...all: Loose[]) => sent.push(all) }
  let reloads = 0
  let observing = 0
  let change = () => {}
  const window: Loose = {
    innerWidth: 800,
    innerHeight: 6000,
    scrollX: 0,
    scrollY: 0,
    location: {
      href: `${APP}/shop`,
      pathname: '/shop',
      ancestorOrigins: ancestors,
      reload: () => {
        reloads++
      },
    },
    addEventListener: (type: string, one: (event: Loose) => void) =>
      listeners.set(type, [...(listeners.get(type) ?? []), one]),
  }
  window.parent = framed ? parent : window
  new Function(
    'window',
    'document',
    'MutationObserver',
    'requestAnimationFrame',
    PAGE_TOOLS_SCRIPT,
  )(
    window,
    document,
    class {
      constructor(then: () => void) {
        change = then
      }
      observe() {
        observing++
      }
    },
    (then: () => void) => then(),
  )
  const fire = (type: string, event: Loose) => {
    for (const one of listeners.get(type) ?? [])
      one({ type, stopImmediatePropagation() {}, preventDefault() {}, ...event })
  }
  const say = (does: string, more = {}, event = {}) =>
    fire('message', {
      origin: OFFICE,
      source: parent,
      data: { crombolo: DEVELOPER_MESSAGE, does, ...more },
      ...event,
    })
  const said = (does: string) => sent.filter(([data]) => data.does === does).map(([data]) => data)
  /** The number a click on this element says. */
  const click = (selector: string) => {
    const node = root.querySelector(selector) as TinyElement
    const text = [...node.below()].find((one) => middleOf(one) >= 0) ?? node
    fire('click', { clientX: 5, clientY: middleOf(text), detail: 1 })
    return said('pick').at(-1)?.id
  }
  return {
    root,
    listeners,
    sent,
    say,
    said,
    click,
    fire,
    changed: () => change(),
    counts: () => ({ reloads, observing }),
  }
}

const SHOP = `<head><title>Shop</title><meta name="description" content="Bread"></head>
<body><header><a href="/other">Our other page</a></header><main>
<h1>Fresh   bread</h1>
<ul><li id="one"><b>Open</b><p id="monday">Closed on Monday</p></li><li id="two"><b>Open</b><p>Closed on Friday</p></li></ul>
<p id="round">Baked <a href="/x">every day</a> by hand</p>
<i>Open</i>
<img src="/_next/image?url=%2Fmedia%2Floaf.jpg&w=640">
<em>nobody’s words</em>
</main></body>`

const PARTS = {
  parts: [
    { id: 1, text: 'Fresh bread', at: [PAGE] },
    { id: 2, text: 'Open', at: [PAGE, ONE] },
    { id: 3, text: 'Closed on Monday', at: [PAGE, ONE] },
    { id: 4, text: 'Open', at: [PAGE, TWO] },
    { id: 5, text: 'Closed on Friday', at: [PAGE, TWO] },
    { id: 6, text: 'Baked every day by hand', at: [PAGE] },
    { id: 7, picture: 'https://cdn.example.com/media/loaf.jpg', at: [PAGE] },
    { id: 8, text: 'Our other page', at: [OTHER] },
    { id: 9, text: 'Not on this page', at: [PAGE] },
  ],
  wholes: [
    { id: 20, at: [PAGE, ONE] },
    { id: 21, at: [PAGE, TWO] },
    { id: 22, at: [OTHER] },
  ],
  named: [],
}

describe('outside the back office’s preview', () => {
  test('it says nothing and listens for nothing', () => {
    for (const where of [{ framed: false }, { ancestors: ['https://elsewhere.example.com'] }]) {
      const { listeners, sent, counts } = app(SHOP, where)
      expect(sent).toEqual([])
      expect(listeners.size).toBe(0)
      expect(counts().observing).toBe(0)
    }
  })

  test('in a frame no browser tells of, it speaks to the back office’s origin alone', () => {
    const { sent, listeners, counts } = app(SHOP, { ancestors: undefined })
    expect(sent.map(([, origin]) => origin)).toEqual([OFFICE])
    expect([...listeners.keys()].sort()).toEqual(['message', 'pageshow'])
    expect(counts().observing).toBe(0)
  })
})

describe('in it', () => {
  test('it says which page it is on, and answers its own window at that origin alone', () => {
    const { say, said, sent, counts } = app(
      `<head><title>Shop</title></head><body data-crombolo-item="${PAGE}"><h1 data-crombolo-field="heading">Hi</h1></body>`,
    )
    expect(said('ready')[0].page).toEqual({
      path: '/shop',
      item: PAGE,
      names: [
        { item: PAGE, field: null },
        { item: PAGE, field: 'heading' },
      ],
      head: [{ tag: 'title', attributes: {}, text: 'Shop' }],
    })
    say('hello', {}, { origin: 'https://elsewhere.example.com' })
    say('hello', {}, { source: {} })
    say('hello', {}, { data: { does: 'hello' } })
    expect(sent.length).toBe(1)
    expect(counts().observing).toBe(0)
    say('hello')
    expect(said('ready').length).toBe(2)
    expect(counts().observing).toBe(1)
    say('reload')
    expect(counts().reloads).toBe(1)
    expect(sent.every(([, origin]) => origin === OFFICE)).toBe(true)
  })

  test('a click says the field whose words or picture it is on', () => {
    const { say, click, said } = app(SHOP)
    say('parts', PARTS)
    say('mode', { mode: 'fields' })
    expect(click('h1')).toBe(1)
    expect(click('[id="round"]')).toBe(6)
    expect(click('a[href="/x"]')).toBe(6)
    expect(click('img')).toBe(7)
    expect(click('header')).toBe(8)
    expect(said('drawn').at(-1).ids).not.toContain(9)
  })

  test('the same words twice are the nearest block’s, and are nobody’s where no block is near', () => {
    const { say, click } = app(SHOP)
    say('parts', PARTS)
    say('mode', { mode: 'fields' })
    expect(click('[id="one"]')).toBe(2)
    expect(click('[id="two"]')).toBe(4)
    expect(click('i')).toBeNull()
    expect(click('em')).toBeNull()
  })

  test('altered words are their block’s', () => {
    const { say, click } = app(SHOP.replace('Closed on Monday', 'CLOSED: Monday'))
    say('parts', {
      ...PARTS,
      parts: [{ id: 2, text: 'Open', at: [PAGE, ONE] }, ...PARTS.parts.slice(4)],
    })
    say('mode', { mode: 'fields' })
    expect(click('[id="monday"]')).toBe(20)
  })

  test('what the app names is what it says it is, whatever its words', () => {
    const { say, said, click } = app(
      `<body><main><h1 data-crombolo-field="heading">Closed on Monday</h1><div data-crombolo-item="${TWO.toUpperCase()}"><b>Open</b></div></main></body>`,
    )
    expect(said('ready')[0].page.names).toEqual([
      { item: null, field: 'heading' },
      { item: TWO, field: null },
    ])
    say('parts', {
      ...PARTS,
      named: [
        { id: 30, at: [PAGE] },
        { id: 21, at: [PAGE, TWO] },
      ],
    })
    say('mode', { mode: 'fields' })
    expect(click('h1')).toBe(30)
    expect(click('b')).toBe(4)
  })

  test('a page the app draws in place is told again', async () => {
    const { say, said, root, changed } = app(SHOP)
    say('hello')
    const before = said('ready').length
    ;(root.querySelector('title') as TinyElement).textContent = 'About'
    changed()
    await Bun.sleep(350)
    expect(said('ready').length).toBe(before + 1)
    expect(said('ready').at(-1).page.head[0].text).toBe('About')
  })
})

describe('the back office’s side, for an app', () => {
  const REPORT = '0b4c1f0e-1111-4222-8333-444455556666'
  const joined = (apps = [APP, 'https://second.example.com']) => {
    const heard: unknown[][] = []
    const sent: unknown[][] = []
    let receive: (event: Loose) => void = () => {}
    const frame = {
      src: `${OFFICE}/x?in=app`,
      contentWindow: { postMessage: (...all: unknown[]) => sent.push(all) },
    }
    const page = pageIn(
      {
        frame: () => frame,
        apps,
        ready: (id: string) => heard.push(['ready', id]),
        over: () => {},
        pick: () => {},
        pickField: (id: number | null) => heard.push(['pick', id]),
        readyApp: (said: object, visit: string) => heard.push(['app', said, visit]),
        drawn: (ids: number[]) => heard.push(['drawn', ids]),
      } as Loose,
      { addEventListener: (_: string, one: typeof receive) => (receive = one) } as Loose,
    )
    const from = (does: string, more = {}, event = {}) =>
      receive({
        origin: APP,
        source: frame.contentWindow,
        data: { crombolo: DEVELOPER_MESSAGE, does, ...more },
        stopImmediatePropagation() {},
        ...event,
      })
    return { page, heard, sent, from }
  }

  test('hears the site’s apps in its own frame alone, and takes numbers and words from them', () => {
    const { heard, from } = joined()
    from('ready', { page: { path: '/' }, visit: 'v' })
    from('drawn', { ids: [1, '2', -3, 4] })
    from('pick', { id: 1, field: true })
    const all = [
      ['app', { path: '/' }, 'v'],
      ['drawn', [1, 4]],
      ['pick', 1],
    ]
    expect(heard).toEqual(all)
    from('ready', { page: { path: '/' } }, { origin: OFFICE })
    from('ready', { page: { path: '/' } }, { origin: 'https://elsewhere.example.com' })
    from('ready', { page: { path: '/' } }, { source: {} })
    from('ready', { report: REPORT })
    from('ready', { page: 'words' })
    from('pick', { id: '1', field: true })
    expect(heard).toEqual(all)
  })

  test('greets each app’s origin, then speaks to the one that answered', () => {
    const { page, sent, from } = joined()
    page.hello()
    expect(sent.map(([, origin]) => origin)).toEqual([APP, 'https://second.example.com'])
    sent.length = 0
    from('ready', { page: {} })
    page.parts({ parts: [], wholes: [], named: [] })
    page.mode('fields')
    page.reload()
    expect(sent.map(([, origin]) => origin)).toEqual([APP, APP, APP])
  })

  test('without an app, a page’s own words are nobody’s', () => {
    const { heard, from } = joined(undefined as never)
    from('ready', { page: { path: '/' } }, { origin: OFFICE })
    expect(heard.filter(([kind]) => kind === 'app')).toEqual([])
  })
})
