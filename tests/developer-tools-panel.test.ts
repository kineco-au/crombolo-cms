/**
 * Stories 800 to 803: what the developer tools' panel shows of a report and of a preview's posts,
 * what it has selected as the page is pointed at and drawn again, and who it and the page's script
 * listen to. No browser: the page's script runs here against the few parts of a document it reads.
 */
import { describe, expect, test } from 'bun:test'
import {
  type DeveloperReport,
  isInformation,
  LINES_KEPT,
  type ReportComponent,
  type ReportDrawing,
  type ReportLine,
  type ReportLogs,
  type ReportPost,
} from '@crombolo/common'
import {
  DEVELOPER_SCRIPT,
  DEVELOPER_MESSAGE as PAGE_MESSAGE,
} from '../packages/server/src/developer-page.ts'

const PLUGIN = '../packages/backoffice-host/plugin'
// biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
type Loose = any
const model = (await import(`${PLUGIN}/developer-tools-model.js`)) as Loose
const activity = (await import(`${PLUGIN}/developer-tools-activity-model.js`)) as Loose
const { logsOf } = (await import(`${PLUGIN}/developer-tools-logs-model.js`)) as Loose
const { dataShown } = (await import(`${PLUGIN}/developer-tools-data-model.js`)) as Loose
const { DeveloperToolsState } = (await import(`${PLUGIN}/developer-tools-state.js`)) as Loose
const { DEVELOPER_MESSAGE, originOfFrame, pageIn } = (await import(
  `${PLUGIN}/developer-tools-frame.js`
)) as Loose

const drawing = (id: number, more: Partial<ReportDrawing> = {}): ReportDrawing => ({
  id,
  placed: true,
  within: null,
  by: null,
  props: {},
  ms: 2,
  empty: false,
  ...more,
})
const component = (
  name: string,
  drawings: ReportDrawing[],
  children: ReportComponent[] = [],
  more: Partial<ReportComponent> = {},
): ReportComponent => ({
  name,
  kind: 'component',
  file: `components/${name}.tsx`,
  drawings,
  children,
  ...more,
})

const CARDS = ['Sourdough', 'Rye', 'Croissant']
/** The page of the drawing: a list of cards, a form, a part, an island and one that drew nothing. */
const report = (more: Partial<DeveloperReport> = {}, cards = CARDS): DeveloperReport => {
  const page = component(
    'homePage',
    [
      drawing(3, {
        within: 1,
        ms: 171,
        of: { kind: 'page', key: 'h', type: 'homePage', typeName: 'Home page', name: 'Home' },
      }),
    ],
    [
      component(
        'ProductList',
        [drawing(4, { within: 3, ms: 41 })],
        [
          component(
            'ProductCard',
            cards.map((title, index) =>
              drawing(5 + index, {
                within: 4,
                props: { title, price: 6.5, apiKey: { $: 'withheld' }, children: { $: 'content' } },
                of: { kind: 'block', key: `c${index}`, type: 'card', typeName: 'Product card' },
              }),
            ),
            [component('Price', [drawing(20, { within: 6 })])],
          ),
        ],
        { kind: 'block' },
      ),
      component('SignUpForm', [drawing(9, { within: 3, ms: 3 })], [], { kind: 'form' }),
      component('LatestNews', [drawing(10, { within: 3, ms: 96 })], [], { kind: 'part' }),
      component('StoreMap', [drawing(11, { within: 3, ms: 4 })], [], { kind: 'island' }),
      component(
        'SeasonalBanner',
        [drawing(12, { within: 3, ms: 0, empty: true, placed: false })],
        [],
        { kind: 'block' },
      ),
    ],
    { kind: 'template' },
  )
  return {
    version: 1,
    id: 'r1',
    made: '2026-01-01T00:00:00Z',
    page: { key: 'h', name: 'Home', type: 'homePage', culture: null, url: '/' },
    workspace: null,
    status: 'drawn',
    ms: 184,
    components: [
      component(
        'Layout',
        [drawing(1, { ms: 184 })],
        [
          component(
            'Header',
            [drawing(2, { within: 1 })],
            [component('Logo', [drawing(21, { within: 2 })])],
          ),
          page,
        ],
        { kind: 'layout' },
      ),
    ],
    ...more,
  } as DeveloperReport
}

const rows = (of: DeveloperReport, opened = new Map()) =>
  model
    .rowsOf(model.treeOf(of), opened)
    .map(({ node, depth, open }: Loose) =>
      [
        ' '.repeat(depth),
        node.children.length > 0 ? (open ? '- ' : '+ ') : '',
        node.name,
        node.kind ? ` ${node.kind}` : '',
        node.ms === undefined ? '' : `, ${model.timeWords(node.ms)}`,
      ].join(''),
    )
const keyOf = (of: DeveloperReport, id: number) =>
  model.byDrawing(model.treeOf(of), id).at(-1).key as string
const nodeOf = (of: DeveloperReport, id: number) => model.byDrawing(model.treeOf(of), id).at(-1)

