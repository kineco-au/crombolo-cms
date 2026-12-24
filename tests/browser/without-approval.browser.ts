/**
 * Story 672: an administrator publishes without approval, with a reason. On a waiting
 * workspace, *Publish without approval* lists what is not approved and asks a reason before it
 * merges; in Main's prompt, where the publisher's skip is not offered, a Reason goes with it.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  goToSection,
  settle,
  signIn,
  workspaceSwitch as switchButton,
  test,
} from './fixtures.ts'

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

/** A workflow over this page alone, which publishers may not skip. */
async function coverPage(page: Page, key: string): Promise<string> {
  const alias = `wa${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Legal review',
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
  expect(saved.status(), await saved.text()).toBe(200)
  return alias
}

test('a waiting workspace: Publish without approval asks a reason, then merges it', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Recall ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Recall notice ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  const alias = await coverPage(page, key)
  try {
    const made = await page.request.post(WORKSPACES, { data: { name: WORKSPACE } })
    expect(made.status()).toBe(201)
    const workspace = ((await made.json()) as { key: string }).key
    const headers = { 'crombolo-workspace': workspace }
    const read = await page.request.get(`${API}/document/${key}`, { headers })
    const document = (await read.json()) as { values: Array<{ alias: string; value: unknown }> }
    const put = await page.request.put(`${API}/document/${key}`, {
      headers: { ...headers, 'if-match': read.headers().etag ?? '*' },
      data: {
        ...document,
        values: document.values.map((v) =>
          v.alias === 'title' ? { ...v, value: 'Product recall' } : v,
        ),
      },
    })
    expect(put.status(), await put.text()).toBe(200)
    const findings = (
      (await (await page.request.get(`${WORKSPACES}/${workspace}/publish`)).json()) as {
        findings?: Array<{ id: string }>
      }
    ).findings
    const sent = await page.request.post(`${WORKSPACES}/${workspace}/send`, {
      data: { accept: (findings ?? []).map((f) => f.id) },
    })
    expect(sent.status(), await sent.text()).toBe(201)

    await goToSection(page, 'Content')
    await settle(page)
    await switchButton(page).click()
    await page
      .locator('crombolo-workspace-switch')
      .getByRole('menuitem', { name: WORKSPACE })
      .click()
    await settle(page)
    await switchButton(page).click()
    await page
      .locator('crombolo-workspace-switch')
      .getByRole('menuitem', { name: 'View request' })
      .click()
    const view = page.locator('crombolo-workspace-request')
    await expect(view.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible({
      timeout: 30_000,
    })
    await view.getByRole('button', { name: 'Publish without approval' }).click()

    const dialog = page.locator('dialog.crombolo-without-approval-dialog')
    await expect(dialog.getByRole('list', { name: 'Not approved' })).toContainText('Legal review')
    const go = dialog.getByRole('button', { name: 'Publish without approval' })
    await expect(go).toBeDisabled()
    await dialog.getByLabel('Reason').fill('Product recall')
    await expect(go).toBeEnabled()
    await go.click()
    await expect(switchButton(page)).not.toContainText('Waiting for approval', { timeout: 30_000 })
    const title = (
      (await (await page.request.get(`${API}/document/${key}`)).json()) as {
        values: Array<{ alias: string; value: unknown }>
      }
    ).values.find((v) => v.alias === 'title')?.value
    expect(title).toBe('Product recall')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})

test('in Main, the prompt asks a reason before Publish without approval', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Hours ${Math.random().toString(36).slice(2, 7)}`
  await signIn(page)
  const key = await homePage(page, NAME)
  // The save Main refuses is what opens the prompt.
  diagnostics.allowed.push(`409 PUT ${API}/document/${key} `, `${API}/document/${key})`)
  // Story 716: opened before a workflow covers it, so the server's refusal opens the prompt.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  const alias = await coverPage(page, key)
  try {
    await title.fill('Closed today')
    await page
      .locator('umb-workspace-footer')
      .getByRole('button', { name: 'Save', exact: true })
      .click()
    const prompt = page.locator('dialog.crombolo-covered-dialog')
    const go = prompt.getByRole('button', { name: 'Publish without approval' })
    await expect(go).toBeDisabled({ timeout: 30_000 })
    await prompt.getByLabel('Reason').fill('Storm closure')
    await expect(go).toBeEnabled()
    await go.click()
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
      .toBe('Closed today')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
