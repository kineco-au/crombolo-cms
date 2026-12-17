/**
 * The Inbox (story 632): one list with filters and the chosen item beside it, where requests,
 * form entries and comments are read and decided. Workflows are set up in Structure
 * (story 234).
 */
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

const API = '/crombolo/crombolo/api/approvals'

/** Covers nothing, so the rest of the suite publishes as before. */
const WORKFLOW = {
  alias: 'browserCheck',
  name: 'Browser check',
  appliesTo: { branches: [], contentTypes: [] },
  publishersMaySkip: true,
  onEdit: 'withdraw',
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
      next: [],
      sendBack: 'editor',
      position: { x: 0, y: 0 },
    },
  ],
}

test('the Inbox says when no workflow is set up, and where to make one', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/inbox/view/items?kind=approval')
  const tabs = page.locator('umb-backoffice-header-sections uui-tab')
  const waiting = page.locator('crombolo-inbox')
  // With no workflow, it says there is none (and, to an administrator, where to make one).
  await expect(waiting).toContainText('You have no approval workflows', {
    timeout: 30_000,
  })
  // Said of approvals alone.
  await waiting.getByRole('button', { name: /^All/ }).click()
  await expect(waiting).toContainText('Nothing is waiting for you.')
  await expect(waiting).not.toContainText('You have no approval workflows')
  await page.goBack()
  await expect(tabs.filter({ hasText: 'Inbox' })).toHaveCount(1)
  const approvalsLink = page
    .locator('crombolo-content-strip')
    .getByRole('link', { name: 'Approvals' })
  await expect(approvalsLink).toHaveCount(0)

  const saved = await page.request.put(`${API}/workflows/${WORKFLOW.alias}`, {
    data: { workflow: WORKFLOW },
  })
  expect(saved.status(), await saved.text()).toBe(200)

  await page.reload()
  await expect(waiting.getByRole('link', { name: 'Edit workflows' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(waiting).not.toContainText('You have no approval workflows')
  await expect(page.locator('umb-section-sidebar')).toHaveCount(0)
  // A tab of its own (story 419), marked while it is open; never in the strip.
  await expect(tabs.filter({ hasText: 'Inbox' })).toHaveAttribute('active', '')
  await expect(approvalsLink).toHaveCount(0)
  await expect(page.locator('umb-section-main-views uui-tab')).toHaveCount(0)
  await expect(page.locator('crombolo-workflow-designer')).toHaveCount(0)

  // Deleted from the designer: Approvals says so again.
  await page.goto('/crombolo/section/content/structure/workflows')
  const designer = page.locator('crombolo-workflow-designer')
  await expect(designer.getByText('Browser check')).toBeVisible({ timeout: 30_000 })
  await designer.getByRole('button', { name: 'Delete' }).click()
  await page.locator('umb-confirm-modal').getByRole('button', { name: 'Delete' }).click()
  await expect(designer.getByText('Browser check')).toHaveCount(0)
  await page.goto('/crombolo/section/inbox/view/items?kind=approval')
  // With no workflow, it says there is none (and, to an administrator, where to make one).
  await expect(waiting).toContainText('You have no approval workflows', {
    timeout: 30_000,
  })
})

test('the addresses Workflows had open them in Structure', async ({ page }) => {
  await signIn(page)
  await page.goto('/crombolo/section/settings/dashboard/workflows')
  await expect(page).toHaveURL(/\/section\/content\/structure\/workflows$/, { timeout: 30_000 })
  await expect(page.locator('crombolo-workflow-designer')).toBeVisible()
})

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

/** An Inbox of one approval, thirty entries and a comment, without putting any on the site. */
async function madeUp(page: Page) {
  const entry = (n: number) => ({
    kind: 'entry',
    key: `e${n}`,
    form: { key: 'contact', name: 'Contact' },
    state: 'submitted',
    reviewed: true,
    spam: false,
    culture: null,
    says: `Visitor ${n}`,
    at: hoursAgo(n + 1),
  })
  const held = {
    items: [
      {
        kind: 'approval',
        key: 'a1',
        page: { key: 'p1', name: 'Opening hours', variant: 'invariant' },
        action: 'publish',
        schedule: null,
        workflow: { alias: 'review', name: 'Review' },
        stages: ['Legal'],
        state: 'waiting',
        sentBy: { key: 'alan', name: 'Alan Turing' },
        at: hoursAgo(1),
      },
      ...Array.from({ length: 30 }, (_, i) => entry(i + 1)),
      {
        kind: 'comment',
        key: 'c1',
        thread: 't1',
        reason: 'mention',
        page: { key: 'p2', name: 'Our story' },
        workspace: null,
        property: 'title',
        culture: null,
        by: { key: 'ada', name: 'Ada' },
        text: 'Is this right?',
        state: 'unread',
        at: hoursAgo(90),
      },
    ] as Array<{ kind: string; key: string }>,
    asked: [] as URLSearchParams[],
  }
  await page.route('**/crombolo/api/inbox?**', (route) => {
    const query = new URL(route.request().url()).searchParams
    const [skip, take] = [Number(query.get('skip')), Number(query.get('take'))]
    if (take === 0) return route.fulfill({ json: { total: held.items.length, items: [] } })
    held.asked.push(query)
    const kind = query.get('kind')
    const items = held.items.filter((item) => !kind || item.kind === kind)
    const counts = { approval: 0, entry: 0, comment: 0 } as Record<string, number>
    for (const item of held.items) counts[item.kind] = (counts[item.kind] ?? 0) + 1
    return route.fulfill({
      json: {
        total: items.length,
        counts,
        languages: [],
        items: items.slice(skip, skip + take),
      },
    })
  })
  await page.route('**/api/form-entries/entries/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1) as string
    return route.fulfill({
      json: {
        id,
        formKey: 'contact',
        formName: 'Contact',
        state: 'submitted',
        culture: null,
        spam: false,
        createDate: hoursAgo(2),
        libraryKey: null,
        values: [{ fieldAlias: 'name', values: [`Visitor ${id.slice(1)}`], redacted: false }],
      },
    })
  })
  await page.route('**/api/approvals/request/a1', (route) =>
    route.fulfill({
      json: {
        ok: true,
        request: {
          key: 'a1',
          nodeKey: 'p1',
          nodeName: 'Opening hours',
          variant: 'invariant',
          action: 'publish',
          state: 'waiting',
          schedule: null,
          requestedAt: hoursAgo(1),
          workflow: {
            alias: 'review',
            name: 'Review',
            stages: [{ alias: 'legal', name: 'Legal' }],
          },
          stages: [{ alias: 'legal', state: 'waiting' }],
          can: { approve: [], sendBack: [], withdraw: false },
        },
        sentBy: 'Alan Turing',
        note: null,
        seen: '1',
        mayOpen: true,
        fresh: false,
        languages: [],
        comparison: { rows: [] },
      },
    }),
  )
  return held
}

test('the pills narrow the list, the address holds what is chosen, and the tab counts it', async ({
  page,
}) => {
  const held = await madeUp(page)
  await signIn(page)
  await page.goto('/crombolo/section/inbox')
  const inbox = page.locator('crombolo-inbox')
  const pill = (name: string) =>
    inbox.getByRole('group', { name: 'Show' }).getByRole('button', { name })
  const rows = inbox.locator('.row')
  await expect(pill('All 32')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await expect(rows).toHaveCount(25)
  await expect(rows.first()).toContainText('Publish. Review, at Legal')
  await expect(rows.first()).toContainText('Alan Turing')

  const tab = page.locator('umb-backoffice-header-sections uui-tab').filter({ hasText: 'Inbox' })
  await expect(tab.getByLabel('32 waiting')).toBeVisible()

  await pill('Form entries 30').click()
  await expect(page).toHaveURL(/\/section\/inbox\/view\/items\?kind=entry$/)
  await expect(rows.first()).toContainText('Visitor 1')
  await inbox.locator('uui-pagination').getByRole('button', { name: '2' }).click()
  await expect(rows).toHaveCount(5)
  expect(held.asked.at(-1)?.get('skip')).toBe('25')

  // Chosen from the keyboard, opened beside the list, and the same on a reload.
  await rows.nth(2).focus()
  await page.keyboard.press('Enter')
  await expect(rows.nth(2)).toHaveAttribute('aria-current', 'true')
  const open = inbox.locator('crombolo-inbox-item')
  await expect(open).toContainText('Visitor 28')
  await page.reload()
  await expect(open).toContainText('Visitor 28', { timeout: 30_000 })
  // Back past the item, the second page and the pill.
  for (let step = 0; step < 3; step++) await page.goBack()
  await expect(pill('All 32')).toHaveAttribute('aria-pressed', 'true')

  await inbox.getByRole('button', { name: 'Done' }).click()
  await expect.poll(() => held.asked.at(-1)?.get('show')).toBe('done')

  held.items = []
  await page.evaluate(() => window.dispatchEvent(new Event('crombolo:inbox-changed')))
  await expect(tab.locator('uui-badge')).toHaveCount(0)
})

test('an entry approved beside the list opens the next, and says so', async ({ page }) => {
  const held = await madeUp(page)
  const sent: unknown[] = []
  await page.route('**/api/form-entries/entries/e1/state', (route) => {
    sent.push(route.request().postDataJSON())
    held.items = held.items.filter((item) => item.key !== 'e1')
    return route.fulfill({ json: { ok: true } })
  })
  await signIn(page)
  await page.goto('/crombolo/section/inbox/view/entries?review=1')
  const inbox = page.locator('crombolo-inbox')
  const open = inbox.locator('crombolo-inbox-item')
  await expect(open).toContainText('Visitor 1', { timeout: 30_000 })
  await open.getByRole('button', { name: 'Approve' }).click()
  await expect(inbox.getByRole('status')).toHaveText('Approved. Contact is open.')
  await expect(open).toContainText('Visitor 2')
  await expect(inbox.locator('.row').first()).toBeFocused()
  expect(sent).toEqual([{ state: 'approved' }])
})

test('the addresses the Inbox had open the same things', async ({ page }) => {
  await madeUp(page)
  await signIn(page)
  for (const [old, now] of [
    ['section/inbox/view/approvals', /\/section\/inbox\/view\/items$/],
    ['section/inbox/view/entries?review=1', /\/view\/items\?kind=entry$/],
    [
      'section/inbox/view/entries?form=contact',
      /\/view\/items\?kind=entry&show=everything&form=contact$/,
    ],
    ['section/approvals', /\/section\/inbox\/view\/items$/],
  ] as const) {
    await page.goto(`/crombolo/${old}`)
    await expect(page, old).toHaveURL(now, { timeout: 30_000 })
    await expect(page.locator('crombolo-inbox .row').first()).toBeVisible()
  }
})

test('a page sent for approval shows what it changes, and is approved and sent back there', async ({
  page,
}) => {
  const V1 = '/crombolo/management/api/v1'
  await signIn(page)
  const types = (await (
    await page.request.get(`${V1}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const home = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const detail = (await (await page.request.get(`${V1}/document-type/${home.id}`)).json()) as {
    defaultTemplate: { id: string } | null
  }
  const name = `Approved here ${Math.random().toString(36).slice(2, 7)}`
  const id = crypto.randomUUID()
  const body = (title: string) => ({
    template: detail.defaultTemplate,
    values: [{ alias: 'title', culture: null, segment: null, value: title }],
    variants: [{ culture: null, segment: null, name }],
  })
  const created = await page.request.post(`${V1}/document`, {
    data: { id, documentType: { id: home.id }, parent: null, ...body('First words') },
  })
  expect(created.status(), await created.text()).toBe(201)
  // Its own page alone, so nothing else in the suite is held for approval.
  const saved = await page.request.put(`${API}/workflows/inboxCheck`, {
    data: {
      workflow: {
        ...WORKFLOW,
        alias: 'inboxCheck',
        name: 'Inbox check',
        appliesTo: { branches: [id], contentTypes: [] },
        selfApproval: 'allowed',
      },
    },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  const send = async () => {
    const answer = await page.request.post(`${API}/page/${id}/send`, {
      data: { action: 'publish', comment: 'Please look' },
    })
    expect(answer.status(), await answer.text()).toBe(200)
  }
  try {
    await send()
    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    const inbox = page.locator('crombolo-inbox')
    const open = inbox.locator('crombolo-inbox-item')
    await inbox.locator('.row').filter({ hasText: name }).click({ timeout: 30_000 })
    await expect(open).toContainText('This page is new.')
    await expect(open).toContainText('Please look')
    await expect(open.locator('table')).toContainText('First words')
    await open.getByRole('button', { name: 'Approve' }).click()
    await expect(inbox.getByRole('status')).toContainText('Approved')
    await expect(inbox.locator('.row').filter({ hasText: name })).toHaveCount(0)

    const read = await page.request.get(`${V1}/document/${id}`)
    const edited = await page.request.put(`${V1}/document/${id}`, {
      headers: { 'if-match': read.headers().etag ?? '*' },
      data: body('Second words'),
    })
    expect(edited.status(), await edited.text()).toBe(200)
    await send()
    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    await inbox.locator('.row').filter({ hasText: name }).click({ timeout: 30_000 })
    const row = open.locator('tbody tr')
    await expect(row).toHaveCount(1)
    await expect(row).toContainText('First words')
    await expect(row).toContainText('Second words')
    await open.getByRole('textbox', { name: 'Note' }).fill('Not yet')
    await open.getByRole('button', { name: 'Send back' }).click()
    await expect(inbox.getByRole('status')).toContainText('Sent back')
    await inbox.getByRole('button', { name: 'Done' }).click()
    await expect(inbox.locator('.row').filter({ hasText: name })).toHaveCount(2)
  } finally {
    await page.request.delete(`${API}/workflows/inboxCheck`)
    await page.request.delete(`${V1}/document/${id}`)
  }
})
