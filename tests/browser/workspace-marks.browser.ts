/**
 * Story 667: the workspace shows what was accepted and rejected. Its approver looks round it
 * from the Inbox, rejects its page on the review bar with a note, sees the tree mark it,
 * and goes back to the request, where the mark is the same. Sent back, its owner finds the
 * rejection above the page's fields, and the Changes list filtered to Rejected with its box.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  settle,
  showInTree,
  signIn,
  workspaceSwitch as switchButton,
  test,
} from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'

async function homePage(page: Page, name: string): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: type.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

async function retitle(page: Page, key: string, title: string, workspace: string) {
  const headers = { 'crombolo-workspace': workspace }
  const read = await page.request.get(`${API}/document/${key}`, { headers })
  const document = (await read.json()) as { values: Array<{ alias: string; value: unknown }> }
  const put = await page.request.put(`${API}/document/${key}`, {
    headers: { ...headers, 'if-match': read.headers().etag ?? '*' },
    data: {
      ...document,
      values: document.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v)),
    },
  })
  expect(put.status(), await put.text()).toBe(200)
}

/** A workflow over this page alone, decided by administrators, so the rest of the suite merges as before. */
async function coverPage(page: Page, key: string): Promise<string> {
  const alias = `marks${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Editorial review',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: false,
        selfApproval: 'allowed',
        comments: 'optional',
        unpublish: true,
        onChange: 'keep',
        stages: [
          {
            alias: 'editor',
            name: 'Editor',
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
  expect(saved.status(), await saved.text()).toBe(200)
  return alias
}

test('reviewed inside the workspace, then its owner finds the rejection on the page and in the list', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Christmas menu ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Spring ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  const alias = await coverPage(page, key)
  try {
    const made = await page.request.post(WORKSPACES, { data: { name: WORKSPACE } })
    expect(made.status(), await made.text()).toBe(201)
    const workspace = ((await made.json()) as { key: string }).key
    await retitle(page, key, 'Keep it up', workspace)
    const findings = (
      (await (await page.request.get(`${WORKSPACES}/${workspace}/publish`)).json()) as {
        findings?: Array<{ id: string }>
      }
    ).findings
    const sent = await page.request.post(`${WORKSPACES}/${workspace}/send`, {
      data: { accept: (findings ?? []).map((f) => f.id) },
    })
    expect(sent.status(), await sent.text()).toBe(201)

    // Look round its site: the workspace opens at the page, with the review bar.
    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    await settle(page)
    await page.locator('crombolo-inbox .row').filter({ hasText: WORKSPACE }).click()
    const review = page.locator('crombolo-workspace-review')
    await review.getByRole('button', { name: 'Look round its site' }).click()
    await expect(page).toHaveURL(new RegExp(`document/edit/${key}`), { timeout: 30_000 })
    await expect(switchButton(page)).toContainText(WORKSPACE)
    const bar = page.locator('crombolo-review-bar')
    await expect(bar).toContainText('Editorial review', { timeout: 30_000 })
    await expect(bar).toContainText('0 of 1 marked')

    // Rejected there, and why said beside the page: the tally and the tree say so.
    await bar.getByRole('button', { name: 'Reject' }).click()
    // The bar's marks are uui-buttons: the pressed state is on the element, not its inner button.
    await expect(bar.locator('uui-button[label="Reject"]')).toHaveAttribute(
      'aria-pressed',
      'true',
      { timeout: 30_000 },
    )
    await expect(bar).toContainText('1 of 1 marked, 1 rejected')
    const comments = page.locator('crombolo-comments-panel')
    const why = comments.locator('crombolo-comment-composer.item')
    await why.locator('textarea').fill('Keep it up until 6 January.')
    await why.getByRole('button', { name: 'Comment' }).click()
    await expect(comments.locator('li')).toContainText('Keep it up until 6 January.', {
      timeout: 30_000,
    })
    await expect(comments.locator('li')).toContainText('Rejected')
    await expect(bar).toContainText('1 comment')
    await showInTree(page, NAME)
    await expect(page.getByRole('img', { name: `Rejected in ${WORKSPACE}` }).first()).toBeVisible({
      timeout: 30_000,
    })

    // Back to the request: the same mark, in Main again.
    await bar.getByRole('button', { name: 'Back to the request' }).click()
    const again = page.locator('crombolo-workspace-review')
    await expect(
      again.getByRole('group', { name: NAME }).getByRole('button', { name: 'Reject' }),
    ).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
    await again.getByRole('button', { name: 'Send back' }).click()
    await expect
      .poll(
        async () =>
          (
            (await (await page.request.get(`${WORKSPACES}/${workspace}/request`)).json()) as {
              past: Array<{ state: string }>
            }
          ).past[0]?.state,
        { timeout: 30_000 },
      )
      .toBe('sent-back')

    // Its owner opens the page in the workspace: the rejection is above its fields.
    await page.evaluate(
      ([k, name]) => sessionStorage.setItem('crombolo.workspace', JSON.stringify({ key: k, name })),
      [workspace, WORKSPACE],
    )
    await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
    await settle(page)
    const line = page.locator('crombolo-rejected-line')
    await expect(line).toContainText('Rejected', { timeout: 30_000 })
    await expect(line).toContainText('Editorial review')
    await line.getByRole('button', { name: '1 comment' }).click()
    await expect(comments).toContainText('Keep it up until 6 January.', { timeout: 30_000 })
    await expect(line.getByRole('button', { name: 'Undo change' })).toBeEnabled()

    // The Changes list, filtered: the row's mark, and its box with Back to the request.
    await switchButton(page).click()
    await page
      .locator('crombolo-workspace-switch')
      .getByRole('menuitem', { name: /^Changes/ })
      .click()
    const panel = page.locator('dialog.crombolo-changes-dialog')
    const filters = panel.getByRole('group', { name: 'Show' })
    await expect(filters.getByRole('button', { name: /^Rejected/ })).toContainText('1')
    await filters.getByRole('button', { name: /^Accepted/ }).click()
    await expect(panel.locator('nav')).toContainText('None.')
    await filters.getByRole('button', { name: /^Rejected/ }).click()
    const row = panel.locator('nav button', { hasText: NAME })
    await expect(row.getByRole('img', { name: 'Rejected' })).toBeVisible()
    await expect(row).toContainText('Editorial review')
    await row.click()
    const chosen = panel.locator('crombolo-workspace-changes main')
    await expect(chosen.getByRole('button', { name: '1 comment' })).toBeVisible()
    await expect(chosen.getByRole('button', { name: 'Back to the request' })).toBeVisible()
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