describe('the tree', () => {
  test('is what drew the page, a repeated component one closed row', () => {
    expect(rows(report())).toEqual([
      '- Layout layout, 184 ms',
      ' + Header, 2 ms',
      ' - homePage template, 171 ms',
      '  - ProductList block, 41 ms',
      '   + ProductCard × 3, 6 ms',
      '  SignUpForm form, 3 ms',
      '  LatestNews deferred, 96 ms',
      '  StoreMap island',
      '  SeasonalBanner block, 0 ms',
    ])
  })

  test('opened, names each of a list, with what that one drew', () => {
    const list = keyOf(report(), 6).replace(/\[\d\]$/, '')
    const opened = new Map([
      [list, true],
      [`${list}[1]`, true],
    ])
    expect(rows(report(), opened).slice(4, 9)).toEqual([
      '   - ProductCard × 3, 6 ms',
      '    Sourdough, 2 ms',
      '    - Rye, 2 ms',
      '     Price, 2 ms',
      '    Croissant, 2 ms',
    ])
    const untitled = report({}, ['', 'Rye'])
    expect(rows(untitled, opened)[5]).toBe('    ProductCard 1, 2 ms')
  })

  test('says what a component is', () => {
    const of = report()
    const tree = model.treeOf(of)
    const card = nodeOf(of, 6)
    const list = model.byKey(tree, card.key.replace(/\[\d\]$/, '')).at(-1)
    expect(model.detailsOf(list, of)).toEqual({
      title: 'ProductCard',
      file: 'components/ProductCard.tsx',
      href: expect.stringContaining('partial-view/edit/'),
      drew: 'Product card, a block on Home',
      time: '6 ms for 3',
      props: [
        ['title', 'Sourdough'],
        ['price', 6.5],
        ['apiKey', { $: 'withheld' }],
      ],
    })
    expect(model.detailsOf(card, of)).toMatchObject({ time: '2 ms' })
    expect(model.detailsOf(card, of).props[0]).toEqual(['title', 'Rye'])
    expect(model.detailsOf(nodeOf(of, 3), of).drew).toBe('Home · Home page')
    expect(model.detailsOf(nodeOf(of, 12), of)).toMatchObject({ drew: 'Nothing', time: undefined })
    expect(model.detailsOf(nodeOf(of, 10), of)).toMatchObject({ drew: undefined, time: '96 ms' })
    expect(model.fileHref('node_modules/x/card.tsx')).toBeUndefined()
    expect(model.fileHref(null)).toBeUndefined()
  })

  test('says what threw, and gives it no time', () => {
    const of = report({
      status: 'failed',
      error: { message: 'No url' },
      components: [
        component('ProductCard', [drawing(1, { threw: 'No url', empty: true })], [], {
          kind: 'block',
        }),
      ],
    })
    expect(model.threwWords(of)).toEqual(['ProductCard threw: No url'])
    expect(rows(of)).toEqual(['ProductCard block'])
    expect(model.threwWords(report())).toEqual([])
    expect(model.threwWords({ ...of, components: [] })).toEqual(['No url'])
  })

  test('writes a value on one line', () => {
    const said = (value: unknown) => model.valueText(value)
    expect(said('Sour "dough"')).toBe('"Sour \\"dough\\""')
    expect(said({ url: '/media/a.jpg', alt: '' })).toBe('{ url: "/media/a.jpg", alt: "" }')
    expect(said([1, null, true, { 'a b': {} }])).toBe('[1, null, true, { "a b": {} }]')
    expect(said({ $: 'withheld' })).toBe('Withheld')
    expect(said({ $: 'page', name: 'Shop' })).toBe('(page "Shop")')
    expect(said([1, { $: 'more', count: 12 }])).toBe('[1, …12 more]')
  })
})

