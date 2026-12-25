/**
 * Writes a page of each template of Harbourstone and the demo site, drawn with and without a
 * developer render's comments, and the stylesheets they link, for developer-render.browser.ts
 * (story 799). A process of its own: a site's forms are signed with the key of the last to start.
 */
import { writeFileSync } from 'node:fs'
import { drawnBothWays, every, SITES } from '../support/developer-sites.ts'
import { ORIGIN } from '../support/harness.ts'

export interface DrawnPage {
  page: string
  plain: string
  marked: string
}

const pages: DrawnPage[] = []
const styles: Record<string, string> = {}
for (const site of SITES) {
  const { h, compared, close } = await drawnBothWays(site)
  const templates = new Set<string | null>()
  for (const { page, plain, html, drawn } of compared) {
    const template = every(drawn.components).find(({ kind }) => kind === 'template')?.file ?? null
    if (templates.has(template)) continue
    templates.add(template)
    pages.push({ page: `${site.name} ${page}`, plain, marked: html })
    for (const [tag] of plain.matchAll(/<link [^>]*rel="stylesheet"[^>]*>/g)) {
      const href = /href="(\/[^"]*)"/.exec(tag)?.[1]
      if (!href || styles[href] !== undefined) continue
      styles[href] = await (await h.server.fetch(new Request(`${ORIGIN}${href}`))).text()
    }
  }
  await close()
}
writeFileSync(process.argv[2] as string, JSON.stringify({ pages, styles }))
process.exit(0)
