/**
 * Story 669: saving a page a workflow covers in Main asks for a workspace, named as the page
 * to start with; Create workspace saves the change there and switches to it, losing nothing
 * typed, and Main keeps the page as it was. Story 703: the prompt is titled *New workspace*,
 * with the reason in an info box. Story 716: a page covered when it opens has its own bar
 * (`covered-save.browser.ts`); one covered while it is open is still caught, by this prompt.
 */
import { expect, expectSavedIn, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'

test('Save on a page covered while it is open asks for a workspace, and the change is made there', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const homeType = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const name = `Covered ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: homeType.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  // The save Main refuses is what opens the prompt.
  diagnostics.allowed.push(`409 PUT ${API}/document/${key} `, `${API}/document/${key})`)
  // Story 716: opened before a workflow covers it, so the bar is Umbraco's and the server's
  // refusal is what catches the save.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  // A workflow over this page alone, so the rest of the suite saves as before.
  const alias = `covered${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Prompt check',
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
  const workspaceName = `${name} changes`
  try {
    await title.fill('Typed in Main')
    await page
      .locator('umb-workspace-footer')
      .getByRole('button', { name: 'Save', exact: true })
      .click()

    // Story 703: titled New workspace, the reason in an info box under the title.
    const prompt = page.getByRole('dialog', { name: 'New workspace' })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await expect(prompt.getByRole('status')).toHaveText(
      'Prompt check covers this page, so this change needs a new workspace.',
    )
    const field = prompt.getByRole('textbox', { name: 'Workspace' })
    await expect(field).toHaveValue(name)
    await expect(prompt.getByRole('button', { name: 'Cancel' })).toBeVisible()
    await field.fill(workspaceName)
    await prompt.getByRole('button', { name: 'Create workspace' }).click()
    await expectSavedIn(page, workspaceName)

    await expect(workspaceSwitch(page)).toContainText(workspaceName, { timeout: 30_000 })
    const workspace = (
      (await (await page.request.get(WORKSPACES)).json()) as {
        items: Array<{ key: string; name: string }>
      }
    ).items.find((w) => w.name === workspaceName)?.key as string
    expect(workspace).toBeTruthy()
    const value = async (headers: Record<string, string>) =>
      (
        (await (await page.request.get(`${API}/document/${key}`, { headers })).json()) as {
          values: Array<{ alias: string; value: unknown }>
        }
      ).values.find((v) => v.alias === 'title')?.value
    expect(await value({ 'crombolo-workspace': workspace })).toBe('Typed in Main')
    expect(await value({})).toBe('Before')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})

test('Publish without approval, where the workflow lets a publisher skip it, saves in Main (story 671)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const homeType = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const name = `Skippable ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: homeType.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Before' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  // The save Main refuses is what opens the prompt.
  diagnostics.allowed.push(`409 PUT ${API}/document/${key} `, `${API}/document/${key})`)
  // Story 716: opened before a workflow covers it, as above.
  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  const title = page.getByRole('textbox', { name: 'Field for Title' })
  await expect(title).toBeVisible({ timeout: 30_000 })
  const alias = `skippable${key.slice(0, 8)}`
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Skip check',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: true,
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
  try {
    await title.fill('Typed in Main')
    await page
      .locator('umb-workspace-footer')
      .getByRole('button', { name: 'Save', exact: true })
      .click()
    const prompt = page.getByRole('dialog', { name: 'New workspace' })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await expect(prompt.getByRole('status')).toContainText('Skip check covers this page')
    await prompt.getByRole('button', { name: 'Publish without approval' }).click()
    await expect(prompt).toBeHidden({ timeout: 30_000 })
    const value = (
      (await (await page.request.get(`${API}/document/${key}`)).json()) as {
        values: Array<{ alias: string; value: unknown }>
      }
    ).values.find((v) => v.alias === 'title')?.value
    expect(value).toBe('Typed in Main')
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
