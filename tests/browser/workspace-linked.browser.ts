/**
 * Story 730: a workspace linked to its copy on another site says so on its page, with what each
 * side has that the other lacks; and what both changed differently is settled in *Scheduling*,
 * named for the other site. The other site is played by a second workspace of this one.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const REMOTE = '/crombolo/remote/v1/environments/production'
const STAGING = { name: 'staging.harbourstone.example', address: null, environment: null }

test('a linked workspace says where its other half is, and settles what both changed', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const homeType = types.items.find((t) => t.name === 'Home Page')?.id
  const id = Math.random().toString(36).slice(2, 7)
  const document = (called: string, title: string) => ({
    documentType: { id: homeType },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: title }],
    variants: [{ culture: null, segment: null, name: called }],
  })
  const made = async (called: string) => {
    const created = await page.request.post(`${API}/document`, {
      data: document(called, 'As it was'),
    })
    expect(created.status(), await created.text()).toBe(201)
    return created.headers()['umb-generated-resource'] as string
  }
  const [register, account] = [await made(`Register ${id}`), await made(`Account ${id}`)]
  const opened = async (called: string) => {
    const response = await page.request.post(WORKSPACES, { data: { name: called } })
    expect(response.ok()).toBe(true)
    return ((await response.json()) as { key: string }).key
  }
  const titled = async (workspace: string, key: string, called: string, title: string) => {
    const headers = { 'crombolo-workspace': workspace }
    const read = await page.request.get(`${API}/document/${key}`, { headers })
    const saved = await page.request.put(`${API}/document/${key}`, {
      headers: { ...headers, 'if-match': read.headers().etag ?? '*' },
      data: document(called, title),
    })
    expect(saved.status(), await saved.text()).toBe(200)
  }
  const [spring, other] = [await opened(`Spring ${id}`), await opened(`Other ${id}`)]
  await titled(spring, register, `Register ${id}`, 'Sign up here')
  await titled(spring, account, `Account ${id}`, 'Your account')
  const linked = await page.request.put(`${WORKSPACES}/${spring}/link`, {
    data: {
      workspace: other,
      name: 'Spring',
      site: STAGING,
      revision: 1,
      agreed: { files: {}, pages: {} },
      toBring: 1,
    },
  })
  expect(linked.status(), await linked.text()).toBe(200)

  await page.goto(`/crombolo/section/content/workspaces?workspace=${spring}`)
  const detail = page.locator('crombolo-workspaces-page')
  await expect(detail.locator('input.title')).toHaveValue(`Spring ${id}`, { timeout: 20_000 })
  const fact = detail.locator('.fact', { hasText: 'Linked to' })
  await expect(fact.locator('strong')).toHaveText('Spring on staging.harbourstone.example')
  await expect(fact).toContainText('2 to send, 1 to bring in')

  // The other end changed one of the same pages differently, and sends it.
  await titled(other, register, `Register ${id}`, 'Join us')
  const taken = await page.request.get(`${REMOTE}/workspaces/${other}/change?linked=true`)
  expect(taken.status()).toBe(200)
  const link = { workspace: other, name: 'Spring', site: STAGING, to: spring, revision: 1 }
  const sent = await page.request.put(
    `${REMOTE}/changes?stage=true&link=${encodeURIComponent(JSON.stringify(link))}`,
    {
      headers: {
        'content-type': 'application/gzip',
        'crombolo-sha256': taken.headers()['crombolo-sha256'] as string,
      },
      data: await taken.body(),
    },
  )
  expect(sent.status(), await sent.text()).toBe(409)

  await page.reload()
  const banner = detail.locator('.conflict', { hasText: 'staging.harbourstone.example' })
  await expect(banner).toContainText('1 conflict with staging.harbourstone.example', {
    timeout: 20_000,
  })
  await expect(fact).toContainText('1 to send')
  await banner.getByRole('button', { name: 'Resolve' }).click()
  await expect(detail).toContainText('Conflicts with staging.harbourstone.example')
  const card = detail.locator('.conflict-card', { hasText: `Register ${id}` })
  await expect(card).toContainText('Sign up here')
  await expect(card).toContainText('Join us')
  await expect(detail.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled()
  await card.getByRole('button', { name: "Keep staging.harbourstone.example's" }).click()
  await expect(detail.locator('.card.settled')).toContainText(
    "Resolved: kept staging.harbourstone.example's.",
  )
  await expect(detail.locator('.conflict-card')).toHaveCount(0)

  // Undone here, what is left is what both sides have.
  await page.goto(`/crombolo/section/content/workspaces?workspace=${spring}`)
  const undone = await page.request.delete(`${WORKSPACES}/${spring}/changes/${account}`)
  expect(undone.status()).toBe(204)
  await page.reload()
  await expect(fact).toContainText('Up to date', { timeout: 20_000 })
  await expect(banner).toHaveCount(0)
  for (const key of [spring, other]) await page.request.delete(`${WORKSPACES}/${key}`)
})
