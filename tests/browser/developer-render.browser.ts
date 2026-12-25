/**
 * Story 799: a page drawn as a developer render, its components between comments, is laid out as
 * the page without them: every element of a page of each template of Harbourstone and the demo site
 * is where it was, at a phone's width and a desk's.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import type { DrawnPage } from './drawn-sites.ts'
import { expect, test } from './fixtures.ts'

const SITE = 'http://drawn.test'

type Placed = { is: string; at: number[] }

/** Each element's place and size, its tag and what its pseudo-elements say, in the page's order. */
const laidOut = (page: Page) =>
  page.evaluate((): Placed[] =>
    [...document.querySelectorAll('*')].map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      const said = ['::before', '::after'].map((part) => getComputedStyle(element, part).content)
      return { is: [element.tagName, ...said].join(' '), at: [x, y, width, height] }
    }),
  )

/** Text either side of a comment is measured apart, each to the nearest 1/64 of a pixel. */
const ROUNDING = 0.1

/** The elements of `now` that are not where, or what, they were. */
const moved = (was: Placed[], now: Placed[]) => [
  ...(was.length === now.length ? [] : [`${was.length} elements, now ${now.length}`]),
  ...now.flatMap((element, i) => {
    const before = was[i]
    const same =
      before?.is === element.is &&
      element.at.every((n, j) => Math.abs(n - (before.at[j] as number)) < ROUNDING)
    return same ? [] : [`${before?.is} ${before?.at} → ${element.is} ${element.at}`]
  }),
]

test('a page of each template is laid out the same with its components marked', async ({
  browser,
}) => {
  test.setTimeout(240_000)
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-drawn-'))
  const file = join(dir, 'pages.json')
  execFileSync('bun', ['tests/browser/drawn-sites.ts', file], {
    cwd: join(import.meta.dirname, '..', '..'),
    env: {
      ...process.env,
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: ':memory:',
      CROMBOLO_ADMIN_PASSWORD: 'test-password',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const { pages, styles } = JSON.parse(readFileSync(file, 'utf8')) as {
    pages: DrawnPage[]
    styles: Record<string, string>
  }
  rmSync(dir, { recursive: true, force: true })
  expect(pages.length).toBeGreaterThan(10)

  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  let shown = ''
  await page.route('**/*', (route) => {
    const { pathname, search } = new URL(route.request().url())
    const style = styles[`${pathname}${search}`]
    if (pathname === '/page') return route.fulfill({ contentType: 'text/html', body: shown })
    if (style !== undefined) return route.fulfill({ contentType: 'text/css', body: style })
    return route.abort()
  })
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    for (const { page: name, plain, marked } of pages) {
      expect(marked, name).toContain('<!--c:')
      shown = plain
      await page.goto(`${SITE}/page`)
      const without = await laidOut(page)
      shown = marked
      await page.goto(`${SITE}/page`)
      expect(moved(without, await laidOut(page)), `${name} at ${width}`).toEqual([])
    }
  }
  await context.close()
})
