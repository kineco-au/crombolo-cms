/**
 * Story 668: a workspace a workflow covers is sent for approval from its bar: *Scheduling*
 * lists who is asked, and once sent the bar says it waits, each item's screen is read only
 * under its banner, *View request* shows where it stands, Withdraw reopens it, and a request
 * sent back says who sent it back and why; story 697, each workflow as its stages, with its
 * items by stage. Story 671: *Skip this approval*, ticked for every
 * workflow, makes Send a Merge. Story 787: held once approved, it is published or opened to
 * change from its bar.
 */
import type { Page } from '@playwright/test'
import {
  workspaceControl as controlButton,
  expect,
  goToSection,
  scheduling,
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
const REMOTE = '/crombolo/remote/v1/environments/production'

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

/** A workflow over this page alone, so the rest of the suite merges as before. */
async function coverPage(page: Page, key: string, maySkip = false): Promise<string> {
  const alias = `bar${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Editorial review',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: maySkip,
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
  expect(saved.status(), await saved.text()).toBe(200)
  return alias
}

test('sent from the bar, it waits read only under its banner, is withdrawn, and comes back', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Hours ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Spring ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  const alias = await coverPage(page, key)
  try {
    await goToSection(page, 'Content')
    await settle(page)
    await controlButton(page, 'New workspace').click()
    const made = page.locator('dialog.crombolo-workspace-dialog')
    await made.locator('input[name="name"]').fill(WORKSPACE)
    await made.getByRole('button', { name: 'Create' }).click()
    await expect(switchButton(page)).toContainText(WORKSPACE, { timeout: 30_000 })
    const workspace = (
      (await (await page.request.get(WORKSPACES)).json()) as {
        items: Array<{ key: string; name: string }>
      }
    ).items.find((w) => w.name === WORKSPACE)?.key as string
    await retitle(page, key, 'Every day, 9 to 7', workspace)

    // The bar's main button is Send for approval, where Merge would be.
    await page.reload()
    await settle(page)
    const send = controlButton(page, 'Send for approval')
    await expect(send).toBeEnabled({ timeout: 30_000 })
    await expect(controlButton(page, 'Publish')).toHaveCount(0)
    await send.click()

    const view = page.locator('crombolo-workspace-request')
    const section = scheduling(page)
    const asked = section.getByRole('list', { name: 'Approval' })
    await expect(asked).toContainText('Editorial review')
    await expect(asked).toContainText('1 page')
    await section.getByLabel('Note').fill('Ready for Monday.')
    await expect(section.getByLabel('Now')).toBeChecked()
    await section
      .getByRole('group', { name: 'Publish', exact: true })
      .getByLabel('At a time')
      .check()
    await expect(section.getByLabel('Publish, time')).toBeVisible()
    await section.getByLabel('Now').check()
    await section.getByRole('button', { name: 'Send for approval', exact: true }).click()

    // Waiting: the section, the view and the bar say so.
    await expect(section).toContainText('Now, once approved', { timeout: 30_000 })
    await page
      .locator('crombolo-workspaces-page')
      .getByRole('button', { name: 'View request' })
      .click()
    await expect(view.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible({
      timeout: 30_000,
    })
    await expect(view).toContainText('Sent by')
    // Story 697: each workflow drawn as its stages, and its items by stage.
    const flow = view.getByRole('region', { name: 'Editorial review' })
    await expect(flow).toContainText('Waiting at Review')
    await expect(flow).toContainText('Now · 0 of 1 approved')
    await expect(flow.getByRole('row').filter({ hasText: NAME })).toContainText('Not yet')
    await expect(switchButton(page)).toContainText(`${WORKSPACE} · Waiting for approval`)

    // The item's screen is read only. Its sender decides it too, so the review bar stands in
    // for the waiting banner (story 667).
    await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
    await expect(page.locator('crombolo-review-bar')).toContainText('Editorial review', {
      timeout: 30_000,
    })
    await expect(page.locator('crombolo-sent-banner [role="status"]')).toHaveCount(0)
    await expect(
      page.locator('umb-workspace-footer').getByRole('button', { name: 'Save', exact: true }),
    ).toBeDisabled()
    // Its Actions and its menu in the tree copy the change, and undo nothing while it waits (1218).
    const offered = (action: string) =>
      page.getByTestId(`entity-action:Crombolo.EntityAction.${action}`).filter({ visible: true })
    const inTree = page.locator('umb-section-sidebar').getByRole('link', { name: NAME })
    await showInTree(page, NAME)
    for (const openMenu of [
      () => page.getByRole('button', { name: 'Actions', exact: true }).click({ timeout: 2_000 }),
      async () => {
        await inTree.evaluate((row) => row.scrollIntoView({ block: 'center' }))
        await inTree.hover()
        await page
          .getByRole('button', { name: `View actions for '${NAME}'` })
          .first()
          .click({ force: true, timeout: 2_000 })
      },
    ]) {
      await expect(async () => {
        await page.keyboard.press('Escape')
        await openMenu()
        await expect(offered('CopyChange').first()).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 20_000 })
      await expect.soft(offered('UndoChange')).toHaveCount(0)
      await page.keyboard.press('Escape')
    }
    await switchButton(page).click()
    await page
      .locator('crombolo-workspace-switch')
      .getByRole('menuitem', { name: 'View request' })
      .click()
    await expect(view.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible({
      timeout: 30_000,
    })

    // Withdraw asks first, then opens it again.
    await controlButton(page, 'Withdraw').click()
    await page.locator('umb-confirm-modal').getByRole('button', { name: 'Withdraw' }).click()
    await expect(switchButton(page)).not.toContainText('Waiting for approval', { timeout: 30_000 })
    await expect(controlButton(page, 'Send for approval')).toBeVisible()

    // Sent again and sent back: who did, why, and each workflow's state.
    const findings = (
      (await (await page.request.get(`${WORKSPACES}/${workspace}/publish`)).json()) as {
        findings?: Array<{ id: string }>
      }
    ).findings
    const sent = await page.request.post(`${WORKSPACES}/${workspace}/send`, {
      data: { accept: (findings ?? []).map((f) => f.id) },
    })
    expect(sent.status(), await sent.text()).toBe(201)
    const back = await page.request.post(`${REMOTE}/approvals/workspaces/${workspace}/send-back`, {
      data: { note: 'Two things before Monday.' },
    })
    expect(back.status(), await back.text()).toBe(200)
    await page.reload()
    await settle(page)
    await expect(switchButton(page)).toContainText(`${WORKSPACE} · Sent back`, { timeout: 30_000 })
    await switchButton(page).click()
    await page
      .locator('crombolo-workspace-switch')
      .getByRole('menuitem', { name: 'View request' })
      .click()
    await expect(view.getByRole('heading', { name: 'Sent back' })).toBeVisible({ timeout: 30_000 })
    await expect(view).toContainText('Two things before Monday.')
    await expect(view.getByRole('region', { name: 'Editorial review' })).toContainText('Sent back')
    await expect(view.getByRole('button', { name: 'Send for approval' })).toBeVisible()
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})

test('while it waits its page has no Undo change, and has it again once withdrawn (story 1218)', async ({
  page,
}) => {
  const word = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const key = await homePage(page, `Opening ${word}`)
  const alias = await coverPage(page, key)
  try {
    const opened = await page.request.post(WORKSPACES, { data: { name: `Autumn ${word}` } })
    const workspace = ((await opened.json()) as { key: string }).key
    await retitle(page, key, 'Every day, 9 to 7', workspace)
    const at = `${WORKSPACES}/${workspace}`
    const place = page.locator('crombolo-workspaces-page')
    const undo = place.getByRole('button', { name: 'Undo change' })
    const open = async () => {
      await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}`)
      await settle(page)
      await expect(place.locator('ul.changes')).toContainText(`Opening ${word}`, {
        timeout: 30_000,
      })
    }
    await open()
    await expect(undo).toBeVisible()
    const { findings = [] } = (await (await page.request.get(`${at}/publish`)).json()) as {
      findings?: Array<{ id: string }>
    }
    const sent = await page.request.post(`${at}/send`, {
      data: { accept: findings.map(({ id }) => id) },
    })
    expect(sent.status(), await sent.text()).toBe(201)
    await open()
    await expect(undo).toHaveCount(0)
    const withdrawn = await page.request.post(`${at}/withdraw`)
    expect(withdrawn.ok(), await withdrawn.text()).toBe(true)
    await open()
    await expect(undo).toBeVisible()
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})

