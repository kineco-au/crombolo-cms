/**
 * Stories 684, 906: a member type, which only Main holds, asks for a reason where a workflow covers
 * it. The workflow is taken away after, for the rest of the suite.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test } from './fixtures.ts'

const APPROVALS = '/crombolo/crombolo/api/approvals'

/** A workflow naming a kind, until it is taken away. */
async function coverKind(page: Page, alias: string, name: string, kind: string) {
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name,
        appliesTo: { branches: [], contentTypes: [], kinds: [kind] },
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
}

const uncover = (page: Page, alias: string) =>
  page.request.delete(`${APPROVALS}/workflows/${alias}`, {
    data: { accept: ['workflow-requests-withdrawn'] },
  })

test('Save on a covered member type asks for a reason alone, and saves it in Main (story 906)', async ({
  page,
  diagnostics,
}) => {
  const API = '/crombolo/management/api/v1'
  diagnostics.allowed.push('provideAt is not a function', 'Tree context is not set')
  diagnostics.allowed.push(`409 PUT ${API}/member-type`, `${API}/member-type`)
  await signIn(page)
  const { items } = (await (
    await page.request.get(`${API}/tree/member-type/root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = items.find((item) => item.name === 'Member') as { id: string; name: string }
  const nameNow = async () =>
    ((await (await page.request.get(`${API}/member-type/${type.id}`)).json()) as { name: string })
      .name
  const suffix = Math.random().toString(36).slice(2, 7)
  const alias = `memberKind${suffix}`
  await page.goto(`/crombolo/section/settings/workspace/member-type/edit/${type.id}`)
  await settle(page)
  const field = page.getByRole('textbox', { name: 'Enter a name...' })
  await expect(field).toHaveValue(type.name, { timeout: 30_000 })
  await coverKind(page, alias, 'Types check', 'types')
  const save = async (name: string) => {
    await field.fill(name)
    await page
      .locator('umb-workspace-footer')
      .getByRole('button', { name: 'Save', exact: true })
      .click()
    const prompt = page.getByRole('dialog', { name: 'Publish without approval' })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await expect(prompt.getByRole('status')).toHaveText('Types check covers Types and code.')
    await expect(prompt.getByRole('textbox', { name: 'Workspace' })).toHaveCount(0)
    await expect(prompt.getByRole('button', { name: 'Create workspace' })).toHaveCount(0)
    const goAhead = prompt.getByRole('button', { name: 'Publish without approval' })
    await expect(goAhead).toBeDisabled()
    await prompt.getByRole('textbox', { name: 'Reason' }).fill('The committee renamed it')
    await goAhead.click()
    await expect.poll(nameNow, { timeout: 30_000 }).toBe(name)
  }
  try {
    await save(`Member ${suffix}`)
    // A reason holds for the rest of its own save (`settle`, covered-prompt.js).
    await page.waitForTimeout(1_500)
    await save(type.name)
  } finally {
    await uncover(page, alias)
  }
})