describe('the data', () => {
  const own = (alias: string, value: unknown, more: object = {}) => ({
    alias,
    value,
    from: 'own',
    culture: null,
    ...more,
  })
  const data = {
    properties: [
      own('title', 'Fresh every morning', { culture: 'es-ES' }),
      own('heroImage', { $: 'media', name: 'Harbour', url: '/media/harbour.jpg' }),
      own('seoDescription', 'Baked daily.', { from: 'language', culture: 'en-US' }),
      own('phone', '555', { from: 'ancestor', page: 'Shop' }),
      { alias: 'showBanner', value: true, from: 'default' },
      own('blocks', { $: 'blocks', count: 5 }),
      own('supplierToken', { $: 'withheld' }),
      { alias: 'note', value: null, from: 'nothing' },
    ],
    blocks: {
      c0: { type: 'card', properties: [own('title', 'Sourdough')] },
      c1: {
        type: 'card',
        properties: [own('price', 6.5)],
        settings: { type: 'style', properties: [own('colour', 'red')] },
      },
    },
    language: 'es-ES',
    visitor: null,
    settings: ['siteName', 'currency'],
    dictionary: [
      { key: 'nav.home', value: 'Inicio', wanted: 'es-ES', culture: 'es-ES' },
      { key: 'nav.shop', value: 'Shop', wanted: 'es-ES', culture: 'en-US' },
      { key: 'footer.legal', value: null, wanted: 'es-ES', culture: null },
    ],
  }
  const of = report({ data } as Partial<DeveloperReport>)
  const said = (rows: Loose[]) =>
    rows.map(({ name, text, source, tag }) => [name, text, source, tag].filter(Boolean).join(' | '))

  test('is the page’s, with where each value came from', () => {
    const { lists, render, words } = dataShown(of, undefined)
    expect(lists.map(({ title }: Loose) => title)).toEqual(['Home · Home page'])
    expect(said(lists[0].rows)).toEqual([
      'title | Fresh every morning | Spanish',
      'heroImage | /media/harbour.jpg | All languages',
      'seoDescription | Baked daily. | Fallback from English | fallback',
      'phone | 555 | Fallback from Shop | fallback',
      'showBanner | true | Default | default',
      'blocks | 5 blocks | All languages',
      'supplierToken | Withheld | All languages',
      'note | Nothing',
    ])
    expect(render).toEqual([
      { name: 'Language', text: 'Spanish (Spain)' },
      { name: 'Visitor', text: 'Signed out' },
      { name: 'Settings read', aliases: ['siteName', 'currency'] },
    ])
    expect(said(words)).toEqual([
      'nav.home | Inicio',
      'nav.shop | Shop | No words in Spanish | fallback',
      'footer.legal | Nothing | No words in Spanish | fallback',
    ])
    // A component that is no block leaves the page's shown.
    expect(dataShown(of, nodeOf(of, 9)).lists[0].title).toBe('Home · Home page')
  })

  test('is a selected block’s alone, or each of a list’s', () => {
    const one = dataShown(of, nodeOf(of, 6))
    expect(one).toMatchObject({ words: [], render: undefined })
    expect(one.lists.map(({ title, rows }: Loose) => [title, ...said(rows)])).toEqual([
      ['ProductCard · Product card', 'price | 6.5 | All languages'],
      ['Settings', 'colour | red | All languages'],
    ])
    const list = model.byKey(model.treeOf(of), nodeOf(of, 6).key.replace(/\[\d\]$/, '')).at(-1)
    expect(dataShown(of, list).lists.map(({ title }: Loose) => title)).toEqual([
      'ProductCard 1 · Product card',
      'ProductCard 2 · Product card',
      'Settings',
    ])
  })

  test('says a member’s groups, and names two of one language apart', () => {
    const two = {
      ...data,
      visitor: { groups: ['Trade customers'] },
      properties: [own('title', 'x', { culture: 'es-MX' })],
    }
    const { lists, render } = dataShown(
      report({ data: two } as Partial<DeveloperReport>),
      undefined,
    )
    expect(render[1].text).toBe('Member of Trade customers')
    expect(said(lists[0].rows)).toEqual(['title | x | Spanish (Mexico)'])
    expect(dataShown(report(), undefined).lists).toEqual([])
  })
})

describe('the panel’s place', () => {
  const storage = (kept?: string) => {
    let value = kept ?? null
    return {
      getItem: () => value,
      setItem: (_: string, given: string) => {
        value = given
      },
    }
  }

  test('is remembered, with its sizes', () => {
    const own = storage()
    expect(model.storedPanel(own)).toMatchObject({ place: 'side', side: 600, hover: false })
    expect(model.storedPanel(own).everything).toBe(false)
    const kept = { ...model.storedPanel(own), everything: true }
    model.storePanel({ ...kept, place: 'bottom', bottom: 280, hover: true }, own)
    expect(model.storedPanel(own)).toMatchObject({
      place: 'bottom',
      side: 600,
      bottom: 280,
      hover: true,
      everything: true,
    })
    for (const wrong of ['nonsense', 'null', '{"place":"top","side":"wide"}'])
      expect(model.storedPanel(storage(wrong))).toMatchObject({ place: 'side', side: 600 })
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(model.storedPanel(blocked).place).toBe('side')
    expect(() => model.storePanel({}, blocked)).not.toThrow()
  })

  test('leaves the page some room, and is sized by the keyboard', () => {
    expect(model.clampSize('side', 5000, 1200)).toBe(960)
    expect(model.clampSize('side', 10, 1200)).toBe(320)
    expect(model.clampSize('bottom', 600, 300)).toBe(160)
    expect(model.sizeForKey('side', 'ArrowLeft', 600, 1200)).toBe(616)
    expect(model.sizeForKey('bottom', 'ArrowDown', 360, 900)).toBe(344)
    expect(model.sizeForKey('side', 'End', 600, 1200)).toBe(960)
    expect(model.sizeForKey('side', 'ArrowUp', 600, 1200)).toBeUndefined()
  })
})

