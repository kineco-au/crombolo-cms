/**
 * Story 691: a covered page is rolled back in a workspace. Its *Rollback* lists Main's versions
 * and the workspace's own, tagged; picking one shows what rolls back, Main's changes since
 * tagged; *Roll back* makes the workspace's newest version, and Main keeps the page as it was.
 */
import type { Page } from '@playwright/test'
import {
  workspaceControl as controlButton,
  expect,
  goToSection,
  settle,
  showInTree,
  signIn,
  workspaceSwitch as switchButton,
  test,
} from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const APPROVALS = '/crombolo/crombolo/api/approvals'

async function coveredPage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const values = (title: string) => [{ alias: 'title', culture: null, segment: null, value: title }]
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: type.id },
      template: null,
      parent: null,
      values: values('First'),
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string
  const read = await page.request.get(`${API}/document/${key}`)
  const saved = await page.request.put(`${API}/document/${key}`, {
    headers: { 'if-match': read.headers().etag ?? '*' },
    data: {
      template: null,
      values: values('Second'),
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(saved.status()).toBe(200)
  return key
}

test('Rollback in a workspace lists both histories and rolls the whole version back there', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'provideAt is not a function')
  const NAME = `Rolling ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await coveredPage(page, NAME)
  const alias = `rollback${key.slice(0, 8)}`
  const covered = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Rollback check',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: false,
        selfApproval: 'allowed',
        comments: 'optional',
        unpublish: true,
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
      },
    },
  })
  expect(covered.status(), await covered.text()).toBe(200)
  try {
    await goToSection(page, 'Content')
    await settle(page)
    await controlButton(page, 'New workspace').click()
    const made = page.locator('dialog.crombolo-workspace-dialog')
    await made.locator('input[name="name"]').fill(`${NAME} back`)
    await made.getByRole('button', { name: 'Create' }).click()
    await expect(switchButton(page)).toContainText(`${NAME} back`)

    const tree = page.locator('umb-section-sidebar')
    await showInTree(page, NAME)
    await expect(async () => {
      // A miss that opened another dialog is closed, so the next try can reach the tree.
      await page.keyboard.press('Escape')
      const link = tree
        .getByRole('link', { name: NAME, exact: true })
        .filter({ visible: true })
        .last()
      // Away from the sidebar's bottom edge, where a long tree's last row puts its buttons.
      await link.evaluate((row) => row.scrollIntoView({ block: 'center' }))
      await link.hover()
      await page
        .getByRole('button', { name: `View actions for '${NAME}'` })
        .filter({ visible: true })
        .last()
        .click({ force: true, timeout: 2_000 })
      await page
        .getByTestId('entity-action:Crombolo.EntityAction.Document.Rollback')
        .filter({ visible: true })
        .click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await expect(page.getByTestId('entity-action:Umb.EntityAction.Document.Rollback')).toHaveCount(
      0,
    )

    const dialog = page.locator('dialog.crombolo-rollback-dialog')
    await expect(dialog).toHaveAttribute('aria-label', `Roll back ${NAME}`)
    const rows = dialog.locator('.versions label')
    // Main's two publishes, each the save and its publish.
    await expect(rows).toHaveCount(4)
    await expect(rows.first()).toContainText('Main')
    await rows.last().locator('input').check()
    await expect(dialog.getByRole('heading', { name: 'Rolls back' })).toBeVisible()
    const field = dialog.locator('.field', { hasText: 'Title' })
    await expect(field.locator('s')).toHaveText('Second')
    await expect(field.locator('.then')).toHaveText('First')
    await expect(field).toContainText('Changed in Main since')

    await dialog.getByRole('button', { name: 'Roll back', exact: true }).click()
    await expect(dialog.getByRole('status')).toContainText('Rolled back to')
    await expect(rows).toHaveCount(5)
    await expect(rows.first()).toContainText('This workspace')
    await expect(rows.first()).toContainText('rolled back to')
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    const workspace = (
      (await (await page.request.get('/crombolo/crombolo/api/workspaces')).json()) as {
        items: Array<{ key: string; name: string }>
      }
    ).items.find((w) => w.name === `${NAME} back`)?.key as string
    const title = async (headers: Record<string, string>) =>
      (
        (await (await page.request.get(`${API}/document/${key}`, { headers })).json()) as {
          values: Array<{ alias: string; value: unknown }>
        }
      ).values.find((v) => v.alias === 'title')?.value
    expect(await title({ 'crombolo-workspace': workspace })).toBe('First')
    expect(await title({})).toBe('Second')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
