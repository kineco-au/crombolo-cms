/**
 * Story 1115: what is saved in a workspace says where it went, once, and *Publish…* there leads to the
 * workspace's *Scheduling*, as *Publish* and *Schedule…* beside its name do on every screen. The bar
 * at the bottom is the page's.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  expectSavedIn,
  saveInWorkspace,
  scheduling,
  settle,
  signIn,
  test,
  workspaceControl,
  workspaceSwitch,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const NOISE = ['provideAt is not a function', 'Tree context is not set', 'repository is missing']

const atScheduling = async (page: Page, workspace: string, when: 'Now' | 'At a time') => {
  await expect(page.locator('crombolo-workspaces-page input.title')).toHaveValue(workspace, {
    timeout: 30_000,
  })
  const asked = scheduling(page).getByRole('group', { name: 'Publish', exact: true })
  await expect(asked.getByRole('radio', { name: when })).toBeChecked({ timeout: 30_000 })
}

test('a save in a workspace says where it went, and Publish… there and beside the name lead to Scheduling', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const name = `Spring ${Math.random().toString(36).slice(2, 7)}`
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = types.items.find((t) => t.name === 'Home Page')?.id as string
  const { key } = (await (await page.request.post(WORKSPACES, { data: { name } })).json()) as {
    key: string
  }
  const make = async (kind: string, data: object) => {
    const made = await page.request.post(`${API}/${kind}`, {
      headers: { 'crombolo-workspace': key },
      data,
    })
    expect(made.status(), await made.text()).toBe(201)
    return made.headers()['umb-generated-resource'] as string
  }
  const document = await make('document', {
    documentType: { id: type },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
    variants: [{ culture: null, segment: null, name: `${name} page` }],
  })
  const folder = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'
  const media = await make('media', {
    mediaType: { id: folder },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: `${name} files` }],
  })

  await page.goto('/crombolo/section/content')
  await settle(page)
  // Main has none.
  await expect(workspaceControl(page, 'New workspace')).toBeVisible()
  await expect(workspaceControl(page, 'Publish')).toHaveCount(0)
  await workspaceSwitch(page).click()
  await page
    .locator('crombolo-workspace-switch')
    .getByRole('menuitem', { name, exact: true })
    .click()
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 30_000 })

  // A page: its bar has nothing of the workspace's, and its save says where it went.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${document}`)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toHaveValue('Before', { timeout: 30_000 })
  await expect(
    page.locator('umb-workspace-footer').getByRole('button', { name: /Publish|Schedule/ }),
  ).toHaveCount(0)
  await title.fill('After')
  await saveInWorkspace(page).click()
  const said = await expectSavedIn(page, name)
  await expect(page.locator('crombolo-workspace-controls .count')).toHaveText('2 changes')
  await said.getByRole('button', { name: 'Publish…' }).click()
  await atScheduling(page, name, 'Now')

  // From the top of a media screen, and *At a time* from a type's.
  await page.goto(`/crombolo/section/content/media/workspace/media/edit/${media}`)
  await workspaceControl(page, 'Publish').click({ timeout: 30_000 })
  await atScheduling(page, name, 'Now')
  await page.goto(`/crombolo/section/content/structure/workspace/document-type/edit/${type}`)
  await workspaceControl(page, `More ways to publish ${name}`).click({ timeout: 30_000 })
  await page
    .locator('crombolo-workspace-controls')
    .getByRole('menuitem', { name: 'Schedule…' })
    .click()
  await atScheduling(page, name, 'At a time')

  // Where a workflow covers it, both say what they do there.
  const alias = `beside${document.slice(0, 8)}`
  const workflow = `/crombolo/crombolo/api/approvals/workflows/${alias}`
  const covered = await page.request.put(workflow, {
    data: {
      workflow: {
        alias,
        name: 'Editorial review',
        appliesTo: { branches: [document], contentTypes: [] },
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
  expect(covered.status(), await covered.text()).toBe(200)
  try {
    await page.goto(`/crombolo/section/content/workspace/document/edit/${document}`)
    await expect(title).toHaveValue('After', { timeout: 30_000 })
    await title.fill('Later')
    await saveInWorkspace(page).click()
    const send = page.locator('crombolo-saved-in').getByRole('button')
    await expect(send).toHaveAccessibleName('Send for approval', { timeout: 30_000 })
    await expect(workspaceControl(page, 'Send for approval')).toBeVisible()
    await send.click()
    await atScheduling(page, name, 'Now')
  } finally {
    await page.request.delete(workflow, { data: { accept: ['workflow-requests-withdrawn'] } })
  }
})
