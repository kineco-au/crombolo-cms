/**
 * Story 275: Crombolo's own screens used from the keyboard, and what a screen reader is told.
 * The workflow designer's stages move with the arrow keys and connect with Enter; a form's
 * fields and pages move with Alt and the arrows; a save, an error and a dialog each put the
 * focus somewhere sensible and say what happened.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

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

const FORMS = '/crombolo/crombolo/api/forms'
const KEYBOARD_FORM = '4c1d7b52-6f0e-4a39-9b8d-2e5a7c913f60'

/** A form of the designer's, asking nothing yet, saved and opened. */
async function newForm(page: Page): Promise<Locator> {
  const saved = await page.request.put(FORMS, {
    data: {
      key: KEYBOARD_FORM,
      alias: 'keyboardForm',
      name: 'Keyboard form',
      storeEntries: true,
      requiresApproval: false,
      honeypot: true,
      pages: [{ groups: [{ columns: 1, fields: [] }] }],
      handlers: [],
    },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  await page.goto(`/crombolo/section/content/forms/view/forms?form=${KEYBOARD_FORM}`)
  const editor = page.locator('crombolo-forms-overview')
  await expect(editor.getByRole('textbox', { name: 'Name', exact: true })).toBeVisible()
  return editor
}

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

test("a form's field and page move with Alt and the arrows, the focus going with them", async ({
  page,
}) => {
  await signIn(page)
  const editor = await newForm(page)
  for (const caption of ['First', 'Second']) {
    await editor.getByRole('button', { name: 'Add a field' }).first().click()
    await editor.locator('crombolo-form-word-input[label="Caption"] input').last().fill(caption)
  }

  await editor
    .locator('uui-table-row[data-at="0-0-0"] uui-button[label="Move field down"] button')
    .focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(said(editor)).toHaveText('First moved down')
  await expect(
    editor.locator('uui-table-row[data-at="0-0-1"] uui-button[label="Move field down"]'),
  ).toBeFocused()
  await expect(
    editor.locator(
      'uui-table-row[data-at="0-0-1"] crombolo-form-word-input[label="Caption"] input',
    ),
  ).toHaveValue('First')

  // In a text box Alt and the arrows are left to it.
  await editor
    .locator('uui-table-row[data-at="0-0-1"] crombolo-form-word-input[label="Caption"] input')
    .press('Alt+ArrowUp')
  await expect(
    editor.locator(
      'uui-table-row[data-at="0-0-1"] crombolo-form-word-input[label="Caption"] input',
    ),
  ).toHaveValue('First')

  await editor.getByRole('button', { name: 'Add a page' }).click()
  await editor
    .locator('section.page[data-at="0"] uui-button[label="Move page down"] button')
    .focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(said(editor)).toHaveText(/moved down$/)
  await expect(
    editor.locator('section.page[data-at="1"] uui-button[label="Move page up"]'),
  ).toBeFocused()
})

test('a save is said and leaves the focus on what was saved; a refusal is said and focused', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('/crombolo/api/forms')
  await signIn(page)
  const editor = await newForm(page)
  await editor.getByRole('button', { name: 'Add a field' }).first().click()
  await editor.locator('crombolo-form-word-input[label="Caption"] input').last().fill('Your name')

  // An alias that cannot be: the save is refused, said at once, and the focus goes to why.
  const alias = editor.locator('crombolo-alias-input').first()
  await alias.getByRole('button', { name: /^Unlock/ }).click()
  await alias.locator('uui-input input').fill('9lives')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  const problems = editor.locator('crombolo-callout.problems')
  await expect(problems).toHaveAttribute('role', 'alert')
  await expect(problems).toContainText('cannot name a form')
  await expect(problems).toBeFocused()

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
  await alias.locator('uui-input input').fill('keyboardForm')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Said).said))
    .toContain('Form saved')
  const row = editor.locator('uui-table-row[data-alias="keyboardForm"]')
  await expect(row.getByRole('button', { name: 'Edit' })).toBeFocused()

  // A dialog takes the focus, and gives it back where it was asked from.
  const remove = row.getByRole('button', { name: 'Delete' })
  await remove.focus()
  await page.keyboard.press('Enter')
  const dialog = page.locator('umb-confirm-modal')
  await expect(dialog).toContainText('Delete the form "Keyboard form"?')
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
