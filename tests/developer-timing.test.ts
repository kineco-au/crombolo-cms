/**
 * Story 804: what a page's time went on. Each lookup is counted against the component whose code
 * made it, however many are waiting at once; one a component's time was spent on is never more than
 * that time; and what the panel and the command say of it. On a site: `developer-tools.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type DeveloperReport,
  type DrawnReport,
  type ReportComponent,
  type ReportLookups,
  type ReportTiming,
  withoutMarkers,
} from '@crombolo/common'
import { ok } from '@crombolo/core'
import { PublishedContent, Renderer, type RenderRequest } from '@crombolo/render'
import { PARTS } from '../packages/cli/src/support/inspect.ts'
import { writeFiles } from './support/schema-files.ts'

const PLUGIN = '../packages/backoffice-host/plugin'
// biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
type Loose = any
const { isSelected, lookupText, timingOf } = (await import(
  `${PLUGIN}/developer-tools-timing-model.js`
)) as Loose
const { DeveloperToolsState } = (await import(`${PLUGIN}/developer-tools-state.js`)) as Loose

const SECRET = 'sk-do-not-print-me'

const FILES = {
  'components/shared/parts.tsx': `import { search } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'

/** Three at once and one after, while every other component here waits too. */
export const News = async () => {
  await Promise.all([site().media.get('a'), site().queries.news.latest(5), search('news')])
  await site().media.children('b')
  return <p>news</p>
}
export const Quick = async () => {
  await site().media.get('quick')
  return <i>quick</i>
}
/** Its child is under way when it makes its own, and it waits for it. */
export const Outer = async () => {
  const inside = <Quick />
  await Bun.sleep(5)
  await site().content.get('outer')
  return <div>{inside}{await Promise.resolve(<Quick />)}</div>
}
export const Card = async ({ title }) => {
  await site().media.get(title)
  return <li>{title}</li>
}
/** Makes one it hands on unanswered. */
export const Hands = () => {
  const found = site().media.get('handed')
  return <Waits found={found} />
}
export const Waits = async ({ found }) => { await found; return <b>waited</b> }
export const Secrets = async () => {
  const services = site()
  await services.queries.sessions.byToken('${SECRET}')
  await services.queries.news.latest({ password: '${SECRET}', take: 2 })
  await services.members.update('me', { name: 'x' })
  await services.commerce.carts.get('c1')
  return null
}
export const Fails = async () => {
  try { await site().queries.news.broken() } catch (error) { return <u>{error.message}</u> }
}
export const Plain = () => <s>plain</s>
export const Many = async () => {
  await Promise.all(Array.from({ length: 1200 }, (_, n) => site().media.get('m' + n)))
  return null
}
`,
  'components/content-types/home.tsx': `import { site } from '@crombolo/crombolo/server'
import { Card, Fails, Hands, News, Outer, Plain, Secrets } from '../shared/parts.tsx'
export const generateMetadata = async () => {
  await site().media.get('meta')
  return { title: 'Home' }
}
export default () => (
  <main><News /><Outer /><ul>{['Rye', 'Bun'].map((title) => <Card title={title} />)}</ul>
  <Card title="Alone" /><Hands /><Secrets /><Fails /><Plain /></main>
)
`,
  'components/content-types/many.tsx': `import { Many } from '../shared/parts.tsx'
export default () => <main><Many /></main>
`,
  'components/content-types/stuck.tsx': `import { site } from '@crombolo/crombolo/server'
const Stuck = async () => { await site().content.children('never'); return null }
export default () => <main><Stuck /></main>
`,
  'components/content-types/same.tsx': `import { site } from '@crombolo/crombolo/server'
