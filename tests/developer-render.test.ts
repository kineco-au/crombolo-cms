/**
 * Story 799: a developer render. The same page with each component's place in comments, and a
 * report of what drew it; a render that did not ask for one, beside it or alone, has neither.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type DrawnReport,
  type ReportComponent,
  reportText,
  reportWriter,
  withoutMarkers,
} from '@crombolo/common'
import {
  COMPONENT_TRACKER,
  deferredTransform,
  islandTransform,
  PublishedContent,
  Renderer,
  type RenderRequest,
  ViewSnapshots,
} from '@crombolo/render'
import { writeFiles } from './support/schema-files.ts'

const SHARED = `import { useId } from '@crombolo/crombolo'
import { Card } from './card.tsx'
import Clock from './clock.tsx'
import Later from './later.tsx'

const Words = () => 'Words & more'
const Nothing = () => null
const Many = () => [<i>one</i>, 'two', <i>three</i>]
const Slow = async ({ wait }) => {
  await Bun.sleep(wait)
  return <p id={useId()}>{wait}</p>
}
const Bold = ({ children }) => <b dangerouslySetInnerHTML={{ __html: children.value }} />
const Head = () => <meta name="made" content="here" />

export const Layout = ({ title, children }) => (
  <html>
    <head><title><Words /> {title}</title><Head /><style><Words /></style></head>
    <body>
      <ul>{[1, 2, 3].map((n) => <li><Card title={'Card ' + n} apiKey="sk-1" own={{ token: 't', key: 'k' }} /></li>)}</ul>
      <Nothing /><Many />
      <textarea><Words /></textarea>
      <select value="b"><option value="a"><Words /></option><option value="b">B</option></select>
      <><Slow wait={5} /><Slow wait={1} /></>
      <Clock start={3}><Card title="In an island" /></Clock>
      <Later where="here" fallback={<Words />} />
      <Bold><Words /></Bold>
      <main>{children}</main>
      <script><Words /></script>
    </body>
  </html>
)
`

const FILES: Record<string, string> = {
  'components/shared/layout.tsx': SHARED,
  'components/shared/card.tsx': `const Price = () => <em>9</em>
export function Card({ title }) { return <article title={title}><Price /></article> }
`,
  'components/shared/clock.tsx': `'use client'
export default function Clock() { return null }
`,
  'components/shared/later.tsx': `'use deferred'
import { Card } from './card.tsx'
export default ({ where }) => <aside>{where}<Card title="Later" /></aside>
`,
  'components/content-types/home.tsx': `import { Layout } from '../shared/layout.tsx'
import { Card } from '../shared/card.tsx'
export default ({ model }) => <Layout title={model.name}><Card title="Mine" /></Layout>
`,
  'components/shared/shell.tsx': `export default function Shell({ children }) { return <html><body>{children}</body></html> }
`,
  'components/content-types/shelled.tsx': `import { Card } from '../shared/card.tsx'
export const layout = 'shared/shell'
export default ({ model }) => <Card title={model.name} />
`,
  'components/content-types/broken.tsx': `import { Card } from '../shared/card.tsx'
const Bad = async () => { await Bun.sleep(1); throw new Error('Bad threw') }
export default () => <main><Card title="Before" /><Bad /></main>
`,
  'components/content-types/moved.tsx': `import { redirect } from '@crombolo/crombolo/navigation'
const Guard = () => redirect('/elsewhere')
export default () => <main><Guard /></main>
`,
}

let root: string
let renderer: Renderer

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'developer-render-'))
  writeFiles(root, FILES)
  const componentsDir = join(root, 'components')
  const snapshots = new ViewSnapshots({
    sourceDir: componentsDir,
    cacheDir: join(root, '.crombolo'),
    transform: (key, bytes) => islandTransform(key, bytes) ?? deferredTransform(key, bytes),
    onProblem: (message) => {
      throw new Error(message)
    },
  })
  await snapshots.prepare()
  const cache = {
    navigation: async () => ({ ancestors: () => [] }),
    snapshot: async () => ({}),
    menus: async () => new Map(),
    settings: async () => null,
  }
  renderer = new Renderer({ cache: cache as never, componentsDir, snapshots })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const page = (type: string) =>
  new PublishedContent({
    key: '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0799',
    id: 1,
    name: 'Home',
    contentTypeAlias: type,
    urlSegment: '',
    url: '/',
    level: 1,
    path: '-1,1',
    sortOrder: 0,
    createDate: new Date(0),
    updateDate: new Date(0),
    cultures: [],
    properties: [],
    variationCulture: null,
  })

const draw = (type: string, request: RenderRequest = {}) =>
  renderer.renderModel(page(type), null, { preview: true, ...request })

async function drawn(type: string) {
  const result = await draw(type, { developer: true })
  return {
    result,
    html: result.status === 'ok' ? result.html : '',
    report: result.drawn as DrawnReport,
  }
}

/** The tree in short: `Card ×3 (Price ×3)`. */
const short = (components: readonly ReportComponent[]): string =>
  components
    .map(({ name, drawings, children }) => {
      const times = drawings.length > 1 ? ` ×${drawings.length}` : ''
      return `${name}${times}${children.length > 0 ? ` (${short(children)})` : ''}`
    })
    .join(', ')

