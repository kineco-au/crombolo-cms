/**
 * Story 771: Middleware with a workspace chosen. One off live is turned on for the workspace, its
 * own is moved, and its merge view lists the one it adds and the one that stays off.
 */
import { confirmPublish, expect, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

const FILES = '/crombolo/management/api/v1/partial-view'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const SWITCH = '/crombolo/crombolo/api/middleware/switch'

test('a workspace turns one on for itself, moves its own, and its merge says both', async ({
  page,
}) => {
  await signIn(page)
  const word = `m${Math.random().toString(36).slice(2, 7)}`
  const marks = (name: string, matcher: string, order: number) =>
    `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const mark = defineRequestMiddleware(
  { name: '${name}'${matcher && `, matcher: '${matcher}'`}, order: ${order} },
  (request, next) => (new URL(request.url).pathname === '/${word}' ? new Response('${name}') : next()),
)
`
  const make = async (file: string, content: string, workspace?: string) => {
    const made = await page.request.post(FILES, {
      headers: workspace ? { 'crombolo-workspace': workspace } : {},
      data: { name: file, parent: { path: '/middleware' }, content },
    })
    expect(made.status(), await made.text()).toBe(201)
  }
  const says = async () => (await page.request.get(`/${word}`)).text()
  const shop = `Shop ${word}`
  const region = `Region ${word}`
  try {
    await make(`${word}-shop.ts`, marks(shop, `/${word}`, 10))
    const off = await page.request.put(SWITCH, { data: { name: shop, on: false } })
    expect(off.ok(), await off.text()).toBe(true)
    const name = `Spring ${word}`
    const opened = await page.request.post(WORKSPACES, { data: { name } })
    const { key } = (await opened.json()) as { key: string }
    await make(`${word}-region.ts`, marks(region, '', 20), key)

    await page.evaluate(
      ([key, name]) => sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key, name })),
      [key, name],
    )
    await page.goto('/crombolo/section/content/structure/middleware')
    await settle(page)
    await expect(workspaceSwitch(page)).toContainText(name, { timeout: 20_000 })
    const list = page.locator('crombolo-middleware-overview')
    await expect(list.getByText('2 in order')).toBeVisible({ timeout: 20_000 })
    await expect(list.getByRole('button', { name: 'New middleware' })).toBeVisible()

    const toggle = (of: string) => list.locator(`uui-toggle[aria-label="${of}"]`)
    await expect(toggle(region)).toHaveAttribute('disabled')
    const isOn = () => toggle(shop).evaluate((one: HTMLInputElement) => one.checked)
    expect(await isOn()).toBe(false)
    await toggle(shop).click()
    // The switch as the site has it, not as the click left it.
    await expect
      .poll(async () => {
        const answer = await page.request.get('/crombolo/crombolo/api/middleware', {
          headers: { 'crombolo-workspace': key },
        })
        const { middleware } = (await answer.json()) as {
          middleware: Array<{ name: string; on: boolean }>
        }
        return middleware.find((one) => one.name === shop)?.on
      })
      .toBe(true)
    expect(await isOn()).toBe(true)
    expect(await says()).not.toBe(shop)

    await list.getByRole('button', { name: `Move ${region} up` }).click()
    await expect(list.getByRole('button', { name: `Move ${region} up` })).toBeDisabled()

    await page.goto(`/crombolo/section/content/workspaces?workspace=${key}&view=publish`)
    await settle(page)
    const section = page.locator('.field.middleware')
    await expect(section.getByRole('heading', { name: 'Middleware' })).toBeVisible()
    const added = section.locator('li').filter({ hasText: region }).first()
    await expect(added).toContainText('Added')
    await expect(added).toContainText('Request')
    await expect(added).toContainText('Runs on every page')
    await expect(section.locator('li').filter({ hasText: 'Stays off' })).toContainText(shop)
    await page.getByRole('button', { name: 'Publish' }).last().click()
    await confirmPublish(page)
    await expect.poll(says, { timeout: 20_000 }).toBe(region)
  } finally {
    // Publishing leaves the workspace, which loads the page again.
    await expect(() =>
      page.evaluate(() => sessionStorage.removeItem('crombolo.workspace')),
    ).toPass()
    for (const file of ['shop', 'region'])
      await page.request.delete(`${FILES}/${encodeURIComponent(`/middleware/${word}-${file}.ts`)}`)
  }
})
