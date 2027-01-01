/**
 * Story 666: a workspace's request in the Inbox. Its approver opens it, marks an item
 * rejected with a note, which holds Approve back and makes Send back the way, and sends it
 * back: the workspace's Sent back view lists the item, rejected, with its note. Story 925: what goes
 * with a deletion is said, and an approval of fewer is asked again.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'

async function homePage(page: Page, name: string, parent: string | null = null): Promise<string> {
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const made = await page.request.post(`${API}/document`, {
    // One below a page a workflow covers takes an administrator's reason.
    ...(parent
      ? {
          headers: {
            'crombolo-without-approval': 'true',
            'crombolo-without-approval-reason': 'setup',
          },
        }
      : {}),
    data: {
      documentType: { id: type.id },
      template: null,
      parent: parent ? { id: parent } : null,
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
  const alias = `review${key.slice(0, 8)}`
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

test('an item marked rejected holds Approve back, and sending back carries the mark', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Opening hours ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Spring ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  const alias = await coverPage(page, key)
  try {
    const made = await page.request.post(WORKSPACES, { data: { name: WORKSPACE } })
    expect(made.status(), await made.text()).toBe(201)
    const workspace = ((await made.json()) as { key: string }).key
    await retitle(page, key, 'Every day, 9 to 7', workspace)
    const findings = (
      (await (await page.request.get(`${WORKSPACES}/${workspace}/publish`)).json()) as {
        findings?: Array<{ id: string }>
      }
    ).findings
    const sent = await page.request.post(`${WORKSPACES}/${workspace}/send`, {
      data: { accept: (findings ?? []).map((f) => f.id), note: 'Ready for Monday.' },
    })
    expect(sent.status(), await sent.text()).toBe(201)

    // One item in the Inbox; open, it shows the request with the workflow's items.
    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    await settle(page)
    await page.locator('crombolo-inbox .row').filter({ hasText: WORKSPACE }).click()
    const review = page.locator('crombolo-workspace-review')
    await expect(review.getByRole('heading', { name: WORKSPACE })).toBeVisible({ timeout: 30_000 })
    await expect(review).toContainText('Workspace for approval')
    await expect(review).toContainText('Ready for Monday.')
    await expect(review.getByRole('button', { name: 'Look round its site' })).toBeVisible()
    const group = review.getByRole('region', { name: 'Editorial review' })
    await expect(group).toContainText(NAME)
    await expect(review).toContainText('Yours to decide')

    // Compare shows its fields beside Main's.
    await group.getByRole('button', { name: 'Compare' }).click()
    await expect(group.locator('crombolo-change-cards')).toBeVisible({ timeout: 30_000 })

    // Rejected, why is said in the Comments panel, and Approve is held back.
    const marks = group.getByRole('group', { name: NAME })
    await marks.getByRole('button', { name: 'Reject' }).click()
    await expect(marks.getByRole('button', { name: 'Reject' })).toHaveAttribute(
      'aria-pressed',
      'true',
      { timeout: 30_000 },
    )
    const panel = page.locator('crombolo-comments-panel')
    const why = panel.locator('crombolo-comment-composer.item')
    await why.locator('textarea').fill('Open until 8 on Fridays.')
    await why.getByRole('button', { name: 'Comment' }).click()
    await expect(panel.locator('li')).toContainText('Open until 8 on Fridays.', { timeout: 30_000 })
    await expect(panel.getByRole('button', { name: 'Resolve', exact: true })).toHaveCount(0)
    await expect(group.getByRole('button', { name: `1 comment on ${NAME}` })).toBeVisible()
    await expect(review.getByRole('status')).toContainText(
      '1 rejected: the whole workspace goes back',
    )
    await expect(review.getByRole('button', { name: 'Approve' })).toBeDisabled()

    // The mark survives leaving the page.
    await page.reload()
    await settle(page)
    await expect(
      page
        .locator('crombolo-workspace-review')
        .getByRole('group', { name: NAME })
        .getByRole('button', { name: 'Reject' }),
    ).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })

    // Sent back: the owner's Sent back view lists the item, rejected, with its count of comments.
    await page
      .locator('crombolo-workspace-review')
      .getByRole('button', { name: 'Send back' })
      .click()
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
    await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}&view=request`)
    const view = page.locator('crombolo-workspace-request')
    await expect(view.getByRole('heading', { name: 'Sent back' })).toBeVisible({ timeout: 30_000 })
    // Story 697: the item's row says it was rejected, and the next its comments and Undo change.
    const row = view.getByRole('row').filter({ hasText: NAME })
    await expect(row).toContainText('✕ Rejected')
    const under = view.locator('tr.rejection').filter({ hasText: /\d comments?/ })
    await expect(under.getByRole('button', { name: 'Undo change' })).toBeVisible()
    await under.getByRole('button', { name: `1 comment on ${NAME}` }).click()
    await expect(panel).toContainText('Open until 8 on Fridays.')
    const reply = panel.locator('li crombolo-comment-composer')
    await reply.locator('textarea').fill('Until 8 it is.')
    await reply.getByRole('button', { name: 'Reply' }).click()
    await expect(under).toContainText('2 comments', { timeout: 30_000 })
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})

test('a deletion is approved with what goes with it, and asked again where more does', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
    '409 POST /crombolo/crombolo/api/approvals/workspace/',
    'status of 409 (Conflict)',
  )
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const top = await homePage(page, `Old ${word}`)
  await homePage(page, `First ${word}`, top)
  const alias = await coverPage(page, top)
  try {
    const made = await page.request.post(WORKSPACES, { data: { name: `Clear ${word}` } })
    const workspace = ((await made.json()) as { key: string }).key
    const gone = await page.request.put(`${API}/document/${top}/move-to-recycle-bin`, {
      headers: { 'crombolo-workspace': workspace },
      data: {},
    })
    expect(gone.ok(), await gone.text()).toBe(true)
    const sent = await page.request.post(`${WORKSPACES}/${workspace}/send`, { data: {} })
    expect(sent.status(), await sent.text()).toBe(201)

    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    await settle(page)
    await page
      .locator('crombolo-inbox .row')
      .filter({ hasText: `Clear ${word}` })
      .click()
    const review = page.locator('crombolo-workspace-review')
    const group = review.getByRole('region', { name: 'Editorial review' })
    await expect(group.getByRole('button', { name: '1 page goes with it' })).toBeVisible({
      timeout: 30_000,
    })
    await homePage(page, `Second ${word}`, top)
    await review.getByRole('button', { name: 'Approve' }).click()
    await expect(review.getByRole('alert')).toContainText('Now 2 pages go with it.')
    await group.getByRole('button', { name: '2 pages go with it' }).click()
    await expect(group.getByRole('link', { name: `Second ${word}` })).toBeVisible()
    await review.getByRole('button', { name: 'Approve' }).click()
    await expect
      .poll(async () => (await page.request.get(`${WORKSPACES}/${workspace}/request`)).text(), {
        timeout: 30_000,
      })
      .toContain('"published"')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
