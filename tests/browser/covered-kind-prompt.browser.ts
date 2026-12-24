/**
 * Story 684: saving a setting in Main while a workflow covers Settings asks for a workspace,
 * titled by the kind; Create workspace saves the change there and switches to it, and Main
 * keeps the setting as it was. The workflow is taken away after, for the rest of the suite.
 */
import { expect, expectSavedIn, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

const SEO = '/crombolo/crombolo/api/seo/settings'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const APPROVALS = '/crombolo/crombolo/api/approvals'

test('Save on a covered setting in Main asks for a workspace, and the change is made there', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  // The save Main refuses is what opens the prompt.
  diagnostics.allowed.push(`409 PUT ${SEO} `, `${SEO})`)
  await signIn(page)
  const before = (
    (await (await page.request.get(SEO)).json()) as { effective: { siteName?: string } }
  ).effective.siteName
  const suffix = Math.random().toString(36).slice(2, 7)
  const alias = `settingsKind${suffix}`
  // Story 720: opened before the workflow covers Settings, so its Save is the plain one and the
  // server's refusal is what asks.
  await page.goto('/crombolo/section/settings/dashboard/search-and-sharing/settings')
  await settle(page)
  const form = page.locator('crombolo-seo-dashboard')
  const siteName = form.locator('uui-input[label="Site name"] input')
  await expect(siteName).toBeVisible({ timeout: 30_000 })
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Settings check',
        appliesTo: { branches: [], contentTypes: [], kinds: ['settings'] },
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
  const workspaceName = `Rename ${suffix}`
  try {
    await siteName.fill(`Harbour ${suffix}`)
    await form.getByRole('button', { name: 'Save', exact: true }).click()

    // Story 703: titled New workspace, the reason in an info box under the title.
    const prompt = page.getByRole('dialog', { name: 'New workspace' })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await expect(prompt.getByRole('status')).toHaveText(
      'Settings check covers Settings, so this change needs a new workspace.',
    )
    await expect(prompt.getByRole('button', { name: 'Cancel' })).toBeVisible()
    await prompt.getByRole('textbox', { name: 'Workspace' }).fill(workspaceName)
    await prompt.getByRole('button', { name: 'Create workspace' }).click()
    await expectSavedIn(page, workspaceName)

    // Settings has no workspace switch: the tab is in the workspace, shown once Content is open.
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('crombolo.workspace') ?? ''), {
        timeout: 30_000,
      })
      .toContain(workspaceName)
    await page.goto('/crombolo/section/content')
    await expect(workspaceSwitch(page)).toContainText(workspaceName, { timeout: 30_000 })
    const workspace = (
      (await (await page.request.get(WORKSPACES)).json()) as {
        items: Array<{ key: string; name: string }>
      }
    ).items.find((w) => w.name === workspaceName)?.key as string
    expect(workspace).toBeTruthy()
    const name = async (headers: Record<string, string>) =>
      (
        (await (await page.request.get(SEO, { headers })).json()) as {
          effective: { siteName?: string }
        }
      ).effective.siteName
    expect(await name({ 'crombolo-workspace': workspace })).toBe(`Harbour ${suffix}`)
    expect(await name({})).toBe(before)
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
