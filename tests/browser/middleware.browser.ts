/**
 * Story 770: middleware in Components. The row lists what runs, in order; a new one is made from it
 * in a workspace, moved before another, and runs once published; Main turns one off and on.
 */
import {
  expect,
  inMain,
  publishWorkspace,
  settle,
  signIn,
  test,
  treeRow,
  workInMain,
  workInWorkspace,
} from './fixtures.ts'

const FILES = '/crombolo/management/api/v1/partial-view'

const marks = (name: string, order: number) =>
  `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const mark = defineRequestMiddleware(
  { name: '${name}', matcher: '/marked/:path*', order: ${order} },
  () => new Response('${name}'),
)
`

test('a middleware is made from the row, listed, moved, published, and turned off and on', async ({
  page,
}) => {
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const says = async () => (await page.request.get('/marked/x')).text()
  try {
    await page.goto('/crombolo/section/content/structure/middleware')
    await settle(page)
    const list = page.locator('crombolo-middleware-overview')
    await expect(list.getByText('A request goes through')).toBeVisible({ timeout: 20_000 })
    await list.getByRole('button', { name: 'New middleware' }).click()
    const screen = page.locator('crombolo-middleware-module')
    await screen.getByLabel('Name', { exact: true }).fill('oldShop')
    // The code editor's own typing closes brackets as it goes, so it is given the text whole.
    await screen
      .locator('crombolo-type-file-editor')
      .evaluate(
        (editor, detail) =>
          editor.dispatchEvent(new CustomEvent('crombolo-edit', { detail, bubbles: true })),
        marks('Old shop', 10),
      )
    await screen.getByRole('button', { name: 'Save' }).click()
    await expect(page).toHaveURL(/structure\/middleware\?module=oldShop\.ts/)
    await expect(screen.getByText('1 middleware')).toBeVisible()
    expect(await says()).not.toBe('Old shop')

    const beside = await page.request.post(FILES, {
      headers: workspace.headers,
      data: {
        name: 'region.ts',
        parent: { path: '/middleware' },
        content: marks('Region', 20),
      },
    })
    expect(beside.status()).toBe(201)
    await page.goto('/crombolo/section/content/structure/middleware')
    await settle(page)
    const tree = page.locator('crombolo-middleware-tree')
    await expect(tree.locator(treeRow('Middleware')).first()).toHaveAttribute(
      'label',
      'Middleware 2',
    )
    await expect(list.getByText('2 in order')).toBeVisible()
    await expect(list.getByRole('link', { name: 'Old shop' })).toBeVisible()
    await expect(list.getByRole('button', { name: 'Move Old shop up' })).toBeDisabled()

    await list.getByRole('button', { name: 'Move Region up' }).click()
    await expect(list.getByRole('button', { name: 'Move Region up' })).toBeDisabled()

    await publishWorkspace(page, workspace)
    await expect.poll(says).toBe('Region')
    await workInMain(page)
    await page.goto('/crombolo/section/content/structure/middleware')
    await settle(page)
    // The switch's input is drawn over, so its box takes the click.
    await list.locator('uui-toggle[aria-label="Region"]').click()
    await expect(list.locator('uui-toggle[aria-label="Region"]')).not.toHaveAttribute('checked')
    await expect.poll(says).toBe('Old shop')
    await list.locator('uui-toggle[aria-label="Region"]').click()
    await expect.poll(says).toBe('Region')
  } finally {
    await inMain(page, async (headers) => {
      for (const name of ['oldShop.ts', 'region.ts'])
        await page.request.delete(`${FILES}/${encodeURIComponent(`/middleware/${name}`)}`, {
          headers,
        })
    })
  }
})