describe('what is selected', () => {
  const opened = async (
    options: { reports?: Record<string, DeveloperReport>; hover?: boolean } = {},
  ) => {
    const reports: Record<string, DeveloperReport> = options.reports ?? { r1: report() }
    const said: unknown[][] = []
    const hovers: boolean[] = []
    const state = new DeveloperToolsState({
      page: {
        mode: (mode: string) => said.push(['mode', mode]),
        outline: (shown: { label: string }[], more = {}) =>
          said.push(['outline', shown.map(({ label }) => label), more]),
      },
      read: async (id: string) => reports[id],
      changed: () => {},
      hover: options.hover ?? false,
      keepHover: (on: boolean) => hovers.push(on),
    })
    await state.ready('r1')
    const last = () => said.at(-1)
    return { state, said, last, hovers }
  }

  test('is outlined on the page, each drawing by its number', async () => {
    const { state, last } = await opened()
    state.select(keyOf(report(), 6).replace(/\[\d\]$/, ''))
    expect(last()).toEqual([
      'outline',
      ['ProductCard 1', 'ProductCard 2', 'ProductCard 3'],
      { scroll: true },
    ])
    expect(state.selected.name).toBe('ProductCard × 3')
    // One that drew nothing has no place to outline.
    state.select(keyOf(report(), 12))
    expect(last()).toEqual(['outline', [], { scroll: true }])
    // Pointing at another outlines that one, then the selected one again.
    state.point(keyOf(report(), 9))
    expect(last()?.[1]).toEqual(['SignUpForm'])
    state.point(undefined)
    expect(last()?.[1]).toEqual([])
    expect(state.selected.name).toBe('SeasonalBanner')
  })

  test('from the page while picking, opening the tree down to it', async () => {
    const { state, said, last } = await opened()
    state.pick(6)
    expect(state.selected).toBeUndefined()
    state.turn('pick')
    expect(said).toContainEqual(['mode', 'pick'])
    state.over(6)
    expect(last()).toEqual(['outline', ['ProductCard 2'], { dashed: true }])
    expect(state.selected).toBeUndefined()
    state.pick(6)
    expect(state.selected.name).toBe('Rye')
    expect(state.rows.map(({ node }: Loose) => node.name)).toContain('Croissant')
    expect(state.mode).toBe('pick')
    // A number the report does not have changes nothing.
    state.pick(999)
    expect(state.selected.name).toBe('Rye')
  })

  test('as the pointer moves with Select on hover, which is remembered', async () => {
    const { state, last, hovers } = await opened()
    state.over(9)
    expect(state.selected).toBeUndefined()
    state.turn('hover')
    state.over(9)
    expect(state.selected.name).toBe('SignUpForm')
    expect(last()).toEqual(['outline', ['SignUpForm'], { scroll: false }])
    state.over(null)
    expect(state.selected.name).toBe('SignUpForm')
    // Each turns the other off.
    state.turn('pick')
    expect(state.mode).toBe('pick')
    state.turn('hover')
    expect(state.mode).toBe('hover')
    state.turn('hover')
    expect(state.mode).toBe('off')
    expect(hovers).toEqual([true, false, true, false])
    expect((await opened({ hover: true })).said[0]).toEqual(['mode', 'hover'])
  })

  test('is kept when the page is drawn again, and given up where it is gone', async () => {
    const reports: Record<string, DeveloperReport> = {
      r1: report(),
      r2: report({ id: 'r2' }),
      r3: report({ id: 'r3' }, ['Sourdough', 'Rye']),
      r4: report({ id: 'r4', components: [] }),
    }
    const { state, last } = await opened({ reports })
    state.turn('pick')
    state.pick(7)
    await state.ready('r2')
    expect(state.selected.name).toBe('Croissant')
    expect(last()?.[1]).toEqual(['ProductCard 3'])
    // One fewer: the list it was in.
    await state.ready('r3')
    expect(state.selected.name).toBe('ProductCard × 2')
    await state.ready('r4')
    expect(state.selected).toBeUndefined()
  })

  test('has no report once it is gone, and takes the last asked for', async () => {
    const { state } = await opened()
    await state.ready('gone')
    expect(state).toMatchObject({ missing: true, report: undefined, rows: [] })
    await state.ready('r1')
    expect(state.missing).toBe(false)
    state.none()
    expect(state.missing).toBe(true)

    const waiting: Record<string, (report: DeveloperReport) => void> = {}
    const slow = new DeveloperToolsState({
      page: { mode: () => {}, outline: () => {} },
      read: (id: string) =>
        new Promise((done) => {
          waiting[id] = done
        }),
      changed: () => {},
    })
    const first = slow.ready('a')
    const second = slow.ready('b')
    waiting.b?.(report({ id: 'b' }))
    waiting.a?.(report({ id: 'a' }))
    await Promise.all([first, second])
    expect(slow.report.id).toBe('b')
  })

  test('closing what holds it selects that instead', async () => {
    const { state } = await opened()
    state.select(keyOf(report(), 9))
    state.toggle(keyOf(report(), 3))
    expect(state.selected.name).toBe('homePage')
    state.toggle(keyOf(report(), 3))
    expect(state.selected.name).toBe('homePage')
    expect(state.rows.length).toBe(9)
  })
})

