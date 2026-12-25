/**
 * Story 799: each template of Harbourstone and the demo site, drawn as a developer render, is the
 * page without it byte for byte once its comments are out, and its report names every file it was
 * drawn from. Every page a visitor reaches by its links is drawn both ways.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { withoutMarkers } from '@crombolo/common'
import { drawnBothWays, every, SITES } from './support/developer-sites.ts'

describe.each(SITES)('$name', (site) => {
  let drawn: Awaited<ReturnType<typeof drawnBothWays>>
  let compared: typeof drawn.compared

  beforeAll(async () => {
    drawn = await drawnBothWays(site)
    compared = drawn.compared
  }, 240_000)
  afterAll(() => drawn?.close())

  test('every page is the one without it, once the comments are out', () => {
    expect(compared.length).toBeGreaterThan(10)
    for (const { page, plain, html } of compared) {
      expect([page, plain.includes('<!--c:')]).toEqual([page, false])
      expect([page, html.includes('<!--c:')]).toEqual([page, true])
      expect([page, withoutMarkers(html) === plain]).toEqual([page, true])
      expect([page, html.includes('c~')]).toEqual([page, false])
    }
  })

  test('no comment is where one is text', () => {
    for (const { page, html } of compared)
      for (const [inside, tag] of html.matchAll(
        /<(title|textarea|script|style|option|crombolo-island)[\s>].*?<\/\1>/gs,
      ))
        expect([page, tag, inside.includes('<!--c:')]).toEqual([page, tag, false])
  })

  test('each comment is balanced, and is a drawing the report has', () => {
    for (const { page, html, drawn } of compared) {
      const placed = every(drawn.components).flatMap((one) =>
        one.drawings.filter((d) => d.placed).map((d) => d.id),
      )
      const open: string[] = []
      for (const [, closing, id] of html.matchAll(/<!--(\/?)c:(\d+)-->/g)) {
        if (closing) expect([page, open.pop()]).toEqual([page, id])
        else {
          open.push(id as string)
          expect(placed).toContain(Number(id))
        }
      }
      expect([page, open]).toEqual([page, []])
    }
  })

  test('every component is found in its file, and every template is drawn', () => {
    const files = new Set<string>()
    for (const { page, drawn } of compared)
      for (const one of every(drawn.components)) {
        if (one.missing) continue
        expect([page, one.name, one.file]).toEqual([page, one.name, expect.any(String)])
        files.add(one.file as string)
      }
    const templates = (
      readdirSync(join(drawn.root, 'components', 'content-types'), { recursive: true }) as string[]
    )
      .filter((file) => file.endsWith('.tsx'))
      .map((file) => `components/content-types/${file}`)
    expect(templates.filter((file) => !files.has(file)).sort()).toEqual(site.undrawn)
  })
})
