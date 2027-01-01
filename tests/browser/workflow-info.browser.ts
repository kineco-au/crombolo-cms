/**
 * Story 692: a page's Info tab shows the workflow covering it, its stages and who approves each,
 * with Edit this workflow for whoever may change workflows; the Workflow tab is gone.
 */
import { expect, settle, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const APPROVALS = '/crombolo/crombolo/api/approvals'

test("a covered page's Info tab shows its workflow; a page it does not cover shows none", async ({
  page,
}) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const homeType = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const made = async (name: string) => {
    const created = await page.request.post(`${API}/document`, {
      data: {
        documentType: { id: homeType.id },
        template: null,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
    })
    expect(created.status()).toBe(201)
    return created.headers()['umb-generated-resource'] as string
  }
  const suffix = Math.random().toString(36).slice(2, 7)
  const key = await made(`Covered ${suffix}`)
  const other = await made(`Uncovered ${suffix}`)
  const alias = `info${key.slice(0, 8)}`
  const stage = (alias: string, name: string, next: string[], x: number) => ({
    alias,
    name,
    approvers: ['admin'],
    required: 'one',
    next,
    sendBack: 'editor',
    position: { x, y: 0 },
  })
  const saved = await page.request.put(`${APPROVALS}/workflows/${alias}`, {
    data: {
      workflow: {
        alias,
        name: 'Info check',
        appliesTo: { branches: [key], contentTypes: [] },
        publishersMaySkip: false,
        selfApproval: 'allowed',
        comments: 'optional',
        unpublish: true,
        onChange: 'keep',
        stages: [stage('legal', 'Legal', ['brand'], 0), stage('brand', 'Brand', [], 240)],
      },
    },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  try {
    await page.goto(`/crombolo/section/content/workspace/document/edit/${key}/invariant/view/info`)
    await settle(page)
    const info = page.locator('crombolo-workflow-info')
    await expect(info.getByText('Workflow: Info check')).toBeVisible({ timeout: 30_000 })
    await expect(info.getByRole('group', { name: 'Stages: Legal, then Brand' })).toBeVisible()
    await expect(info.getByRole('link', { name: 'Edit this workflow' })).toHaveAttribute(
      'href',
      new RegExp(`workflow=${alias}`),
    )
    await expect(
      page.locator('umb-workspace-editor').getByRole('tab', { name: 'Workflow' }),
    ).toHaveCount(0)

    await page.goto(
      `/crombolo/section/content/workspace/document/edit/${other}/invariant/view/info`,
    )
    await settle(page)
    await expect(page.locator('umb-workspace-editor')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('Workflow: Info check')).toHaveCount(0)
  } finally {
    await page.request.delete(`${APPROVALS}/workflows/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
    })
  }
})
