/**
 * Story 275: each of Crombolo's own screens worked through with Tab alone. Every control a
 * screen shows must be reached, and must look different while it has the focus. On demand,
 * beside the axe sweep and with its list of screens: `bun run test:accessibility`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { Lookups, openShadowRoots, SCREENS, type Screen } from './accessibility-screens.ts'
import { expect, signIn, test } from './fixtures.ts'

/** Controls let through, each with why: none may be ours. */
const KNOWN: Array<{ inside: string; why: string }> = []

interface Walked {
  controls: string[]
  unreached: string[]
  unmarked: string[]
}

type Kb = {
  sigs: string[]
  names: Map<string, string>
  reached: Set<string>
  unmarked: Set<string>
  before: Map<string, string>
  look: (el: Element) => string
  around: (el: Element) => Element[]
  sig: (el: Element) => string
}

/**
 * Lists the screen's controls in the page, and how each looks before it has the focus. A
 * control is known by its place in the page, as a list drawn again makes its elements anew.
 */
function listControls(selector: string): number {
  const win = window as unknown as { kb: Kb }
  const all = (root: ParentNode): Element[] => {
    const out: Element[] = []
    for (const el of root.querySelectorAll('*')) {
      out.push(el)
      if (el.shadowRoot) out.push(...all(el.shadowRoot))
    }
    return out
  }
  const root = all(document).find((el) => el.matches(selector))
  if (!root) throw new Error(`no ${selector}`)
  const interactive =
    'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]'
  const up = (node: Node): Node | null => {
    const next = node.parentNode
    return next instanceof ShadowRoot ? next.host : next
  }
  const inert = (el: Element): boolean => {
    for (let at: Node | null = el; at; at = up(at))
      if (at instanceof HTMLElement && (at.inert || at.getAttribute('aria-hidden') === 'true'))
        return true
    return false
  }
  // The element and the few around it, across shadow roots: where a focus ring is drawn.
  const around = (el: Element): Element[] => {
    const out: Element[] = []
    for (let node: Node | null = el, i = 0; node && i < 6; node = up(node), i++)
      if (node instanceof Element) out.push(node)
    return out
  }
  const sig = (el: Element): string => {
    const steps: string[] = []
    for (let node: Node | null = el; node instanceof Element; node = up(node)) {
      const parent = node.parentNode
      const index = parent
        ? [...parent.children].filter((c) => c.tagName === node.tagName).indexOf(node)
        : 0
      steps.push(`${node.tagName}:${index}${parent instanceof ShadowRoot ? '#' : ''}`)
    }
    return steps.reverse().join('/')
  }
  const look = (el: Element): string =>
    around(el)
      .flatMap((e) =>
        [null, '::before', '::after'].map((pseudo) => {
          const s = getComputedStyle(e, pseudo)
          return [
            s.outlineStyle,
            s.outlineWidth,
            s.outlineColor,
            s.boxShadow,
            s.borderColor,
            s.backgroundColor,
            s.textDecorationLine,
            s.color,
          ].join('|')
        }),
      )
      .join('~')
  const name = (el: Element): string => {
    const host = (el.getRootNode() as ShadowRoot).host?.tagName.toLowerCase() ?? 'document'
    const words =
      el.getAttribute('aria-label') ??
      el.getAttribute('label') ??
      ((el.getRootNode() as ShadowRoot).host?.getAttribute('label') || null) ??
      el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40) ??
      ''
    return `${host} > ${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${words}"`
  }
  const controls = [root, ...all(root.shadowRoot ?? root)].filter((el) => {
    if (!(el instanceof HTMLElement) || !el.matches(interactive)) return false
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false
    if (!el.checkVisibility({ visibilityProperty: true })) return false
    const box = el.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) return false
    if (inert(el)) return false
    // A group of radio buttons is one stop: the one chosen, or the first.
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name) {
      const group = (el.getRootNode() as ParentNode).querySelectorAll(
        `input[type="radio"][name="${el.name}"]`,
      )
      const stop = [...group].find((r) => (r as HTMLInputElement).checked) ?? group[0]
      if (stop !== el) return false
    }
    return true
  })
  const sigs = controls.map(sig)
  win.kb = {
    sigs,
    names: new Map(controls.map((c, i) => [sigs[i] as string, name(c)])),
    reached: new Set(),
    unmarked: new Set(),
    before: new Map(controls.map((c, i) => [sigs[i] as string, look(c)])),
    look,
    around,
    sig,
  }
  return controls.length
}

