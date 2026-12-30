/**
 * Story 275: Crombolo's own screens used from the keyboard, and what a screen reader is told.
 * The workflow designer's stages move with the arrow keys and connect with Enter; a save
 * is said, and a dialog takes the focus and gives it back.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, signIn, test, workInWorkspace } from './fixtures.ts'

const WORKFLOWS = '/crombolo/crombolo/api/approvals/workflows'

const WORKFLOW = {
  alias: 'keyboardCheck',
  name: 'Keyboard check',
  appliesTo: { branches: [], contentTypes: [] },
  publishersMaySkip: true,
  selfApproval: 'refused',
  comments: 'optional',
  unpublish: false,
  onChange: 'keep',
  stages: [
    {
      alias: 'review',
      name: 'Review',
      approvers: ['admin'],
      required: 'one',
      next: ['signOff', 'legal'],
      sendBack: 'editor',
      position: { x: 0, y: 0 },
    },
    {
      alias: 'signOff',
      name: 'Sign off',
      approvers: ['admin'],
      required: 'one',
      next: [],
      sendBack: 'editor',
      position: { x: 300, y: 0 },
    },
    {
      alias: 'legal',
      name: 'Legal',
      approvers: ['admin'],
      required: 'one',
      next: [],
      sendBack: 'editor',
      position: { x: 600, y: 0 },
    },
  ],
}

const said = (host: Locator) => host.locator('.said')

test('a workflow stage moves with the arrow keys and connects with Enter, each said', async ({
  page,
}) => {
  await signIn(page)
  const saved = await page.request.put(`${WORKFLOWS}/${WORKFLOW.alias}`, {
    data: { workflow: WORKFLOW },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  try {
    await page.goto(`/crombolo/section/settings/dashboard/workflows?workflow=${WORKFLOW.alias}`)
    const designer = page.locator('crombolo-workflow-designer')
    await designer.getByRole('tab', { name: 'Stages' }).click()

    const review = designer.getByRole('button', { name: /^Review:/ })
    await review.focus()
    await page.keyboard.press('ArrowRight')
    await expect(review).toHaveAttribute('transform', 'translate(10, 0)')
    await expect(said(designer)).toHaveText('Review moved')
    await page.keyboard.press('Shift+ArrowDown')
    await expect(review).toHaveAttribute('transform', 'translate(10, 50)')
    await expect(review).toBeFocused()

    await designer.getByRole('button', { name: 'Connect stages' }).press('Enter')
    await designer.getByRole('button', { name: /^Sign off:/ }).press('Enter')
    await expect(said(designer)).toHaveText('Drawing from Sign off')
    await designer.getByRole('button', { name: /^Legal:/ }).press('Enter')
    await expect(said(designer)).toHaveText('Arrow drawn from Sign off to Legal')

    const arrow = designer.getByRole('button', { name: 'Remove the arrow from Sign off to Legal' })
    await arrow.press('Delete')
    await expect(arrow).toHaveCount(0)
  } finally {
    await page.request.delete(`${WORKFLOWS}/${WORKFLOW.alias}`)
  }
})

test('a save is said, and a dialog gives the focus back where it was asked from', async ({
  page,
}) => {
  await signIn(page)
  const made = await page.request.put(`${WORKFLOWS}/${WORKFLOW.alias}`, {
    data: { workflow: WORKFLOW },
  })
  expect(made.status(), await made.text()).toBe(200)
  try {
    await page.goto(`/crombolo/section/settings/dashboard/workflows?workflow=${WORKFLOW.alias}`)
    const designer = page.locator('crombolo-workflow-designer')
    await designer
      .locator('umb-input-with-alias')
      .getByRole('textbox', { name: 'Name', exact: true })
      .fill('Keyboard check again')
    await page.evaluate(() => {
      const heard: string[] = []
      ;(window as unknown as Said).said = heard
      new MutationObserver((changes) => {
        for (const change of changes)
          for (const node of change.addedNodes)
            if (node instanceof HTMLElement && node.getAttribute('role') === 'alert')
              heard.push(node.textContent ?? '')
      }).observe(document.body, { childList: true, subtree: true })
    })
    await designer.getByRole('button', { name: 'Save', exact: true }).click()
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Said).said))
      .toContain('Workflow saved')
  } finally {
    await page.request.delete(`${WORKFLOWS}/${WORKFLOW.alias}`)
  }

  // One of its own on every try.
  const { headers } = await workInWorkspace(page)
  const alias = `keyboard${crypto.randomUUID().replace(/[^a-z]/g, '')}`
  const form = await page.request.post('/crombolo/crombolo/api/site-forms/new', {
    headers,
    data: { alias, name: 'Keyboard form', type: 'steppedBooking' },
  })
  expect(form.status(), await form.text()).toBe(201)
  await page.goto('/crombolo/section/content/structure/forms')
  const row = page.locator(`crombolo-forms-overview uui-table-row[data-alias="${alias}"]`)
  const remove = row.getByRole('button', { name: 'Delete' })
  await remove.focus()
  await page.keyboard.press('Enter')
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog).toContainText(`Delete "${alias}.tsx"?`)
  expect(await insideDialog(page)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(remove).toBeFocused()

  await remove.click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(row).toHaveCount(0)
})

/** What Umbraco's announcer, a live region in the page itself, was given to say. */
type Said = { said: string[] }

/** Whether the focus, followed through shadow roots, is inside the open dialog. */
const insideDialog = (page: Page) =>
  page
    .waitForFunction(
      () => {
        let at: Element | null = document.activeElement
        while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement
        for (
          let node: Node | null = at;
          node;
          node = (node as Element).parentNode ?? (node as ShadowRoot).host
        )
          if (node instanceof Element && node.tagName === 'UMB-CONFIRM-MODAL') return true
        return false
      },
      undefined,
      { timeout: 10_000 },
    )
    .then(
      () => true,
      () => false,
    )