describe('the posts', () => {
  const post = (id: string, more: Partial<ReportPost> = {}): ReportPost => ({
    id,
    at: '2026-01-01T09:41:00Z',
    name: 'SignUpForm',
    action: 'site.signUp',
    page: 'h',
    answer: 'accepted',
    status: 303,
    errors: [],
    sent: [],
    intercepted: [],
    made: [],
    queued: [],
    ...more,
  })
  const page = { mode: () => {}, outline: () => {}, url: (path: string) => `https://p${path}` }

  test('say each thing in words, what is withheld as Withheld', () => {
    expect(activity.saidText('5')).toBe('5')
    expect(activity.saidText({ $: 'withheld' })).toBe('Withheld')
    expect(activity.saidText({ $: 'text', start: 'Once', length: 900 })).toBe(
      'Once… (900 characters)',
    )
    expect(activity.saidText({ $: 'file', name: 'me.png', size: 2048 })).toBe('me.png (2 KB)')
    const email = { id: 'e1', to: 'maya@example.com', subject: 'Welcome' }
    expect(activity.heldWords({ does: 'Send an email', email })).toEqual({
      said: 'Email to maya@example.com: Welcome',
      email: 'e1',
    })
    expect(activity.heldWords({ does: 'Pay', shows: { $: 'withheld' } })).toEqual({
      said: 'Pay',
      shows: 'Withheld',
    })
    expect(activity.madeWords([{ kind: 'member', name: 'Maya' }])).toBe(
      '1 temporary record: member Maya',
    )
    const two = [
      { kind: 'member', name: 'Maya' },
      { kind: 'entry', name: { $: 'withheld' } },
    ]
    expect(activity.madeWords(two)).toBe('2 temporary records: member Maya, entry Withheld')
  })

  test('are read for the page’s own place, again after each post, the newest open', async () => {
    let posts = [post('a')]
    const asked: string[] = []
    const inside = report({ id: 'r2', workspace: { key: 'spring', name: 'Spring' } })
    const state = new DeveloperToolsState({
      page,
      read: async (id: string) => ({ r1: report(), r2: inside })[id],
      readPosts: async (workspace: string) => {
        asked.push(workspace)
        return posts
      },
      changed: () => {},
    })
    // Said before there is a page, there is nowhere to read them for.
    await state.posted()
    expect(asked).toEqual([])
    await state.ready('r1')
    const open = () =>
      state.posts.map((one: ReportPost) => activity.isPostOpen(state.posts, one, state.openedPosts))
    expect(open()).toEqual([true])
    posts = [post('b'), ...posts]
    await state.posted()
    expect(open()).toEqual([true, false])
    state.openPost('a', true)
    state.openPost('b', false)
    posts = [post('c'), ...posts]
    await state.ready('r2')
    expect(open()).toEqual([true, false, true])
    expect(asked).toEqual(['', '', 'spring'])
    expect(state.pageUrl('/x')).toBe('https://p/x')
  })

  test('stay as they were where they could not be read', async () => {
    let fails = false
    const state = new DeveloperToolsState({
      page,
      read: async () => report(),
      readPosts: async () => {
        if (fails) throw new Error('offline')
        return [post('a')]
      },
      changed: () => {},
    })
    await state.ready('r1')
    fails = true
    await state.posted()
    expect(state.posts).toHaveLength(1)
  })
})

