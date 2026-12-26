/**
 * Story 842: a workspace that takes a field from a type is sent without its sender accepting
 * that. Its approver opens the pages the number counts, and accepts it before Approve is
 * offered, or rejects it, and the sender undoes it; with every approval skipped, its sender
 * ticks it.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'
const NOISE = ['Tree context is not set', 'repository is missing', 'provideAt is not a function']

/** A type of its own with one page, covered by a workflow, and a workspace that takes its subtitle away. */
async function withoutSubtitle(page: Page) {
  const suffix = Math.random().toString(36).slice(2, 7)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const from = types.items.find((t) => t.name === 'Home Page')?.id
  const body = await (await page.request.get(`${API}/document-type/${from}`)).json()
  const property = (alias: string, name: string) => ({
    ...body.properties[0],
    id: crypto.randomUUID(),
    container: null,
    alias,
    name,
  })
  const typeId = crypto.randomUUID()
  const type = {
    ...body,
    id: typeId,
    alias: `losing${suffix}`,
    name: `Losing ${suffix}`,
    compositions: [],
    allowedDocumentTypes: [],
    allowedTemplates: [],
    defaultTemplate: null,
    containers: [],
    properties: [property('words', 'Words'), property('subtitle', 'Subtitle')],
  }
  const made = await page.request.post(`${API}/document-type`, { data: type })
  expect(made.status(), await made.text()).toBe(201)
  const name = `Autumn menu ${suffix}`
  const values = (words: string) =>
    Object.entries({ words, subtitle: 'From October' }).map(([alias, value]) => ({
      alias,
      culture: null,
      segment: null,
      value,
    }))
  const variants = [{ culture: null, segment: null, name }]
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: typeId },
      template: null,
      parent: null,
      values: values('Soup'),
      variants,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string

  const alias = `losing${suffix}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Editorial review',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: true,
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

  const opened = await page.request.post(WORKSPACES, { data: { name: `Menus ${suffix}` } })
  expect(opened.status(), await opened.text()).toBe(201)
  const workspace = ((await opened.json()) as { key: string }).key
  const headers = { 'crombolo-workspace': workspace }
  const edited = await page.request.put(`${API}/document/${key}`, {
    headers: { ...headers, 'if-match': '*' },
    data: { template: null, values: values('Pumpkin soup'), variants },
  })
  expect(edited.status(), await edited.text()).toBe(200)
  const own = await (await page.request.get(`${API}/document-type/${typeId}`, { headers })).json()
  const taken = await page.request.put(`${API}/document-type/${typeId}`, {
    headers,
    data: {
      ...own,
      properties: own.properties.filter((p: { alias: string }) => p.alias !== 'subtitle'),
    },
  })
  expect(taken.status(), await taken.text()).toBe(200)
  return {
    alias,
    name,
    type: type.name,
    title: `Subtitle removed from ${type.name}`,
    workspace: { key: workspace, name: `Menus ${suffix}` },
  }
}

const removeWorkflow = (page: Page, alias: string) =>
  page.request.delete(`${APPROVALS}/workflows/${alias}`, {
    data: { accept: ['workflow-requests-withdrawn'] },
  })

const LOSES = '1 page loses its subtitle, 1 edited'

const stateOf = async (page: Page, workspace: string) =>
  (
    (await (await page.request.get(`${WORKSPACES}/${workspace}/request`)).json()) as {
      past: Array<{ state: string }>
    }
  ).past[0]?.state

async function openRequest(page: Page, name: string) {
  await page.goto('/crombolo/section/inbox/view/items?kind=approval')
  await settle(page)
  await page.locator('crombolo-inbox .row').filter({ hasText: name }).click()
  const review = page.locator('crombolo-workspace-review')
  await expect(review.getByRole('region', { name: 'To accept' })).toBeVisible({ timeout: 30_000 })
  return review
}

test('sent without being accepted, it is approved once its approver accepts what goes', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const { alias, name, title, workspace } = await withoutSubtitle(page)
  try {
    await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace.key}&view=send`)
    const view = page.locator('crombolo-workspace-request')
    const listed = view.getByRole('list', { name: 'For an approver to accept' })
    await expect(listed).toContainText(title, { timeout: 30_000 })
    await expect(view.getByRole('list', { name: 'Who is asked' })).toContainText('1 page, 1 edited')
    await listed.getByRole('button', { name: LOSES }).click()
    await expect(listed.getByRole('link', { name })).toHaveAttribute('href', /document\/edit\//)
    await expect(listed).toContainText('Never published')
    await view.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(view.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible({
      timeout: 30_000,
    })

    const review = await openRequest(page, workspace.name)
    const approve = review.getByRole('button', { name: 'Approve' })
    await expect(review.getByRole('status')).toHaveText('1 still to accept')
    await expect(approve).toBeDisabled()
    const card = review.getByRole('region', { name: 'To accept' })
    await card.getByRole('button', { name: LOSES }).click()
    await expect(card.getByRole('link', { name })).toBeVisible()
    await card.getByRole('group', { name: title }).getByRole('button', { name: 'Accept' }).click()
    await expect(approve).toBeEnabled({ timeout: 30_000 })
    await approve.click()
    await expect.poll(() => stateOf(page, workspace.key), { timeout: 30_000 }).toBe('published')
  } finally {
    await removeWorkflow(page, alias)
  }
})

