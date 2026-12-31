/**
 * Story 234: Settings opens on a page of cards. A tool opens on its own with a
 * way back; Structure and Code each open their own tree, which shows beside
 * their editors and nowhere else; addresses from before still open.
 */
import { expect, settle, signIn, test, treeRow, workInWorkspace } from './fixtures.ts'

const SETTINGS = '/crombolo/section/settings'
const STRUCTURE_TREE = 'section-sidebar:Crombolo.SectionSidebarMenu.Structure'
const CODE_TREE = 'section-sidebar:Crombolo.SectionSidebarMenu.Code'

test('Settings opens on cards, and each tool or tree opens from one', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  // Neither Umbraco's own deprecations nor Lit's development warnings reach the
  // console: they were noise to anyone using the back office.
  page.on('console', (message) => {
    const text = message.text()
    if (message.type() === 'warning' && /will be removed in version|lit\.dev\/msg/.test(text))
      errors.push(text)
  })
  // Which cards need a secret depends on the site, so these are stated.
  await page.route('**/crombolo/api/settings-attention', (route) =>
    route.fulfill({
      json: {
        items: [
          { card: 'Crombolo.Dashboard.Email', area: 'E-mail', reason: 'E-mail is not set up' },
          {
            card: 'Crombolo.Dashboard.Analytics',
            area: 'Analytics',
            reason: 'Figures need an API key',
          },
        ],
      },
    }),
  )
  await signIn(page)
  await page.goto(SETTINGS)

  const landing = page.locator('crombolo-settings-landing')
  await expect(landing.getByRole('heading', { name: 'Site' })).toBeVisible({ timeout: 30_000 })
  for (const group of ['Site', 'Health', 'History', 'Developers', 'Extensions'])
    await expect(landing.getByRole('heading', { name: group })).toBeVisible()
  // The landing page has a trail too, and it starts at Home.
  const landingTrail = page.locator('crombolo-breadcrumb')
  await expect(landingTrail.getByRole('link', { name: 'Home' })).toBeVisible()
  await expect(landingTrail).toContainText('Settings')
  // With no e-mail provider, the E-mail card is marked (story 340), with no banner on the page.
  await expect(landing.getByRole('status')).toHaveCount(0)
  await expect(landing.locator('crombolo-settings-card[heading="E-mail"]')).toHaveAttribute(
    'warning',
    'E-mail is not set up',
  )
  // Every card on the one pattern, its reason from the server (story 602).
  await expect(landing.locator('crombolo-settings-card[heading="Analytics"]')).toHaveAttribute(
    'warning',
    'Figures need an API key',
  )
  await expect(landing.locator('crombolo-settings-card[heading="Webhooks"]')).not.toHaveAttribute(
    'warning',
  )
  await expect(landing.locator('uui-box')).toHaveCount(0)
  // No tree and no tabs on the landing page.
  await expect(page.getByTestId(STRUCTURE_TREE)).toBeHidden()
  await expect(page.locator('umb-section-main-views')).toHaveCount(0)

  // A tool opens alone, headed by its name and the way back.
  await landing.getByRole('link', { name: /^Service status/ }).click()
  await expect(page).toHaveURL(/\/section\/settings\/dashboard\/health-check/)
  await expect(
    page.getByRole('heading', { name: 'Service status', exact: true }).first(),
  ).toBeVisible()
  await expect(page.getByTestId(STRUCTURE_TREE)).toBeHidden()
  await page.getByRole('link', { name: 'Settings' }).first().click()
  await expect(landing.getByRole('heading', { name: 'Site' })).toBeVisible()

  // Components opens its tree, Code's among it (stories 289, 524).
  await page.goto(`${SETTINGS}/structure`)
  await expect(page.getByTestId(STRUCTURE_TREE)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId(CODE_TREE)).toBeHidden()
  // A tree shown a second time once threw "reading 'forEach'" as its menu reopened.
  const menu = page.locator('crombolo-content-strip')
  await menu.getByRole('link', { name: 'Content' }).first().click()
  // Content opened in full first: leaving its workspace half made is not what is tried here.
  await expect(page.getByTestId('section-sidebar:Umb.SidebarMenu.Content')).toBeVisible()
  await expect(page.locator('umb-workspace')).toBeVisible()
  await settle(page)
  await menu.getByRole('link', { name: 'Components' }).click()
  await expect(page.getByTestId(STRUCTURE_TREE)).toBeVisible()
  await expect(page.locator(`crombolo-type-tree ${treeRow('Content types')}`)).toBeVisible()
  await expect(page.locator('crombolo-shared-code')).toBeVisible()

  // Extensions is a tool here (story 238), opening on its first tab.
  await page.goto(SETTINGS)
  await landing.getByRole('link', { name: /^Extensions/ }).click()
  await expect(page).toHaveURL(/\/section\/settings\/dashboard\/extensions\/marketplace$/)
  await expect(page.locator('crombolo-bundles-tool uui-tab')).toHaveText([
    'Marketplace',
    'Installed',
    'Created',
  ])
  const trail = page.locator('crombolo-breadcrumb')
  await expect(trail).toContainText('Extensions')

  // A tool that was in the Advanced tree opens without one.
  await page.goto(`${SETTINGS}/workspace/logviewer/view/overview`)
  await expect(page.locator('umb-workspace')).toBeVisible()
  await expect(page.getByTestId(STRUCTURE_TREE)).toBeHidden()
  await expect(page.getByTestId(CODE_TREE)).toBeHidden()
  await expect(page.getByRole('link', { name: 'Settings' }).first()).toBeVisible()

  expect(errors).toEqual([])
})

test('an address from before still opens, beside the right tree', async ({ page }) => {
  await signIn(page)
  // A content type's editor, straight from a link: Structure's tree beside it.
  await page.goto(`${SETTINGS}/workspace/document-type-root`)
  await expect(page.getByTestId(STRUCTURE_TREE)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId(CODE_TREE)).toBeHidden()

  // A stylesheet's: Components', with Shared code open (story 524).
  await workInWorkspace(page)
  await page.goto(`${SETTINGS}/workspace/stylesheet/create/parent/stylesheet-root/null`)
  await expect(page).toHaveURL(/\/section\/content\/structure\/workspace\/stylesheet\//)
  await expect(page.getByTestId(STRUCTURE_TREE)).toBeVisible()
  await expect(page.locator('crombolo-shared-code umb-menu')).toBeVisible()
  await expect(page.getByTestId(CODE_TREE)).toBeHidden()

  // Umbraco's welcome, which the landing page replaced.
  await page.goto(`${SETTINGS}/dashboard/welcome`)
  await expect(
    page.locator('crombolo-settings-landing').getByRole('heading', { name: 'Site' }),
  ).toBeVisible()
})