describe('the lines logged', () => {
  const line = (n: number, more: Partial<ReportLine> = {}): ReportLine => ({
    n,
    at: new Date(Date.UTC(2026, 0, 1, 9, 41, 0, n)).toISOString(),
    level: 'info',
    text: `line ${n}`,
    from: 'site',
    ...more,
  })
  const logs = (lines: ReportLine[], more: Partial<ReportLogs> = {}): ReportLogs => ({
    lines,
    site: lines.filter((one) => !isInformation(one)).length,
    information: lines.filter(isInformation).length,
    ...more,
  })
  const post = {
    id: 'p1',
    at: '2026-01-01T09:41:00Z',
    name: 'SignUpForm',
    logs: logs([line(500, { level: 'error' })]),
  }
  const shown = (own: ReportLogs, more: Loose = {}, posts: Loose[] = []) => {
    const drawn = report({ logs: own })
    return logsOf({ report: drawn, posts, tree: model.treeOf(drawn) }, more)
  }

  test('are the page’s and its posts’, newest first, each with what wrote it', () => {
    const own = logs([
      line(4, { from: 'crombolo', level: 'warning' }),
      line(3, { middleware: 'basket' }),
      line(2, { drawing: 3, text: { $: 'withheld' } }),
      line(1, { from: 'crombolo' }),
    ])
    const { any, lines } = shown(own, {}, [post])
    expect(any).toBe(true)
    expect(lines.map(({ by }: Loose) => by.name)).toEqual([
      expect.stringMatching(/^SignUpForm, posted \d\d:41:00$/),
      'Crombolo',
      'basket',
      'homePage',
    ])
    expect(lines[0].by.post).toBe('p1')
    expect(lines[0].at).toMatch(/:41:00\.500$/)
    expect(lines[3]).toMatchObject({ text: 'Withheld', withheld: true })
    expect(lines[3].by.key).toBeDefined()
    expect(shown(own, { everything: true }).lines).toHaveLength(4)
    expect(shown(own, { level: 'warning' }).lines).toHaveLength(1)
    expect(shown(logs([]))).toMatchObject({ any: false, lines: [] })
  })

  test('are the newest of each kind, with how many there were', () => {
    const site = Array.from({ length: LINES_KEPT }, (_, n) => line(n))
    const own = logs([...site, line(300, { from: 'crombolo' })], { site: 348, information: 9 })
    expect(shown(own)).toMatchObject({ kept: LINES_KEPT, of: 348 })
    expect(shown(own, { everything: true })).toMatchObject({ kept: LINES_KEPT + 1, of: 357 })
    const all = shown(own, {}, [post])
    expect(all).toMatchObject({ kept: LINES_KEPT, of: 349 })
    expect(all.lines[0].by.post).toBe('p1')
  })

  test('are read again until after() has no more to write, and no longer', async () => {
    const passes: Array<() => void> = []
    const pass = async () => {
      passes.at(-1)?.()
      await Bun.sleep(1)
    }
    let own = logs([], { waiting: true })
    const kept: boolean[] = []
    const state = new DeveloperToolsState({
      page: { mode: () => {}, outline: () => {}, url: (path: string) => path },
      read: async () => report({ logs: own }),
      readPosts: async () => [],
      changed: () => {},
      keepEverything: (on: boolean) => kept.push(on),
      wait: () => new Promise<void>((resolve) => passes.push(resolve)),
    })
    await state.ready('r1')
    expect(passes).toHaveLength(1)
    await pass()
    expect(passes).toHaveLength(2)
    // A post made meanwhile starts it again, and only one goes on.
    await state.posted()
    passes[1]?.()
    await pass()
    expect(passes).toHaveLength(4)
    own = logs([line(1)])
    await pass()
    expect(passes).toHaveLength(4)
    expect(state.report.logs.lines).toHaveLength(1)
    expect(state.everything).toBe(false)
    state.showEverything(true)
    expect(kept).toEqual([true])
    own = logs([], { waiting: true })
    await state.ready('r2')
    state.stop()
    await pass()
    expect(passes).toHaveLength(5)
  })

  test('select the component that wrote them, or open the post', async () => {
    const tools: string[] = []
    const state = new DeveloperToolsState({
      page: { mode: () => {}, outline: () => {}, url: (path: string) => path },
      read: async () => report({ logs: logs([line(1, { drawing: 3 })]) }),
      readPosts: async () => [post],
      changed: () => {},
    })
    state.showTool = (id: string) => tools.push(id)
    await state.ready('r1')
    const [, one] = logsOf(state, state).lines
    state.selectLine(one.id, one.by.key)
    expect(state.selectedKey).toBe(one.by.key)
    expect(state.lineSelected(one.id, one.by.key)).toBe(true)
    expect(state.lineSelected('other', one.by.key)).toBe(false)
    state.showPost('p1')
    expect(tools).toEqual(['activity'])
    expect(state.openedPosts.get('p1')).toBe(true)
  })
})

type Listener = (event: Loose) => void
const listening = () => {
  const on = new Map<string, Listener[]>()
  return {
    addEventListener: (type: string, one: Listener) =>
      void on.set(type, [...(on.get(type) ?? []), one]),
    removeEventListener: (type: string, one: Listener) =>
      void on.set(
        type,
        (on.get(type) ?? []).filter((had) => had !== one),
      ),
    fire: (type: string, event: Loose = {}) => {
      for (const one of on.get(type) ?? []) one({ type, stopImmediatePropagation() {}, ...event })
    },
  }
}