export default () => { globalThis.services804 = site(); return <main /> }
`,
}

const slowly =
  <T>(value: T, ms = 10) =>
  async () => {
    await Bun.sleep(ms)
    return value
  }

const services = {
  media: { get: slowly(ok(null)), children: slowly(ok([]), 20) },
  content: {
    get: slowly(ok(null)),
    children: () => new Promise(() => {}),
  },
  members: { update: slowly(ok(null)) },
  commerce: { prime: async () => {}, carts: { get: slowly(null), add: slowly(null) } },
  queries: Object.freeze({
    news: Object.freeze({
      latest: slowly(ok([]), 30),
      broken: async () => {
        throw new Error('no table')
      },
    }),
    sessions: Object.freeze({ byToken: slowly(ok(null)) }),
  }),
}

let root: string
const renderer = (renderTimeoutMs?: number) =>
  new Renderer({
    cache: {
      navigation: async () => ({ ancestors: () => [] }),
      snapshot: async () => ({}),
      menus: async () => new Map(),
      settings: async () => null,
    } as never,
    componentsDir: join(root, 'components'),
    ...(renderTimeoutMs ? { renderTimeoutMs } : {}),
  })

beforeAll(() => {
  root = mkdtempSync(join(process.cwd(), 'output', 'developer-timing-'))
  writeFiles(root, FILES)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const draw = (type: string, request: RenderRequest = {}, by = renderer()) =>
  by.renderModel(
    new PublishedContent({
      key: '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0804',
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
    }),
    null,
    {
      preview: true,
      site: () => services as never,
      search: async () => slowly({ total: 0, items: [] }, 5)(),
      ...request,
    },
  )
const drawn = async (type: string, by?: Renderer) =>
  (await draw(type, { developer: true }, by)).drawn as DrawnReport & { timing: ReportTiming }

const every = (components: readonly ReportComponent[]): ReportComponent[] =>
  components.flatMap((one) => [one, ...every(one.children)])

/** What each component's drawings made, by its name. */
function madeBy({ components, timing }: { components: ReportComponent[]; timing: ReportTiming }) {
  const of = new Map<string, ReportLookups[]>()
  for (const { name, drawings } of every(components))
    for (const { id } of drawings)
      of.set(name, [...(of.get(name) ?? []), ...timing.lookups.filter(({ by }) => by === id)])
  return (name: string) => of.get(name) ?? []
}
const texts = (made: readonly ReportLookups[]) =>
  made.flatMap(({ lookups }) => lookups.map(lookupText)).sort()

describe('a lookup', () => {
  test('is counted against the component that made it, while others wait beside it', async () => {
    const report = await drawn('home')
    const made = madeBy(report)
    expect(texts(made('News'))).toEqual([
      'query news.latest(5)',
      'search "news"',
      "site().media.children('b')",
      "site().media.get('a')",
    ])
    expect(texts(made('Outer'))).toEqual(["site().content.get('outer')"])
    expect(texts(made('Quick'))).toEqual(["site().media.get('quick')", "site().media.get('quick')"])
    expect(made('Card').map(({ count }) => count)).toEqual([1, 1, 1])
    expect(texts(made('Hands'))).toEqual(["site().media.get('handed')"])
    expect(made('Waits')).toEqual([])
    expect(made('Plain')).toEqual([])
    expect(made('home')).toEqual([])
    expect(texts(report.timing.lookups.filter(({ by }) => by === null))).toEqual([
      "site().media.get('meta')",
    ])
    expect(report.timing.metadata?.ms).toBeGreaterThan(5)
  })

  test('is its own from call to answer, and those at once are waited on once', async () => {
    const report = await drawn('home')
    const [news] = madeBy(report)('News') as [ReportLookups]
    const drawing = every(report.components).find(({ name }) => name === 'News')?.drawings[0]
    const each = news.lookups.map(({ ms }) => ms as number)
    expect(each).toEqual([...each].sort((a, b) => b - a))
    expect(news.lookups[0]).toMatchObject({ kind: 'query', name: 'news.latest' })
    expect(each[0]).toBeGreaterThan(25)
    expect(news.ms).toBeLessThan(each.reduce((sum, ms) => sum + ms, 0))
    expect(news.ms).toBeGreaterThan(45)
    expect(news.ms).toBeLessThanOrEqual(drawing?.ms as number)
    // Handed on, it was no part of the time of the one that made it.
    const [hands] = madeBy(report)('Hands') as [ReportLookups]
    const own = every(report.components).find(({ name }) => name === 'Hands')?.drawings[0]
    expect(hands.ms).toBeLessThanOrEqual((own?.ms as number) + 0.01)
  })

  test('is a read alone, one that fails among them, and holds no secret', async () => {
    const report = await drawn('home')
    const made = madeBy(report)
    expect(texts(made('Secrets'))).toEqual([
      'query news.latest({ password: Withheld, take: 2 })',
      'query sessions.byToken(Withheld)',
      "site().commerce.carts.get('c1')",
    ])
    expect(made('Fails')[0]).toMatchObject({ count: 1, lookups: [{ name: 'news.broken' }] })
    expect(made('Fails')[0]?.lookups[0]?.ms).not.toBeNull()
    expect(JSON.stringify(report)).not.toContain(SECRET)
  })

  test('that never answered has no time, and what waited on it was waiting to the end', async () => {
    const report = await drawn('stuck', renderer(60))
    expect(report.error?.message).toContain('took longer')
    const [stuck] = madeBy(report)('Stuck') as [ReportLookups]
    expect(stuck.lookups[0]).toMatchObject({ name: 'content.children', ms: null })
    expect(stuck.ms).toBeGreaterThan(40)
    expect(stuck.ms).toBeLessThanOrEqual(report.ms)
  })

  test('is counted past what a report lists', async () => {
    const [many] = madeBy(await drawn('many'))('Many') as [ReportLookups]
    expect(many.count).toBe(1200)
    expect(many.lookups).toHaveLength(1000)
  })
})

test('a render nobody asked a report of has the services as they are, and the same page', async () => {
  const kept = globalThis as { services804?: unknown }
  await draw('same')
  expect(kept.services804).toBe(services)
  await drawn('same')
  expect(kept.services804).not.toBe(services)
  delete kept.services804

  const [plain, asked, beside] = await Promise.all([
    draw('home'),
    draw('home', { developer: true }),
    draw('home'),
  ])
  if (plain.status !== 'ok' || asked.status !== 'ok') throw new Error('it was not drawn')
  expect(beside).toEqual(plain)
  expect(withoutMarkers(asked.html)).toBe(plain.html)
})

describe('the words', () => {
  const component = (
    name: string,
    times: Array<[id: number, ms: number | null, title?: string]>,
    children: ReportComponent[] = [],
    within: number | null = 1,
  ): ReportComponent => ({
    name,
    kind: 'component',
    file: `components/${name}.tsx`,
    drawings: times.map(([id, ms, title]) => ({
      id,
      ms,
      within,
      by: within,
      placed: true,
      empty: false,
      props: (title ? { title } : {}) as Record<string, string>,
    })),
    children,
  })
  const lookup = (kind: string, name: string, args: unknown[], ms: number | null) =>
    ({ kind, name, args, ms }) as never
  const report = (more: Partial<DeveloperReport> = {}) =>
    ({
      page: { name: 'Home' },
      ms: 184,
      components: [
        component(
          'homePage',
          [[1, 171]],
          [
            component('Hero', [[2, 0.62]]),
            component('LatestNews', [[3, 96]]),
            component(
              'ProductList',
              [[4, 41]],
              [
                component(
                  'Card',
                  [
                    [5, 2, 'Rye'],
                    [6, 2, 'Bun'],
                  ],
                  [],
                  4,
                ),
              ],
            ),
            component('Aside', [[7, 3]], [component('Card', [[8, 2.4, 'Croissant']], [], 7)]),
          ],
          null,
        ),
      ],
      timing: {
        lookups: [
          {
            by: 3,
            count: 3,
            ms: 88,
            lookups: [
              lookup('site', 'content.children', ['/news'], 61),
              lookup('query', 'news.latest', [], 22),
              lookup('search', 'search', ['news'], 5),
            ],
          },
          { by: 5, count: 1, ms: 1, lookups: [lookup('site', 'media.get', ["it's"], 1)] },
          { by: 8, count: 3, ms: 1.2, lookups: [lookup('site', 'media.get', ['x'], 1.2)] },
        ],
      },
      ...more,
    }) as unknown as DeveloperReport

  test('are each component once, slowest first, with its lookups', () => {
    const { total, rows, overlaps } = timingOf(report())
    expect(total).toBe('184 ms')
    expect(overlaps).toBe(true)
    expect(
      rows.map(({ name, time, bar, summary }: Loose) => [name, time, bar, summary ?? '']),
    ).toEqual([
      ['homePage', '171 ms', 100, ''],
      ['LatestNews', '96 ms', 56, '3 lookups, 88 ms'],
      ['ProductList', '41 ms', 24, ''],
      ['Card × 3', '6.4 ms', 4, '4 lookups, 2.2 ms'],
      ['Aside', '3 ms', 2, ''],
      ['Hero', '0.6 ms', 2, ''],
    ])
    expect(rows[1].items).toEqual([])
    expect(rows[1].lookups).toEqual([
      { text: "site().content.children('/news')", time: '61 ms' },
      { text: 'query news.latest', time: '22 ms' },
      { text: 'search "news"', time: '5 ms' },
    ])
    expect(rows[3].items.map(({ text }: Loose) => text)).toEqual(['Rye', 'Bun', 'Croissant'])
    expect(rows[3].lookups.map(({ text }: Loose) => text)).toEqual([
      "site().media.get('x')",
      "site().media.get('it\\'s')",
      '…2 more',
    ])
  })

  test('put what never answered first, and the page’s generateMetadata among them', () => {
    const stuck = report({
      components: [
        component('Stuck', [[1, null]], [], null),
        component('Hero', [[2, 5]], [], null),
      ],
      timing: {
        lookups: [{ by: null, count: 1, ms: 7, lookups: [lookup('site', 'media.get', ['m'], 7)] }],
        metadata: { ms: 8 },
      },
    })
    const { rows, overlaps } = timingOf(stuck)
    expect(rows.map(({ name, time }: Loose) => [name, time])).toEqual([
      ['Stuck', ''],
      ['generateMetadata', '8 ms'],
      ['Hero', '5 ms'],
    ])
    expect(rows[1]).toMatchObject({ summary: '1 lookup, 7 ms', nodes: [] })
    expect(overlaps).toBe(false)
    expect(timingOf(report({ timing: undefined }))).toBeUndefined()
  })

  test('are the command’s too', () => {
    expect(PARTS.timing(report(), 120)).toEqual([
      '  184 ms to draw Home',
      '    homePage       171 ms',
      '    LatestNews      96 ms  3 lookups, 88 ms',
      "         61 ms  site().content.children('/news')",
      '         22 ms  query news.latest',
      '          5 ms  search "news"',
      '    ProductList     41 ms',
      '    Card × 3       6.4 ms  4 lookups, 2.2 ms',
      "        1.2 ms  site().media.get('x')",
      "          1 ms  site().media.get('it\\'s')",
      '                …2 more',
      '    Aside            3 ms',
      '    Hero           0.6 ms',
      '  Parts drawn at the same time overlap, so these add up to more than the total.',
    ])
  })

  test('a row is the component selected in the tree, in any of its places', async () => {
    let drew = 0
    const state = new DeveloperToolsState({
      page: { mode: () => {}, outline: () => {} },
      read: async () => report(),
      changed: () => {
        drew += 1
      },
    })
    await state.ready('r1')
    const card = timingOf(state.report).rows[3]
    expect(card.nodes).toHaveLength(2)
    const selected = () => isSelected(card, state)
    expect(selected()).toBe(false)
    state.select(card.nodes[0])
    expect(selected()).toBe(true)
    state.select(`${card.nodes[0]}[1]`)
    expect(selected()).toBe(true)
    state.select(card.nodes[1])
    expect(selected()).toBe(true)
    state.select(timingOf(state.report).rows[2].nodes[0])
    expect(selected()).toBe(false)

    const before = drew
    state.open(card.key, true)
    expect([state.opened.get(card.key), drew]).toEqual([true, before + 1])
  })
})
