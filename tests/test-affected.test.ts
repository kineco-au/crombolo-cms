/** `bun run docker:test:affected`: which tests a change picks, from a history made here. */
import { describe, expect, test } from 'bun:test'
import {
  ALWAYS,
  affected,
  type Change,
  changedPaths,
  choose,
  importersOf,
  options,
  pastOf,
} from '../scripts/test-affected.ts'

const commit = (subject: string, ...files: string[]) =>
  `\x01${subject}\n\n${files.map((file) => file.replaceAll(' ', '\t')).join('\n')}\n`

const change = (paths: string[], more: Partial<Change> = {}): Change => ({
  paths,
  added: new Set(),
  diff: '',
  ...more,
})

const repository = (files: Record<string, string>) =>
  new Map(
    Object.entries({
      'packages/shop/package.json': '{"name":"@x/shop","exports":{".":"./src/index.ts"}}',
      'packages/shop/src/index.ts': "export * from './cart.ts'",
      'packages/shop/src/cart.ts': '',
      'packages/shop/src/prices.ts': '',
      'tests/basket.test.ts': '',
      'tests/orders.test.ts': '',
      'tests/unrelated.test.ts': '',
      ...files,
    }),
  )

const files = (picks: { file: string }[]) => picks.map((pick) => pick.file)
const CART = 'packages/shop/src/cart.ts'

describe('the history', () => {
  test("a story's commits are one piece of work, and any other commit is its own", () => {
    const past = pastOf(
      commit('102: its tests', 'M tests/orders.test.ts') +
        commit('Tidied', `M ${CART}`) +
        commit('Story 102: built', 'M packages/shop/src/prices.ts'),
    )
    expect(past.map((work) => [...work.files])).toEqual([
      ['tests/orders.test.ts', 'packages/shop/src/prices.ts'],
      [CART],
    ])
  })

  test('a file renamed since is known by its name now, and one deleted is left out', () => {
    const past = pastOf(
      commit('Again', 'R090 tests/bag.test.ts tests/basket.test.ts') +
        commit('Renamed', 'R100 tests/sack.test.ts tests/bag.test.ts') +
        commit('Before', 'M tests/sack.test.ts', 'D tests/gone.test.ts'),
    )
    expect(past.map((work) => [...work.files])).toEqual([
      ['tests/basket.test.ts'],
      ['tests/basket.test.ts'],
      ['tests/basket.test.ts'],
    ])
  })
})

