/**
 * Story 675: an approver opens a page from the request's comment count, and answers in the
 * panel beside it while the workspace waits, read only. Once merged, the page's Info tab lists
 * the merge under Changes, its fields and the threads it kept.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'
const COMMENTS = '/crombolo/crombolo/api/comments'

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

/** A workflow over this page alone, decided by administrators. */
async function coverPage(page: Page, key: string): Promise<string> {
  const alias = `talk${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Editorial review',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: false,
        onEdit: 'withdraw',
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

test('an approver answers in the panel while it waits, and the merge is on the Info tab', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Opening hours ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Summer ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  const alias = await coverPage(page, key)
  try {
    const made = await page.request.post(WORKSPACES, { data: { name: WORKSPACE } })
    expect(made.status(), await made.text()).toBe(201)
    const workspace = ((await made.json()) as { key: string }).key
    await retitle(page, key, 'Every day, 9 to 7', workspace)
    const said = await page.request.post(COMMENTS, {
      headers: { 'crombolo-workspace': workspace },
      data: { page: key, text: 'Is 7 right for Sundays too?' },
    })
    expect(said.status(), await said.text()).toBe(200)
    const findings = (
      (await (await page.request.get(`${WORKSPACES}/${workspace}/merge`)).json()) as {
        findings?: Array<{ id: string }>
      }
    ).findings
    const sent = await page.request.post(`${WORKSPACES}/${workspace}/send`, {
      data: { accept: (findings ?? []).map((f) => f.id) },
    })
    expect(sent.status(), await sent.text()).toBe(201)

    // The request counts the page's comments, which open it with the panel beside it.
    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    await settle(page)
    await page.locator('crombolo-inbox .row').filter({ hasText: WORKSPACE }).click()
    const review = page.locator('crombolo-workspace-review')
    const group = review.getByRole('region', { name: 'Editorial review' })
    await group.getByRole('button', { name: '1 comment' }).click({ timeout: 30_000 })
    const panel = page.locator('crombolo-comments-panel')
    await expect(panel).toContainText('Is 7 right for Sundays too?', { timeout: 30_000 })

    // One thread, one reply field, answered while the workspace is read only.
    await panel.getByRole('button', { name: 'The page' }).click()
    const reply = panel.locator('li crombolo-comment-composer')
    await expect(reply).toHaveCount(1)
    // The panel may draw its threads again as it settles, taking the field with it: typed again.
    await expect(async () => {
      await reply.locator('textarea').fill('Yes, every day through August.')
      await expect(reply.getByRole('button', { name: 'Reply' })).toBeEnabled({ timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    await reply.getByRole('button', { name: 'Reply' }).click()
    await expect(panel.locator('li .comment')).toHaveCount(2, { timeout: 30_000 })

    // Approved: merged, and the page's Info tab lists it under Changes.
    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    await settle(page)
    await page.locator('crombolo-inbox .row').filter({ hasText: WORKSPACE }).click()
    await page
      .locator('crombolo-workspace-review')
      .getByRole('button', { name: 'Approve' })
      .click({ timeout: 30_000 })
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
      .toBe('merged')
    await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
    await settle(page)
    await page.getByRole('tab', { name: 'Info' }).click()
    const changes = page.locator('crombolo-page-changes')
    await expect(changes.getByRole('heading', { name: 'Changes' })).toBeVisible({ timeout: 30_000 })
    const merged = changes.getByRole('region', { name: WORKSPACE })
    await merged.getByRole('button', { expanded: false }).click()
    await expect(merged).toContainText('Every day, 9 to 7', { timeout: 30_000 })
    await merged.getByRole('tab', { name: 'Comments (1)' }).click()
    await expect(merged).toContainText('Yes, every day through August.', { timeout: 30_000 })
    await expect(merged).toContainText('Resolved')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