test('every workflow skipped, Send for approval is Publish and it publishes at once (story 671)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Notice ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Quick ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  const alias = await coverPage(page, key, true)
  try {
    await goToSection(page, 'Content')
    await settle(page)
    await controlButton(page, 'New workspace').click()
    const made = page.locator('dialog.crombolo-workspace-dialog')
    await made.locator('input[name="name"]').fill(WORKSPACE)
    await made.getByRole('button', { name: 'Create' }).click()
    await expect(switchButton(page)).toContainText(WORKSPACE, { timeout: 30_000 })
    const workspace = (
      (await (await page.request.get(WORKSPACES)).json()) as {
        items: Array<{ key: string; name: string }>
      }
    ).items.find((w) => w.name === WORKSPACE)?.key as string
    await retitle(page, key, 'Closed on Monday', workspace)
    await page.reload()
    await settle(page)
    await controlButton(page, 'Send for approval').click()

    const view = scheduling(page)
    const asked = view.getByRole('list', { name: 'Approval' })
    const skip = asked.getByLabel('Skip this approval')
    await expect(skip).not.toBeChecked({ timeout: 30_000 })
    await expect(view.getByRole('button', { name: 'Send for approval', exact: true })).toBeVisible()
    await skip.check()
    await expect(asked).toContainText('Skipped')
    const merge = view.getByRole('button', { name: 'Publish', exact: true })
    await expect(merge).toBeEnabled({ timeout: 30_000 })
    await merge.click()
    await expect(switchButton(page)).not.toContainText('Waiting for approval', { timeout: 30_000 })
    await expect
      .poll(
        async () =>
          (
            (await (await page.request.get(`${API}/document/${key}`)).json()) as {
              values: Array<{ alias: string; value: unknown }>
            }
          ).values.find((v) => v.alias === 'title')?.value,
        { timeout: 30_000 },
      )
      .toBe('Closed on Monday')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})