describe('the back office’s side', () => {
  const ID = '0b4c1f0e-1111-4222-8333-444455556666'
  const joined = (src = 'https://www.example.com/home?rnd=1') => {
    const office = listening()
    const sent: unknown[][] = []
    const heard: unknown[][] = []
    const frame = { src, contentWindow: { postMessage: (...all: unknown[]) => sent.push(all) } }
    const page = pageIn(
      {
        frame: () => frame,
        ready: (id: string) => heard.push(['ready', id]),
        over: (id: number | null) => heard.push(['over', id]),
        pick: (id: number) => heard.push(['pick', id]),
        posted: () => heard.push(['posted']),
      },
      office,
    )
    const from = (data: unknown, more = {}) =>
      office.fire('message', {
        origin: 'https://www.example.com',
        source: frame.contentWindow,
        data,
        ...more,
      })
    return { page, sent, heard, from }
  }
  const message = (does: string, more = {}) => ({ crombolo: DEVELOPER_MESSAGE, does, ...more })

  test('hears its own frame at its own origin alone', () => {
    const { page, heard, from } = joined()
    from(message('ready', { report: ID }))
    from(message('over', { id: 4 }))
    from(message('over', { id: null }))
    from(message('pick', { id: 4 }))
    from(message('posted'))
    const all = [['ready', ID], ['over', 4], ['over', null], ['pick', 4], ['posted']]
    expect(heard).toEqual(all)
    expect(page.url('/crombolo/x')).toBe('https://www.example.com/crombolo/x')

    from(message('pick', { id: 4 }), { origin: 'https://example.com' })
    from(message('pick', { id: 4 }), { origin: 'http://www.example.com' })
    from(message('pick', { id: 4 }), { origin: 'null' })
    from(message('pick', { id: 4 }), { source: {} })
    from(message('posted'), { source: {} })
    from({ does: 'pick', id: 4 })
    from(null)
    from(message('ready', { report: '../document/1' }))
    from(message('pick', { id: '4' }))
    from(message('over', {}))
    expect(heard).toEqual(all)
    page.stop()
    from(message('pick', { id: 4 }))
    expect(heard).toEqual(all)
  })

  test('speaks to that origin, and to none while the frame is empty', () => {
    const { page, sent } = joined()
    page.hello()
    page.mode('pick')
    page.outline([{ id: 1, label: 'Hero' }], { scroll: true })
    expect(sent.map(([, origin]) => origin)).toEqual(Array(3).fill('https://www.example.com'))
    expect(sent[2]?.[0]).toEqual(
      message('outline', { shown: [{ id: 1, label: 'Hero' }], dashed: false, scroll: true }),
    )
    for (const src of ['', 'about:blank']) {
      const empty = joined(src)
      empty.page.hello()
      expect(empty.sent).toEqual([])
      empty.from(message('pick', { id: 1 }), { origin: 'null' })
      expect(empty.heard).toEqual([])
      expect(originOfFrame({ src })).toBeUndefined()
    }
  })
})

