/**
 * Story 770: middleware in Components. The row lists what runs, in order; a new one is made from it,
 * runs at once, is moved before another, and is turned off and on.
 */
import { expect, settle, signIn, test, treeRow } from './fixtures.ts'

const FILES = '/crombolo/management/api/v1/partial-view'

const marks = (name: string, order: number) =>
  `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const mark = defineRequestMiddleware(
  { name: '${name}', matcher: '/marked/:path*', order: ${order} },
  () => new Response('${name}'),
)
`

test('a middleware is made from the row, listed, moved, and turned off and on', async ({
  page,
}) => {
  await signIn(page)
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
    expect(await says()).toBe('Old shop')

    const beside = await page.request.post(FILES, {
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
    expect(await says()).toBe('Region')

    // The switch's input is drawn over, so its box takes the click.
    await list.locator('uui-toggle[aria-label="Region"]').click()
    await expect(list.locator('uui-toggle[aria-label="Region"]')).not.toHaveAttribute('checked')
    await expect.poll(says).toBe('Old shop')
    await list.locator('uui-toggle[aria-label="Region"]').click()
    await expect.poll(says).toBe('Region')
  } finally {
    for (const name of ['oldShop.ts', 'region.ts'])
      await page.request.delete(`${FILES}/${encodeURIComponent(`/middleware/${name}`)}`)
  }
})
