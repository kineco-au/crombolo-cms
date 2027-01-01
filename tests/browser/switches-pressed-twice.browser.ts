/**
 * Story 1300: a switch pressed again before its first press is answered ends as it was pressed
 * last, says one thing to the eye and to a screen reader meanwhile, and goes back where refused.
 */
import type { Locator, Page, Request, Route } from '@playwright/test'
import { expect, inMain, settle, signIn, test } from './fixtures.ts'

const APPROVALS = '/crombolo/crombolo/api/approvals'
const FILES = '/crombolo/management/api/v1/partial-view'

const workflow = (alias: string, name: string) => ({
  alias,
  name,
  appliesTo: { branches: [], contentTypes: [] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  comments: 'optional',
  unpublish: false,
  onChange: 'keep',
  stages: [
    {
      alias: 'review',
      name: 'Review',
      approvers: ['admin'],
      required: 'one',
      next: [],
      sendBack: 'editor',
      position: { x: 0, y: 0 },
    },
  ],
})

/** Requests to these addresses wait until they are let go. */
async function held(page: Page, address: RegExp) {
  const waiting: Route[] = []
  let open = false
  await page.route(address, (route) => {
    if (open) return route.continue()
    waiting.push(route)
  })
  return {
    asked: () => expect.poll(() => waiting.length, { timeout: 10_000 }).toBeGreaterThan(0),
    letGo: async () => {
      open = true
      for (const route of waiting) await route.continue()
    },
  }
}

const pressed = (page: Page, input: Locator) =>
  page.locator('uui-toggle').filter({ has: input }).click()

/** What is drawn, and what a screen reader is told. */
const says = (input: Locator) =>
  input.evaluate((el: HTMLInputElement) => [el.checked, el.getAttribute('aria-checked') === 'true'])

/** Waits until all the screen asks of the address from here on is answered, and it asks nothing more. */
function answered(page: Page, address: RegExp) {
  const asked = new Set<Request>()
  let last = Date.now()
  const over = (request: Request) => {
    if (asked.delete(request)) last = Date.now()
  }
  page.on('request', (request) => {
    if (address.test(request.url())) asked.add(request)
  })
  page.on('requestfinished', over)
  page.on('requestfailed', over)
  return () =>
    expect.poll(() => asked.size === 0 && Date.now() - last > 700, { timeout: 20_000 }).toBe(true)
}

async function pressedTwice(page: Page, input: Locator, address: RegExp) {
  await expect(input).toBeAttached({ timeout: 30_000 })
  const [was] = await says(input)
  const quiet = answered(page, address)
  const answers = await held(page, address)
  await pressed(page, input)
  await answers.asked()
  await expect.poll(() => says(input)).toEqual([!was, !was])
  await pressed(page, input)
  await expect.poll(() => says(input)).toEqual([was, was])
  await answers.letGo()
  await quiet()
  await expect.poll(() => says(input)).toEqual([was, was])
}

test('a workflow turned off and on again ends on; refused, it stays as it is and says why', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('switch/pressedTwice')
  await signIn(page)
  const alias = 'pressedTwice'
  const at = `${APPROVALS}/workflows/${alias}`
  const saved = await page.request.put(at, { data: { workflow: workflow(alias, 'Pressed twice') } })
  expect(saved.status(), await saved.text()).toBe(200)
  try {
    await page.goto('/crombolo/section/settings/dashboard/workflows')
    const input = page.getByRole('switch', { name: 'Pressed twice', exact: true })
    await pressedTwice(page, input, /approvals\/switch\/pressedTwice/)
    const { items } = (await (await page.request.get(`${APPROVALS}/workflows`)).json()) as {
      items: Array<{ alias: string; enabled?: boolean }>
    }
    expect(items.find((w) => w.alias === alias)?.enabled).not.toBe(false)

    await page.unrouteAll()
    await page.route(/approvals\/switch\/pressedTwice/, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 409, json: { title: 'It is kept on here.' } })
        : route.continue(),
    )
    await pressed(page, input)
    await expect(page.getByText('It is kept on here.')).toBeVisible()
    await expect.poll(() => says(input)).toEqual([true, true])
  } finally {
    await page.unrouteAll()
    await page.request.delete(at, { data: { accept: ['workflow-requests-withdrawn'] } })
  }
})

test('a middleware turned off and on again ends on', async ({ page }) => {
  await signIn(page)
  const path = '/middleware/pressedTwice.ts'
  const content = `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const mark = defineRequestMiddleware(
  { name: 'Pressed twice', matcher: '/pressed-twice', order: 10 },
  () => new Response('It ran'),
)
`
  const made = await inMain(page, (headers) =>
    page.request.post(FILES, {
      headers,
      data: { name: 'pressedTwice.ts', parent: { path: '/middleware' }, content },
    }),
  )
  expect(made.status(), await made.text()).toBe(201)
  try {
    await page.goto('/crombolo/section/content/structure/middleware')
    await settle(page)
    const input = page.getByRole('switch', { name: 'Pressed twice', exact: true })
    await pressedTwice(page, input, /crombolo\/api\/middleware/)
    expect(await (await page.request.get('/pressed-twice')).text()).toBe('It ran')
  } finally {
    await page.unrouteAll()
    await inMain(page, (headers) =>
      page.request.delete(`${FILES}/${encodeURIComponent(path)}`, { headers }),
    )
  }
})

test('mentions by e-mail turned over and back ends as it was', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/profile')
  const input = page.getByRole('switch', { name: 'E-mail me mentions and replies' })
  const was = async () =>
    (await (await page.request.get('/crombolo/crombolo/api/comments/email')).json()) as object
  const before = await was()
  await pressedTwice(page, input, /comments\/email/)
  expect(await was()).toEqual(before)
})
