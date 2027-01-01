/**
 * Story 767: routes in Components. The row lists every address the site answers; a new one is
 * made from it in a workspace, asks first when it turns a protection off, and answers once published.
 */
import {
  expect,
  inMain,
  publishWorkspace,
  settle,
  signIn,
  test,
  treeRow,
  workInWorkspace,
} from './fixtures.ts'

const FILES = '/crombolo/management/api/v1/partial-view'

test('a route is made from the row, asked about, listed, published, answered and deleted', async ({
  page,
}) => {
  await signIn(page)
  const workspace = await workInWorkspace(page)
  try {
    await page.goto('/crombolo/section/content/structure/routes')
    await settle(page)
    const list = page.locator('crombolo-routes-overview')
    await list.getByRole('button', { name: 'New route' }).click({ timeout: 20_000 })
    const screen = page.locator('crombolo-route-module')
    await expect(screen.locator('umb-body-layout')).toHaveAttribute('headline', 'A new route')
    await screen.getByLabel('Name', { exact: true }).fill('hooks')
    const code = `import { ok, route } from '@crombolo/crombolo/routes'

export const stripe = route('/hooks/stripe', { POST: () => ok('taken') }, { csrf: false })
`
    // The code editor's own typing closes brackets as it goes, so it is given the text whole.
    await screen
      .locator('crombolo-type-file-editor')
      .evaluate(
        (editor, detail) =>
          editor.dispatchEvent(new CustomEvent('crombolo-edit', { detail, bubbles: true })),
        code,
      )
    await screen.getByRole('button', { name: 'Save' }).click()
    const dialog = page.locator('umb-confirm-modal')
    await expect(dialog).toContainText('Save hooks.ts?')
    await expect(dialog).toContainText('/hooks/stripe takes posts from other sites.')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page).toHaveURL(/structure\/routes\?module=hooks\.ts/)
    await expect(screen.getByText('1 route')).toBeVisible()
    await expect(screen.locator('[slot="panel"]')).toContainText('Anyone may call it')

    const tree = page.locator('crombolo-routes-tree')
    const row = tree.locator(treeRow('Routes')).first()
    await expect(row).toHaveAttribute('label', 'Routes 1')
    await row.getByText('Routes', { exact: true }).first().click()
    await expect(list.getByRole('link', { name: '/hooks/stripe' })).toBeVisible()
    await expect(list.getByText('Takes posts from other sites')).toBeVisible()

    expect((await page.request.post('/hooks/stripe')).status()).toBe(404)
    await publishWorkspace(page, workspace)
    expect(await (await page.request.post('/hooks/stripe')).json()).toBe('taken')
  } finally {
    await inMain(page, (headers) =>
      page.request.delete(`${FILES}/${encodeURIComponent('/routes/hooks.ts')}`, { headers }),
    )
  }
  expect((await page.request.post('/hooks/stripe')).status()).toBe(404)
})