test('rejected, it goes back, and the sender undoes every change to the type', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const { alias, title, type, workspace } = await withoutSubtitle(page)
  try {
    const sent = await page.request.post(`${WORKSPACES}/${workspace.key}/send`, { data: {} })
    expect(sent.status(), await sent.text()).toBe(201)
    const review = await openRequest(page, workspace.name)
    const card = review.getByRole('region', { name: 'To accept' })
    await card.getByRole('group', { name: title }).getByRole('button', { name: 'Reject' }).click()
    const panel = page.locator('crombolo-comments-panel')
    const why = panel.locator('crombolo-comment-composer.item')
    await why.locator('textarea').fill('The menus still show it.')
    await why.getByRole('button', { name: 'Comment' }).click()
    await expect(panel.locator('li')).toContainText('The menus still show it.', { timeout: 30_000 })
    await expect(review.getByRole('status')).toHaveText(
      '1 rejected: the whole workspace goes back',
      { timeout: 30_000 },
    )
    await expect(review.getByRole('button', { name: 'Approve' })).toBeDisabled()
    await review.getByRole('button', { name: 'Send back' }).click()
    await expect.poll(() => stateOf(page, workspace.key), { timeout: 30_000 }).toBe('sent-back')

    await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace.key}&view=request`)
    const back = page
      .locator('crombolo-workspace-request')
      .getByRole('region', { name: 'To accept' })
    await expect(back).toContainText('Rejected', { timeout: 30_000 })
    await back.getByRole('button', { name: `1 comment on ${title}` }).click()
    await expect(panel).toContainText('The menus still show it.')
    await back.getByRole('button', { name: 'Undo change' }).click()
    const asks = page.locator('umb-confirm-modal')
    await expect(asks).toContainText(`Undo every change to ${type}?`)
    await asks.getByRole('button', { name: 'Undo change' }).click()
    await expect(back).toHaveCount(0, { timeout: 30_000 })
  } finally {
    await removeWorkflow(page, alias)
  }
})

test('with every approval skipped, its sender accepts it', async ({ page, diagnostics }) => {
  // The check answers 409 while there is something to tick.
  diagnostics.allowed.push(...NOISE, `409 POST ${WORKSPACES}/`, 'status of 409 (Conflict)')
  await signIn(page)
  const { alias, title, workspace } = await withoutSubtitle(page)
  try {
    await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace.key}&view=send`)
    const view = page.locator('crombolo-workspace-request')
    await view.getByLabel('Skip this approval').check({ timeout: 30_000 })
    const listed = view.getByRole('list', { name: 'To accept', exact: true })
    const tick = listed.getByRole('checkbox', { name: title })
    await expect(tick).not.toBeChecked({ timeout: 30_000 })
    const publish = view.getByRole('button', { name: 'Publish', exact: true })
    await expect(publish).toBeDisabled()
    await tick.check()
    await expect(publish).toBeEnabled()
    await publish.click()
    await expect.poll(() => stateOf(page, workspace.key), { timeout: 30_000 }).toBe('published')
  } finally {
    await removeWorkflow(page, alias)
  }
})