describe('what is picked', () => {
  test('a test that changed with the file before, and says so', () => {
    const past = pastOf(
      commit('102: one', `M ${CART}`, 'M tests/orders.test.ts') +
        commit('101: two', `M ${CART}`, 'M tests/orders.test.ts') +
        commit('100: three', 'M packages/shop/src/prices.ts', 'M tests/unrelated.test.ts'),
    )
    const [first] = affected(change([CART]), past, repository({}))
    expect(first?.file).toBe('tests/orders.test.ts')
    expect(first?.why[0]).toBe(`changed with ${CART} before`)
  })

  test('the later of two, and one changed alone before one of very many', () => {
    const later = pastOf(
      commit('102: one', `M ${CART}`, 'M tests/orders.test.ts') +
        Array.from({ length: 40 }, (_, i) => commit(`Other ${i}`, 'M docs/x.md')).join('') +
        commit('101: two', `M ${CART}`, 'M tests/basket.test.ts'),
    )
    expect(files(affected(change([CART]), later, repository({}))).slice(0, 2)).toEqual([
      'tests/orders.test.ts',
      'tests/basket.test.ts',
    ])
    const sweeping = Array.from({ length: 60 }, (_, i) => `M tests/many-${i}.test.ts`)
    const many = pastOf(
      commit('102: all', `M ${CART}`, 'M tests/orders.test.ts', ...sweeping) +
        commit('101: one', `M ${CART}`, 'M tests/basket.test.ts'),
    )
    const texts = Object.fromEntries(sweeping.map((line) => [line.slice(2), '']))
    expect(affected(change([CART]), many, repository(texts))[0]?.file).toBe('tests/basket.test.ts')
  })

  test('a new file is picked for as others new in its folder were', () => {
    const past = pastOf(
      commit('102: one', 'A packages/shop/src/tax.ts', 'M tests/orders.test.ts') +
        commit('101: two', `M ${CART}`, 'M tests/basket.test.ts'),
    )
    const path = 'packages/shop/src/gifts.ts'
    const picks = affected(change([path], { added: new Set([path]) }), past, repository({}))
    expect(picks[0]?.file).toBe('tests/orders.test.ts')
  })

  test('a test that imports it, through a package too, more where few do', () => {
    const all = repository({
      'tests/basket.test.ts': "import { add } from '@x/shop'",
      'tests/orders.test.ts': "const prices = await import('../packages/shop/src/prices.ts')",
    })
    expect(importersOf(all).get('packages/shop/src/index.ts')).toEqual(['tests/basket.test.ts'])
    expect(files(affected(change([CART]), [], all))).toEqual(['tests/basket.test.ts'])
    expect(files(affected(change(['packages/shop/src/prices.ts']), [], all))).toEqual([
      'tests/orders.test.ts',
    ])
  })

  test('a test that names its path, is called as it is, or says what the change took away', () => {
    const all = repository({
      'tests/basket.test.ts': `readFileSync('${CART}')`,
      'tests/cart-totals.test.ts': '',
      'tests/orders.test.ts': "expect(text).toContain('Your bag is empty')",
    })
    const diff = `--- a/${CART}\n+++ b/${CART}\n@@ -1 +1 @@\n-  'Your bag is empty'\n+  'Nothing yet'`
    const picks = affected(change([CART], { diff }), [], all)
    expect(files(picks).sort()).toEqual([
      'tests/basket.test.ts',
      'tests/cart-totals.test.ts',
      'tests/orders.test.ts',
    ])
  })

  test('a new migration picks the tests that rewind from the one before it', () => {
    const plan = 'packages/data/src/schema/plan.ts'
    const all = repository({
      [plan]: 'new MigrationPlan([\n  oneMigration,\n  twoMigration,\n  threeMigration,\n])',
      'tests/basket.test.ts': 'oneMigration.to',
      'tests/orders.test.ts': 'twoMigration.to',
    })
    const diff = `+++ b/${plan}\n+  threeMigration,`
    const picks = affected(change([plan], { diff }), [], all)
    expect(files(picks)).toEqual(['tests/orders.test.ts'])
    expect(picks[0]?.why[0]).toContain('names twoMigration')
  })

  test('the tests changed on the branch come first, then those any change can break', () => {
    const always = Object.fromEntries(ALWAYS.map((path) => [path, '']))
    const all = repository({ ...always, 'tests/basket.test.ts': `'${CART}'` })
    const picks = affected(change([CART, 'tests/unrelated.test.ts']), [], all)
    expect(files(picks)).toEqual(['tests/unrelated.test.ts', ...ALWAYS, 'tests/basket.test.ts'])
  })

  test('a change only to docs picks the tests that read docs, and no others', () => {
    const past = pastOf(commit('101: one', 'M docs/shop.md', 'M tests/unrelated.test.ts'))
    const all = repository({
      [ALWAYS[0] as string]: '',
      'tests/basket.test.ts': "readFileSync(join(ROOT, 'docs', 'shop.md'))",
      'tests/orders.test.ts': "import { commands } from './support/doc-commands.ts'",
      'tests/support/doc-commands.ts': "readdirSync('docs/')",
      'tests/walkthroughs.test.ts': "import { DOCS } from '../scripts/docs-site.ts'",
      'scripts/docs-site.ts': "readFileSync(join(ROOT, 'sites/demo/docs'))",
    })
    for (const path of ['docs/shop.md', 'docs/stories/03_ready/101-one.md'])
      expect(files(choose(affected(change([path]), past, all)).unit)).toEqual([
        'tests/basket.test.ts',
        'tests/orders.test.ts',
        'tests/walkthroughs.test.ts',
      ])
  })
})

describe('the command', () => {
  test('keeps the likeliest, names what it left out, and only names browser and integration files', () => {
    const pick = (file: string, score: number) => ({ file, score, why: [] })
    const { unit, leftOut, elsewhere } = choose(
      [
        pick('tests/a.test.ts', 3),
        pick('tests/browser/b.browser.ts', 2),
        pick('tests/c.test.ts', 1.5),
        pick('tests/integration/d.integration.ts', 1),
        pick('tests/e.test.ts', 0.01),
      ],
      1,
    )
    expect(files(unit)).toEqual(['tests/a.test.ts'])
    expect(files(leftOut)).toEqual(['tests/c.test.ts'])
    expect(files(elsewhere)).toEqual([
      'tests/browser/b.browser.ts',
      'tests/integration/d.integration.ts',
    ])
  })

  test('takes --list and --most, and refuses anything else', () => {
    expect(options([])).toEqual({ list: false, most: 40 })
    expect(options(['--list', '--most', '80'])).toEqual({ list: true, most: 80 })
    expect(() => options(['--most', 'few'])).toThrow('--most takes a number')
    expect(() => options(['shop'])).toThrow('shop is not one of')
  })

  test('counts both names of a renamed file, and a file not yet added as new', () => {
    const { paths, added } = changedPaths('M\ta.ts\nR100\tb.ts\tc.ts\nA\td.ts\nD\te.ts\n', ['f.ts'])
    expect(paths.sort()).toEqual(['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts'])
    expect([...added].sort()).toEqual(['d.ts', 'f.ts'])
  })
})
