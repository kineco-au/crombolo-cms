/**
 * Story 275: each of Crombolo's own screens, in each theme, checked by axe. A serious or
 * critical finding fails it, unless `KNOWN` names it as Umbraco's and
 * `docs/backoffice-hosting.md` lists it. Every finding is written to
 * `output/accessibility-<theme>.json`. Not part of the browser suite: `bun run test:accessibility`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { Lookups, openShadowRoots, SCREENS, type Screen } from './accessibility-screens.ts'
import { expect, settle, signIn, test } from './fixtures.ts'

const THEMES = [
  { name: 'light', label: 'Light', alias: 'umb-light-theme' },
  { name: 'dark', label: 'Dark', alias: 'Crombolo.Theme.Dark' },
  {
    name: 'high-contrast',
    label: 'High contrast (Experimental)',
    alias: 'umb-high-contrast-theme',
  },
] as const

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const FAILING = new Set(['serious', 'critical'])

/** Findings inside Umbraco's own components, too large to change in the fork: listed in docs/backoffice-hosting.md. */
const KNOWN: Array<{
  rule: string
  inside: string
  theme?: string
  /** The screens it is let through on, by name: every one where none is named. */
  screens?: string[]
  why: string
}> = [
  {
    rule: 'color-contrast',
    inside: 'uui-input-lock',
    why: "A locked alias is drawn at 55% opacity by UUI's own input, from npm: 4.48:1 in Light",
  },
  {
    rule: 'color-contrast',
    inside: 'umb-code-editor',
    theme: 'high-contrast',
    why: "The code editor's own high contrast colours for markup, 3.99:1",
  },
  {
    rule: 'color-contrast',
    inside: 'umb-input-entity-data >> #btn-add',
    screens: ['A page in the recycle bin', 'Where a deleted page is restored to'],
    why: "Choose in a picker that is read only: disabled, but UUI draws it as a link without an address, which axe can't tell is inactive",
  },
]

export interface Finding {
  screen: string
  rule: string
  impact: string
  ours: boolean
  target: string
  html: string
  help: string
  summary: string
}

const pathOf = (target: unknown): string =>
  (Array.isArray(target) ? target : [target])
    .map((part) => (Array.isArray(part) ? part.join(' >> ') : String(part)))
    .join(' >> ')

/** Whose markup it is: the element whose shadow root holds it, or the node itself. */
function ownedByCrombolo(target: string): boolean {
  const parts = target.split(' >> ')
  const host = parts.at(-2) ?? ''
  const node = parts.at(-1) ?? ''
  return /^crombolo-/.test(host) || /^crombolo-/.test(node)
}

const known = (finding: Finding, theme: string) =>
  KNOWN.some(
    (k) =>
      k.rule === finding.rule &&
      finding.target.includes(k.inside) &&
      (k.theme === undefined || k.theme === theme) &&
      (k.screens === undefined || k.screens.includes(finding.screen)),
  )

async function choose(page: Page, label: string): Promise<void> {
  await page.goto('/crombolo/section/profile')
  await settle(page)
  await page.locator('crombolo-profile-appearance select').selectOption({ label })
}

async function scan(page: Page, screen: Screen, find: Lookups): Promise<Finding[]> {
  const selector = await screen.open(page, find)
  await expect(page.locator(selector).first()).toBeVisible({ timeout: 20_000 })
  if (!screen.live) await page.waitForLoadState('networkidle')
  // Lit renders after the element shows; one frame more lets its children settle.
  await page.waitForTimeout(500)
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  return result.violations.flatMap((violation) =>
    violation.nodes.map((node) => {
      const target = pathOf(node.target)
      return {
        screen: screen.name,
        rule: violation.id,
        impact: violation.impact ?? 'minor',
        ours: ownedByCrombolo(target),
        target,
        html: node.html.slice(0, 200),
        help: violation.help,
        summary: (node.failureSummary ?? '').slice(0, 300),
      }
    }),
  )
}

for (const theme of THEMES) {
  test(`Crombolo's screens pass axe in ${theme.label}`, async ({ page, browser, diagnostics }) => {
    test.setTimeout(20 * 60_000)
    // A screen opened without its entity answers 404 from the API, which the screen says itself.
    diagnostics.allowed.push('/remote/', 'job=none', 'Context request was cancelled')
    await page.addInitScript(openShadowRoots)
    await signIn(page)
    // A screen that cannot be opened is named, not waited on until the test's own limit.
    page.setDefaultTimeout(15_000)
    const find = new Lookups(page)
    const write = () => {
      mkdirSync('output', { recursive: true })
      writeFileSync(
        join('output', `accessibility-${theme.name}.json`),
        JSON.stringify({ findings, unreached }, null, 1),
      )
    }
    const findings: Finding[] = []
    const unreached: string[] = []
    try {
      await choose(page, theme.label)
      for (const screen of SCREENS) {
        await test.step(screen.name, async () => {
          try {
            if (screen.signedOut) {
              const context = await browser.newContext()
              await context.addInitScript(openShadowRoots)
              await context.addInitScript(
                ([key, value]) => localStorage.setItem(key as string, value as string),
                ['umb-theme-alias', theme.alias],
              )
              const outside = await context.newPage()
              outside.setDefaultTimeout(15_000)
              try {
                findings.push(...(await scan(outside, screen, find)))
              } finally {
                await context.close()
              }
            } else findings.push(...(await scan(page, screen, find)))
          } catch (error) {
            mkdirSync(join('output', 'accessibility-unreached'), { recursive: true })
            await page
              .screenshot({
                path: join(
                  'output',
                  'accessibility-unreached',
                  `${theme.name}-${screen.name.replace(/\W+/g, '-')}.png`,
                ),
              })
              .catch(() => {})
            unreached.push(`${screen.name}: ${(error as Error).message.split('\n')[0]}`)
          }
          await screen.close?.(page)
          write()
        })
      }
    } finally {
      await choose(page, 'Light')
    }
    write()
    expect(unreached, 'every screen opens').toEqual([])
    const failing = findings.filter((f) => FAILING.has(f.impact) && !known(f, theme.name))
    expect(
      failing.map(
        (f) =>
          `${f.screen}: ${f.rule} (${f.impact}) at ${f.target.split(' >> ').slice(-3).join(' >> ')}`,
      ),
      `serious or critical findings in ${theme.label}`,
    ).toEqual([])
  })
}