test('held once approved, it waits with Publish and Change it (story 787)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Prices ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Held ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  const alias = await coverPage(page, key)
  try {
    const opened = await page.request.post(WORKSPACES, { data: { name: WORKSPACE } })
    const workspace = ((await opened.json()) as { key: string }).key
    await retitle(page, key, 'New prices', workspace)
    await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}&view=send`)
    const view = page.locator('crombolo-workspace-request')
    const section = scheduling(page)
    await section.getByLabel('Hold once approved').check({ timeout: 30_000 })
    const send = section.getByRole('button', { name: 'Send for approval', exact: true })
    await expect(send).toBeEnabled({ timeout: 30_000 })
    await send.click()
    await expect(section).toContainText('Hold once approved', { timeout: 30_000 })
    await expect(section.getByRole('button', { name: 'Withdraw' })).toBeVisible()
    await page.goto(`/crombolo/section/content/workspaces?workspace=${workspace}&view=request`)
    await expect(view.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible({
      timeout: 30_000,
    })
    const approve = async () => {
      const answer = await page.request.post(
        `${REMOTE}/approvals/workspaces/${workspace}/approve`,
        { data: {} },
      )
      expect(answer.status(), await answer.text()).toBe(200)
      expect(((await answer.json()) as { state: string }).state).toBe('approved')
    }
    await approve()

    await page.reload()
    await settle(page)
    await expect(view.getByRole('heading', { name: 'Approved' })).toBeVisible({ timeout: 30_000 })
    await expect(view).toContainText('Approved by Editorial review, today')
    await expect(view).toContainText('Held by')
    await expect(page.locator('crombolo-workspaces-list')).toContainText('1 change')

    // Change it asks, then opens it again, to be sent from the start.
    await view.getByRole('button', { name: 'Change it' }).click()
    const asks = page.locator('umb-confirm-modal')
    await expect(asks).toContainText(`Change ${WORKSPACE}?`)
    await expect(asks).toContainText('It will need approval again.')
    await asks.getByRole('button', { name: 'Change it' }).click()
    const footer = page.locator('crombolo-workspaces-page')
    await expect(footer.getByRole('button', { name: 'Send for approval' })).toBeVisible({
      timeout: 30_000,
    })

    const findings = (
      (await (await page.request.get(`${WORKSPACES}/${workspace}/publish`)).json()) as {
        findings?: Array<{ id: string }>
      }
    ).findings
    const again = await page.request.post(`${WORKSPACES}/${workspace}/send`, {
      data: { accept: (findings ?? []).map((f) => f.id), hold: true },
    })
    expect(again.status(), await again.text()).toBe(201)
    await approve()
    await page.reload()
    await settle(page)
    await expect(footer).toContainText('Approved by Editorial review', { timeout: 30_000 })
    await expect(section).toContainText('Held')
    await section.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect
      .poll(
        async () =>
          (
            (await (await page.request.get(`${API}/document/${key}`)).json()) as {
              values: Array<{ alias: string; value: unknown }>
            }
          ).values.find((v) => v.alias === 'title')?.value,
        { timeout: 30_000 },
      )
      .toBe('New prices')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