const every = (components: readonly ReportComponent[]): ReportComponent[] =>
  components.flatMap((one) => [one, ...every(one.children)])

const tracker = () => (globalThis as Record<symbol, unknown>)[COMPONENT_TRACKER]

describe('the page', () => {
  test('is the one without it, byte for byte, once the comments are out', async () => {
    for (const type of ['home', 'shelled']) {
      const plain = await draw(type)
      const { html } = await drawn(type)
      if (plain.status !== 'ok') throw new Error(JSON.stringify(plain))
      expect(html).not.toBe(plain.html)
      expect(withoutMarkers(html)).toBe(plain.html)
      expect(html).toStartWith('<!DOCTYPE html>')
    }
  })

  test('has no comment in an island, a title, a textarea, a script, a style, an option or an attribute', async () => {
    const { html } = await drawn('home')
    for (const tag of ['title', 'textarea', 'script', 'style', 'option', 'crombolo-island'])
      for (const [inside] of html.matchAll(new RegExp(`<${tag}[ >].*?</${tag}>`, 'gs')))
        expect(inside).not.toContain('<!--')
    expect(html.replace(/<!--.*?-->/g, '')).not.toContain('c:')
    for (const [tag] of html.matchAll(/<[a-z][^>]*>/g)) expect(tag).not.toContain('<!--')
  })

  test('has a comment before and after each placed drawing, and no other', async () => {
    const { html, report } = await drawn('home')
    const all = every(report.components).flatMap((one) => one.drawings)
    for (const { id, placed } of all) {
      expect([id, html.split(`<!--c:${id}-->`).length - 1]).toEqual([id, placed ? 1 : 0])
      expect([id, html.split(`<!--/c:${id}-->`).length - 1]).toEqual([id, placed ? 1 : 0])
    }
    expect(html.match(/<!--c:/g)?.length).toBe(all.filter((one) => one.placed).length)
  })
})

describe('a render nobody asked a report of', () => {
  test('has no comment, no report and no tracker', async () => {
    const before = tracker()
    const result = await draw('home')
    expect(result.status === 'ok' && result.html).not.toContain('<!--')
    expect(result).not.toHaveProperty('drawn')
    expect(tracker()).toBe(before)
  })

  test('is untouched by one beside it, and the tracker goes with the last of them', async () => {
    const before = tracker()
    const alone = await draw('home')
    const [first, asked, second, again] = await Promise.all([
      draw('home'),
      drawn('home'),
      draw('home'),
      drawn('home'),
    ])
    expect(first).toEqual(alone)
    expect(second).toEqual(alone)
    expect(first).not.toHaveProperty('drawn')
    expect(short(asked.report.components)).toBe(short(again.report.components))
    expect(tracker()).toBe(before)
  })
})