/** After a Tab: notes the control that has the focus, and whether it looks any different. */
function noteFocus(): boolean {
  const kb = (window as unknown as { kb: Kb }).kb
  let at: Element | null = document.activeElement
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement
  if (at) {
    // The control itself, one it sits in, or one inside the row that took the focus.
    const here = kb.sig(at)
    const mine = kb.around(at).map((el) => [kb.sig(el), el] as const)
    const match =
      mine.find(([s]) => kb.sigs.includes(s)) ??
      ([
        kb.sigs.find((s) => s.startsWith(`${here}/`) && s.slice(here.length + 1).includes('#')),
        at,
      ] as const)
    const [own, el] = match
    if (own && !kb.reached.has(own)) {
      kb.reached.add(own)
      if (kb.look(el) === kb.before.get(own)) kb.unmarked.add(own)
    }
  }
  return kb.sigs.every((s) => kb.reached.has(s))
}

/** What is left: each control by its host, its tag and its words. */
function describeLeft(): Walked {
  const kb = (window as unknown as { kb: Kb }).kb
  const named = (s: string) => kb.names.get(s) ?? s
  return {
    controls: kb.sigs.map(named),
    unreached: kb.sigs.filter((s) => !kb.reached.has(s)).map(named),
    unmarked: [...kb.unmarked].map(named),
  }
}

async function walk(page: Page, screen: Screen, find: Lookups): Promise<Walked> {
  const selector = await screen.open(page, find)
  await expect(page.locator(selector).first()).toBeVisible({ timeout: 20_000 })
  if (!screen.live) await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  // Nothing focused while each control's own look is taken, so none starts out focused.
  await page.evaluate(() => {
    let at = document.activeElement as HTMLElement | null
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement as HTMLElement
    at?.blur()
  })
  await page.evaluate(listControls, selector.split(',')[0]?.trim() as string)
  // Round the whole page, header and sidebar included, until every control is reached.
  for (let i = 0; i < 600; i++) {
    await page.keyboard.press('Tab')
    if (await page.evaluate(noteFocus)) break
  }
  return page.evaluate(describeLeft)
}

test("every control on Crombolo's screens is reached with Tab and shows its focus", async ({
  page,
  browser,
  diagnostics,
}) => {
  test.setTimeout(30 * 60_000)
  diagnostics.allowed.push('/remote/', 'job=none', 'Context request was cancelled')
  await page.addInitScript(openShadowRoots)
  await signIn(page)
  page.setDefaultTimeout(15_000)
  const find = new Lookups(page)
  const results: Record<string, Walked | string> = {}
  const write = () => {
    mkdirSync('output', { recursive: true })
    writeFileSync(join('output', 'keyboard.json'), JSON.stringify(results, null, 1))
  }
  for (const screen of SCREENS) {
    await test.step(screen.name, async () => {
      try {
        if (screen.signedOut) {
          const context = await browser.newContext()
          await context.addInitScript(openShadowRoots)
          const outside = await context.newPage()
          outside.setDefaultTimeout(15_000)
          try {
            results[screen.name] = await walk(outside, screen, find)
          } finally {
            await context.close()
          }
        } else results[screen.name] = await walk(page, screen, find)
      } catch (error) {
        results[screen.name] = `did not open: ${(error as Error).message.split('\n')[0]}`
      }
      await screen.close?.(page)
      write()
    })
  }
  const known = (line: string) => KNOWN.some((k) => line.includes(k.inside))
  const problems = Object.entries(results).flatMap(([name, walked]) =>
    typeof walked === 'string'
      ? [`${name}: ${walked}`]
      : [
          ...walked.unreached.filter((c) => !known(c)).map((c) => `${name}: not reached: ${c}`),
          ...walked.unmarked.filter((c) => !known(c)).map((c) => `${name}: no visible focus: ${c}`),
        ],
  )
  expect(problems).toEqual([])
})