describe('the page’s side', () => {
  const OFFICE = 'https://office.example.com'

  /** Runs the page's script on a page whose text is `marked`: markers, and letters 10px wide. */
  const page = (marked: string) => {
    const nodes = [...marked.matchAll(/<!--(.*?)-->|([^<])/g)].map((part, at) =>
      part[1] === undefined ? { at, text: part[2] } : { at, data: part[1] },
    )
    const letters = nodes.filter((node) => 'text' in node)
    const place = (node: Loose) => {
      const left = letters.indexOf(node) * 10
      return { left, right: left + 10, top: 0, bottom: 20, width: 10, height: 20 }
    }
    const window: Loose = listening()
    const document: Loose = listening()
    const sent: Loose[][] = []
    const parent = { postMessage: (...all: Loose[]) => sent.push(all) }
    Object.assign(window, { parent, innerWidth: 800, innerHeight: 600, scrollX: 0, scrollY: 0 })
    let loaded: Loose
    window.PerformanceObserver = class {
      constructor(then: Loose) {
        loaded = then
      }
      observe() {}
    }
    const load = (...urls: string[]) => loaded({ getEntries: () => urls.map((name) => ({ name })) })
    const element = () => {
      const made: Loose = {
        style: {},
        children: [] as Loose[],
        setAttribute() {},
        append: (...more: Loose[]) => made.children.push(...more),
        replaceChildren: (...more: Loose[]) => {
          made.children = more
        },
        attachShadow: () => {
          root = element()
          return root
        },
        remove: () => {
          made.isConnected = false
        },
        scrollIntoView() {},
      }
      return made
    }
    let root: Loose
    let pointed: Loose
    Object.assign(document, {
      currentScript: { dataset: { report: 'r1', office: OFFICE } },
      documentElement: {
        append: (one: Loose) => {
          one.isConnected = true
        },
      },
      createElement: element,
      createTreeWalker: () => {
        const comments = nodes.filter((node) => 'data' in node)
        const walker = {
          currentNode: undefined as Loose,
          nextNode: () => {
            walker.currentNode = comments.shift()
            return walker.currentNode !== undefined
          },
        }
        return walker
      },
      createRange: () => {
        let from = 0
        let to = 0
        return {
          setStartAfter: (node: Loose) => {
            from = node.at
          },
          setEndBefore: (node: Loose) => {
            to = node.at
          },
          getClientRects: () => letters.filter(({ at }) => at > from && at < to).map(place),
        }
      },
      elementsFromPoint: () => (pointed ? [pointed] : []),
    })
    for (const node of nodes as Loose[])
      node.compareDocumentPosition = (other: Loose) => (other.at > node.at ? 4 : 2)
    new Function(
      'window',
      'document',
      'MutationObserver',
      'requestAnimationFrame',
      DEVELOPER_SCRIPT,
    )(
      window,
      document,
      class {
        observe() {}
      },
      (then: () => void) => then(),
    )
    const say = (does: string, more = {}, event = {}) =>
      window.fire('message', {
        origin: OFFICE,
        source: parent,
        data: { crombolo: PAGE_MESSAGE, does, ...more },
        ...event,
      })
    /** Moves the pointer, or clicks, on a letter: an element of its own here. */
    const on = (type: string, letter: string, more = {}) => {
      const node: Loose = letters.find(({ text }) => text === letter)
      pointed = { ...node, contains: () => false }
      let stopped = false
      window.fire(type, {
        type,
        clientX: 0,
        clientY: 0,
        detail: 1,
        stopImmediatePropagation: () => {},
        preventDefault: () => {
          stopped = true
        },
        ...more,
      })
      return stopped
    }
    const outlines = () =>
      (root?.children ?? [])
        .filter((one: Loose) => one.children.length > 0)
        .map((one: Loose) => [one.children[0].textContent, one.style.left, one.style.width])
    return { sent, say, on, outlines, load }
  }
  const MARKED =
    '<!--c:1-->a<!--c:2-->bc<!--/c:2--><!--c:3--><!--/c:3-->d<!--c:4-->e<!--/c:4--><!--/c:1-->'

  test('says which report is its own, to the back office’s origin alone', () => {
    const { sent, say } = page(MARKED)
    const ready = [{ crombolo: PAGE_MESSAGE, does: 'ready', report: 'r1' }, OFFICE]
    expect(sent).toEqual([ready])
    say('hello')
    expect(sent).toEqual([ready, ready])
    say('hello', {}, { origin: 'https://elsewhere.example.com' })
    say('hello', {}, { source: {} })
    expect(sent).toHaveLength(2)
    expect(PAGE_MESSAGE).toBe(DEVELOPER_MESSAGE)
    expect(DEVELOPER_SCRIPT).not.toMatch(/['"]\*['"]/)
  })

  test('outlines what lies between a drawing’s markers: text, several things or nothing', () => {
    const { say, outlines } = page(MARKED)
    const shown = [1, 2, 3, 4, 9].map((id) => ({ id, label: `C ${id}` }))
    say('outline', { shown })
    expect(outlines()).toEqual([
      ['C 1', '0px', '50px'],
      ['C 2', '10px', '20px'],
      ['C 4', '40px', '10px'],
    ])
    say('outline', { shown: [] }, { origin: 'https://elsewhere.example.com' })
    expect(outlines()).toHaveLength(3)
    say('outline', { shown: [] })
    expect(outlines()).toEqual([])
  })

  test('says that an action was posted to, and nothing of what', () => {
    const { sent, load } = page(MARKED)
    load('https://www.example.com/media/a.jpg', 'https://www.example.com/crombolo/actions-guide')
    expect(sent).toHaveLength(1)
    load('https://www.example.com/crombolo/actions/shop.add?note=hello')
    expect(sent.at(-1)).toEqual([{ crombolo: PAGE_MESSAGE, does: 'posted' }, OFFICE])
  })

  test('says what is pointed at and picked by number and place, only while asked to', () => {
    const { sent, say, on } = page(MARKED)
    on('pointermove', 'c')
    expect(on('click', 'c')).toBe(false)
    expect(sent).toHaveLength(1)

    say('mode', { mode: 'pick' })
    on('pointermove', 'c')
    const rect = { x: 10, y: 0, width: 20, height: 20 }
    expect(sent.at(-1)).toEqual([{ crombolo: PAGE_MESSAGE, does: 'over', id: 2, rect }, OFFICE])
    expect(on('click', 'c')).toBe(true)
    expect(sent.at(-1)).toEqual([{ crombolo: PAGE_MESSAGE, does: 'pick', id: 2, rect }, OFFICE])
    expect(on('click', 'd')).toBe(true)
    expect(sent.at(-1)?.[0]).toMatchObject({ does: 'pick', id: 1 })

    say('mode', { mode: 'hover' })
    on('pointermove', 'e')
    expect(sent.at(-1)?.[0]).toMatchObject({ does: 'over', id: 4 })
    const before = sent.length
    expect(on('click', 'e')).toBe(false)
    expect(sent).toHaveLength(before)
  })

  test('in Edit, picks the parts fields wrote: by the pointer, and by the keyboard', () => {
    const { sent, say, on, outlines } = page(
      '<!--c:1-->a<!--f:1-->b<!--/f:1--><!--f:2-->c<!--/f:2--><!--/c:1-->',
    )
    const said = () => sent.at(-1)?.[0]
    say('mode', { mode: 'fields' })
    expect(on('click', 'c')).toBe(true)
    expect(said()).toMatchObject({ does: 'pick', id: 2, field: true })
    on('click', 'a')
    expect(said()).toMatchObject({ does: 'pick', id: null, field: true })

    expect(on('keydown', 'a', { key: 'Tab' })).toBe(true)
    expect(said()).toMatchObject({ does: 'over', id: 1, field: true })
    on('keydown', 'a', { key: 'Tab' })
    on('keydown', 'a', { key: 'Enter' })
    expect(said()).toMatchObject({ does: 'pick', id: 2, field: true })
    // Out at the end, to whatever is next.
    expect(on('keydown', 'a', { key: 'Tab' })).toBe(false)
    on('keydown', 'a', { key: 'Escape' })
    expect(said()).toMatchObject({ does: 'stop' })

    say('outline', { shown: [{ id: 2, label: 'Heading', field: true }] })
    expect(outlines()).toEqual([['Heading', '20px', '10px']])
  })
})