describe('the report', () => {
  test('is the tree as it rendered, repeats counted, each with its file', async () => {
    const { report } = await drawn('home')
    expect(short(report.components)).toBe(
      'home (Layout (Head, Card ×3 (Price ×3), Nothing, Many, Slow ×2, clock (Card (Price)), later (Card (Price)), Bold, Card (Price), Words ×7))',
    )
    const files = Object.fromEntries(
      every(report.components).map(({ name, kind, file }) => [name, `${kind} ${file}`]),
    )
    expect(files).toEqual({
      home: 'template components/content-types/home.tsx',
      Layout: 'component components/shared/layout.tsx',
      Head: 'component components/shared/layout.tsx',
      Card: 'component components/shared/card.tsx',
      Price: 'component components/shared/card.tsx',
      Nothing: 'component components/shared/layout.tsx',
      Many: 'component components/shared/layout.tsx',
      Slow: 'component components/shared/layout.tsx',
      clock: 'island components/shared/clock.tsx',
      later: 'part components/shared/later.tsx',
      Bold: 'component components/shared/layout.tsx',
      Words: 'component components/shared/layout.tsx',
    })
  })

  test('says what each was given, drew and took, with what is a secret by its name withheld', async () => {
    const { report } = await drawn('home')
    const all = every(report.components)
    const cards = all.find((one) => one.name === 'Card' && one.drawings.length === 3)
    expect(cards?.drawings.map((one) => one.props.title)).toEqual(['Card 1', 'Card 2', 'Card 3'])
    expect(cards?.drawings[0]?.props).toEqual({
      title: 'Card 1',
      apiKey: { $: 'withheld' },
      own: { token: { $: 'withheld' }, key: 'k' },
    })
    expect(JSON.stringify(report)).not.toContain('sk-1')
    const slow = all.find((one) => one.name === 'Slow')?.drawings[0]
    expect(slow?.ms).toBeGreaterThanOrEqual(4)
    expect(all.find((one) => one.name === 'Nothing')?.drawings[0]).toMatchObject({
      empty: true,
      placed: true,
    })
    expect(all.find((one) => one.name === 'Words')?.drawings[0]).toMatchObject({
      empty: false,
      placed: false,
    })
    expect(report.components[0]?.drawings[0]?.of).toMatchObject({ kind: 'page', name: 'Home' })
  })

  test('nests a page in the layout it names', async () => {
    const { report } = await drawn('shelled')
    expect(short(report.components)).toBe('Shell (shelled (Card (Price)))')
    expect(report.components[0]?.kind).toBe('layout')
  })

  test('has the tree as far as it got where one throws, and marks that one alone', async () => {
    const { result, report } = await drawn('broken')
    expect(result.status).toBe('error')
    expect(short(report.components)).toBe('broken (Card (Price), Bad)')
    const threw = every(report.components).filter((one) => one.drawings.some((d) => d.threw))
    expect(threw.map((one) => [one.name, one.drawings[0]?.threw])).toEqual([['Bad', 'Bad threw']])
    expect(report.error?.message).toBe('Bad threw')
  })

  test('takes a redirect for the answer it is', async () => {
    const { result, report } = await drawn('moved')
    expect(result.status).toBe('outcome')
    expect(every(report.components).map((one) => one.drawings[0]?.threw)).toEqual([
      undefined,
      undefined,
    ])
  })
})

describe('a value in a report', () => {
  const write = (value: unknown) => reportWriter().value('given', value)

  test('is withheld by its name at any depth, in a map and in a named pair', () => {
    for (const name of [
      'password',
      'accessToken',
      'client_secret',
      'credentials',
      'apiKey',
      'API-KEY',
    ])
      expect([name, write({ a: [{ [name]: 'x' }] })]).toEqual([
        name,
        { a: [{ [name]: { $: 'withheld' } }] },
      ])
    expect(write(new Map([['token', 'x']]))).toEqual({ token: { $: 'withheld' } })
    expect(write({ alias: 'apiKey', value: 'x' })).toEqual({
      alias: 'apiKey',
      value: { $: 'withheld' },
    })
    expect(reportWriter().value('secret', { a: 1 })).toEqual({ $: 'withheld' })
    for (const name of ['key', 'keys', 'passenger', 'author', 'monkey'])
      expect(write({ [name]: 'x' })).toEqual({ [name]: 'x' })
  })

  test('that is no data, or too much of it, is named by its kind', () => {
    const round: Record<string, unknown> = {}
    round.self = round
    expect(write(round)).toEqual({ self: { $: 'circular' } })
    expect(write(() => 1)).toMatchObject({ $: 'function' })
    expect(write(Promise.resolve(1))).toEqual({ $: 'promise' })
    expect(write(Number.NaN)).toEqual({ $: 'number', text: 'NaN' })
    expect(write(new Date(0))).toEqual({ $: 'date', date: '1970-01-01T00:00:00.000Z' })
    expect(write('x'.repeat(2000))).toMatchObject({ $: 'text', length: 2000 })
    expect((write(Array(60).fill(0)) as unknown[]).at(-1)).toEqual({ $: 'more', count: 10 })
    expect(write({ $: 'withheld' })).toEqual({ $$: 'withheld' })
    let read = false
    write({
      get now() {
        read = true
        return 1
      },
    })
    expect(read).toBe(false)
    const small = reportWriter({ most: 100 })
    small.value('a', 'x'.repeat(200))
    expect(small.value('b', 'y')).toEqual({ $: 'large' })
  })

  test('reads on one line', () => {
    expect(reportText(write({ title: 'A "b"', apiKey: 'x', list: [1, null], $: 1 }))).toBe(
      '{title: "A \\"b\\"", apiKey: Withheld, list: [1, null], $: 1}',
    )
  })
})
