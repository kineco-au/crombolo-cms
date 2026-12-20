/**
 * Story 696: an extension's choice in *Send for approval*: a radio group under *Publish*, at its
 * default, sent with what was picked. The site's own extensions declare none, so the choices are
 * served to the page here, and taken off the request before it reaches the site.
 */
import type { Page } from '@playwright/test'
import {
  workspaceControl as controlButton,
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

const RELEASE = {
  key: 'releases.release',
  label: 'Release',
  options: [
    { key: 'now', label: 'Publish now' },
    { key: 'wait', label: 'Wait for the next release' },
  ],
  default: 'now',
}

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

async function coverPage(page: Page, key: string): Promise<string> {
  const alias = `choice${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Release review',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: false,
        onEdit: 'withdraw',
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

test('Send for approval asks the choice under Publish, at its default, and sends what was picked', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const NAME = `Launch ${Math.random().toString(36).slice(2, 7)}`
  const WORKSPACE = `Release ${Math.random().toString(36).slice(2, 7)}`
  await page.route(`**${WORKSPACES}/choices`, (route) =>
    route.fulfill({ json: { choices: [RELEASE] } }),
  )
  let sentChoices: unknown
  await page.route(`**${WORKSPACES}/*/send`, async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    sentChoices = body.choices
    const { choices: _, ...rest } = body
    await route.continue({ postData: JSON.stringify(rest) })
  })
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
    await retitle(page, key, 'Out on Monday', workspace)

    await page.reload()
    await settle(page)
    const send = controlButton(page, 'Send for approval')
    await expect(send).toBeEnabled({ timeout: 30_000 })
    await send.click()

    const view = page.locator('crombolo-workspace-request')
    await expect(view.getByRole('heading', { name: 'Send for approval' })).toBeVisible()
    const group = view.getByRole('group', { name: 'Release' })
    await expect(group).toBeVisible()
    await expect(group.getByLabel('Publish now')).toBeChecked()
    await group.getByLabel('Wait for the next release').check()
    await view.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(view.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible({
      timeout: 30_000,
    })
    expect(sentChoices).toEqual({ 'releases.release': 'wait' })
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
