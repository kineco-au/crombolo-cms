/**
 * The Inbox (story 632): one list with filters and the chosen item beside it, where requests,
 * form entries and comments are read and decided. Workflows are set up on their Settings
 * card (story 674).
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
  await expect(waiting).toContainText('No items to review')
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
  await page.goto('/crombolo/section/settings/dashboard/workflows')
  const designer = page.locator('crombolo-workflow-designer')
  await expect(designer.getByRole('cell', { name: 'Browser check', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  await designer.getByRole('button', { name: 'Delete' }).click()
  await page.locator('umb-confirm-modal').getByRole('button', { name: 'Delete' }).click()
  await expect(designer.getByRole('cell', { name: 'Browser check', exact: true })).toHaveCount(0)
  await page.goto('/crombolo/section/inbox/view/items?kind=approval')
  // With no workflow, it says there is none (and, to an administrator, where to make one).
  await expect(waiting).toContainText('You have no approval workflows', {
    timeout: 30_000,
  })
})

test('the Workflows card is in Settings; Components has no Workflows, and its addresses lead to the card (story 674)', async ({
  page,
}) => {
  await signIn(page)
  const saved = await page.request.put(`${API}/workflows/${WORKFLOW.alias}`, {
    data: { workflow: WORKFLOW },
  })
  expect(saved.status(), await saved.text()).toBe(200)

  await page.goto('/crombolo/section/settings')
  const card = page.locator('crombolo-settings-landing').getByText('Workflows', { exact: true })
  await expect(card).toBeVisible({ timeout: 30_000 })
  await card.click()
  await expect(page).toHaveURL(/\/section\/settings\/dashboard\/workflows$/, { timeout: 30_000 })
  const designer = page.locator('crombolo-workflow-designer')
  await expect(designer.getByRole('cell', { name: 'Browser check', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  await expect(designer.getByRole('button', { name: 'Create workflow' })).toBeVisible()

  for (const old of [
    '/crombolo/section/content/structure/workflows',
    '/crombolo/section/settings/workflows',
  ]) {
    await page.goto(old)
    await expect(page).toHaveURL(/\/section\/settings\/dashboard\/workflows$/, {
      timeout: 30_000,
    })
    await expect(page.locator('crombolo-workflow-designer')).toBeVisible()
  }

  await page.goto('/crombolo/section/content/structure')
  await expect(page.locator('crombolo-type-tree').first()).toBeVisible({ timeout: 30_000 })
  await expect(
    page.locator('umb-section-sidebar').getByText('Workflows', { exact: true }),
  ).toHaveCount(0)

  const deleted = await page.request.delete(`${API}/workflows/${WORKFLOW.alias}`, {
    data: { accept: ['workflow-requests-withdrawn'] },
  })
  expect(deleted.status(), await deleted.text()).toBe(200)
})

test('without Code the Workflows card is read only, saying so (story 674)', async ({
  page,
  browser,
}) => {
  await signIn(page)
  const saved = await page.request.put(`${API}/workflows/${WORKFLOW.alias}`, {
    data: { workflow: WORKFLOW },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  const login = `${Math.random().toString(36).slice(2, 9)}@example.com`
  const alias = `settingsOnly${Math.random().toString(36).slice(2, 7)}`
  const group = await page.request.post('/crombolo/management/api/v1/user-group', {
    data: {
      name: alias,
      alias,
      sections: ['Umb.Section.Settings'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    },
  })
  expect(group.status(), await group.text()).toBe(201)
  const groupKey = group.headers()['umb-generated-resource'] as string
  const user = await page.request.post('/crombolo/management/api/v1/user', {
    data: {
      kind: 'Default',
      email: login,
      userName: login,
      name: 'Sam',
      userGroupIds: [{ id: groupKey }],
    },
  })
  expect(user.status(), await user.text()).toBe(201)
  const userKey = user.headers()['umb-generated-resource'] as string
  const { resetPassword: password } = (await (
    await page.request.post(`/crombolo/management/api/v1/user/${userKey}/reset-password`)
  ).json()) as { resetPassword: string }

  const context = await browser.newContext()
  const other = await context.newPage()
  await signIn(other, { login, password })
  await other.goto('/crombolo/section/settings/dashboard/workflows')
  const designer = other.locator('crombolo-workflow-designer')
  await expect(designer.getByText("You don't have permissions to edit this page")).toBeVisible({
    timeout: 30_000,
  })
  await expect(designer.getByRole('cell', { name: 'Browser check', exact: true })).toBeVisible()
  await expect(designer.getByRole('button', { name: 'Create workflow' })).toHaveCount(0)
  await expect(designer.getByRole('button', { name: 'Delete' })).toHaveCount(0)
  await context.close()

  const deleted = await page.request.delete(`${API}/workflows/${WORKFLOW.alias}`, {
    data: { accept: ['workflow-requests-withdrawn'] },
  })
  expect(deleted.status(), await deleted.text()).toBe(200)
})

test('workflows are turned off and on from the card, and a workflow opens as its own page (story 687)', async ({
  page,
}) => {
  await signIn(page)
  const saved = await page.request.put(`${API}/workflows/${WORKFLOW.alias}`, {
    data: { workflow: WORKFLOW },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  try {
    await page.goto('/crombolo/section/settings/dashboard/workflows')
    const designer = page.locator('crombolo-workflow-designer')
    await expect(designer.getByRole('cell', { name: 'Browser check', exact: true })).toBeVisible({
      timeout: 30_000,
    })
    await expect(designer.getByRole('switch', { name: 'Browser check' })).toBeChecked()
    // The switch's own input is hidden under the drawn toggle, which is what a person presses.
    const press = (name: string) =>
      designer
        .locator('uui-toggle')
        .filter({ has: page.getByRole('switch', { name, exact: true }) })
        .click()

    // All of them: nothing waits, so the view asks only what becomes of the configuration.
    await press('On')
    await expect(designer.getByRole('heading', { name: 'Turn off workflows' })).toBeVisible()
    const turnOff = designer.getByRole('button', { name: 'Turn off workflows' })
    await expect(turnOff).toBeDisabled()
    await designer.locator('uui-radio[label="Keep it"]').getByText('Keep it').click()
    await turnOff.click()
    await expect(
      designer.getByRole('status').filter({ hasText: 'Workflows are off.' }),
    ).toBeVisible()
    await expect(designer.getByRole('cell', { name: 'Browser check', exact: true })).toBeVisible()
    await expect(designer.getByRole('button', { name: 'Create workflow' })).toBeVisible()
    await press('Off')
    await expect(designer.getByText('Workflows are off.')).toHaveCount(0)

    // One of them, nothing waiting on it: off at once, and on again.
    await press('Browser check')
    await expect(designer.getByRole('switch', { name: 'Browser check' })).not.toBeChecked()
    await press('Browser check')
    await expect(designer.getByRole('switch', { name: 'Browser check' })).toBeChecked()

    // Its own page: name and alias in the header, three tabs, Delete and Save in the footer.
    await designer.getByRole('button', { name: 'Edit' }).click()
    await expect(page).toHaveURL(/workflows\?workflow=browserCheck$/)
    await expect(designer.locator('umb-input-with-alias')).toHaveJSProperty('alias', 'browserCheck')
    for (const tab of ['Details', 'Stages', 'Settings'])
      await expect(designer.getByRole('tab', { name: tab })).toBeVisible()
    await expect(designer.getByText('Also include')).toBeVisible()
    await designer.getByRole('tab', { name: 'Stages' }).click()
    await expect(designer.getByRole('button', { name: 'Add a stage' })).toBeVisible()
    await expect(designer.getByText('Published', { exact: true })).toBeVisible()
    await designer.getByRole('tab', { name: 'Settings' }).click()
    await expect(designer.getByText('Publishing', { exact: true })).toBeVisible()
    await expect(designer.getByText('Decisions', { exact: true })).toBeVisible()
    await expect(designer.getByRole('button', { name: 'Save' })).toBeVisible()
    await expect(designer.getByRole('button', { name: 'Delete' })).toBeVisible()
    await designer.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(/dashboard\/workflows$/)
  } finally {
    await page.request.post(`${API}/switch`, { data: { on: true } })
    await page.request.delete(`${API}/workflows/${WORKFLOW.alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

const COLUMNS = [
  { field: 'name', label: 'Your name', shows: 'text' },
  { field: 'when', label: 'Day and time', shows: 'time' },
]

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
        kind: 'workspace',
        key: 'a1',
        workspace: { key: 'w1', name: 'Opening hours' },
        workflows: [{ alias: 'review', name: 'Review', state: 'waiting', stages: ['Legal'] }],
        state: 'waiting',
        sentBy: { key: '3f0c1b52-6d0e-4a57-9c1e-5b7a2f4d8e10', name: 'Alan Turing' },
        note: null,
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
    // A workspace's request is listed and counted among the approvals.
    const pill = (item: { kind: string }) => (item.kind === 'workspace' ? 'approval' : item.kind)
    const items = held.items.filter((item) => !kind || pill(item) === kind)
    const counts = { approval: 0, entry: 0, comment: 0 } as Record<string, number>
    for (const item of held.items) counts[pill(item)] = (counts[pill(item)] ?? 0) + 1
    return route.fulfill({
      json: {
        total: items.length,
        counts,
        languages: [],
        // Story 744: one form's entries come with what its table shows of them.
        ...(query.get('form') ? { columns: COLUMNS } : {}),
        items: items.slice(skip, skip + take).map((item) => ({
          ...item,
          ...(query.get('form')
            ? {
                values: [
                  { fieldAlias: 'name', values: [`Visitor ${item.key.slice(1)}`], redacted: false },
                  { fieldAlias: 'when', values: ['2026-12-24T19:00'], redacted: false },
                ],
              }
            : {}),
        })),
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
        reviewed: true,
        values: [
          {
            fieldAlias: 'name',
            label: 'Your name',
            values: [`Visitor ${id.slice(1)}`],
            redacted: false,
          },
          { fieldAlias: 'phone', label: 'Phone', values: [], redacted: true },
          { fieldAlias: 'more', label: 'Anything else?', values: [], redacted: false },
        ],
      },
    })
  })
  await page.route('**/api/comments/workspace', (route) =>
    route.request().headers()['crombolo-workspace'] === 'w1'
      ? route.fulfill({ json: { mayReply: true, open: 0, threads: [], rejected: [] } })
      : route.fallback(),
  )
  await page.route('**/api/approvals/workspace/a1', (route) =>
    route.fulfill({
      json: {
        key: 'a1',
        workspace: { key: 'w1', name: 'Opening hours' },
        state: 'waiting',
        sentBy: { key: '3f0c1b52-6d0e-4a57-9c1e-5b7a2f4d8e10', name: 'Alan Turing' },
        sentAt: hoursAgo(1),
        note: null,
        workflows: [],
        groups: [],
        uncovered: [],
        rejected: 0,
        can: {},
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
  await expect(rows.first()).toContainText('Workspace for approval')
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

test('one form’s entries are a table, and one opened from it is approved and left for the list', async ({
  page,
}) => {
  await madeUp(page)
  const sent: unknown[] = []
  let state = 'submitted'
  await page.route('**/api/form-entries/entries/e28', async (route) => {
    const response = {
      id: 'e28',
      formKey: 'contact',
      formName: 'Contact',
      reviewed: true,
      state,
      culture: null,
      spam: false,
      createDate: new Date().toISOString(),
      libraryKey: null,
      values: [
        { fieldAlias: 'name', label: 'Your name', values: ['Visitor 28'], redacted: false },
        { fieldAlias: 'phone', label: 'Phone', values: [], redacted: true },
        { fieldAlias: 'more', label: 'Anything else?', values: [], redacted: false },
      ],
    }
    return route.fulfill({ json: response })
  })
  await page.route('**/api/form-entries/entries/e28/state', (route) => {
    sent.push(route.request().postDataJSON())
    state = 'approved'
    return route.fulfill({ json: { ok: true } })
  })
  await signIn(page)
  await page.goto('/crombolo/section/inbox/view/items?kind=entry&show=everything&form=contact')
  const inbox = page.locator('crombolo-inbox')
  const table = inbox.getByRole('table', { name: 'Contact' })
  await expect(table.getByRole('columnheader')).toHaveText(
    ['Your name', 'Day and time', 'State', 'Received'],
    { timeout: 30_000 },
  )
  await expect(table.getByRole('row')).toHaveCount(26)
  await inbox.locator('uui-pagination').getByRole('button', { name: '2' }).click()
  await expect(table.getByRole('row')).toHaveCount(6)

  const link = table.getByRole('link', { name: 'Visitor 28' })
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(inbox.getByRole('heading', { name: 'Contact' })).toBeVisible()
  await expect(table).toHaveCount(0)
  await expect(inbox.getByRole('button', { name: 'Back to the list' })).toBeFocused()
  await expect(inbox.locator('dl')).toContainText('Phone')
  await expect(inbox.locator('dd')).toHaveText(['Visitor 28', 'Withheld', 'Not answered'])

  await inbox.getByRole('button', { name: 'Approve' }).click()
  await expect(inbox.getByRole('status')).toHaveText('Approved.')
  await expect(inbox.locator('uui-tag')).toHaveText('Approved')
  await expect(inbox.getByRole('button', { name: 'Approve' })).toHaveCount(0)
  expect(sent).toEqual([{ state: 'approved' }])

  // Back to the page it was on, at its row.
  await inbox.getByRole('button', { name: 'Back to the list' }).click()
  await expect(page).toHaveURL(/form=contact&page=2$/)
  await expect(link).toBeFocused()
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
    const row = old.includes('form=') ? 'crombolo-inbox-entries-table tbody tr' : '.row'
    await expect(page.locator(`crombolo-inbox ${row}`).first()).toBeVisible()
  }
})
