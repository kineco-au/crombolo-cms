/**
 * Story 802: Activity in Page tools. A form posted in a workspace's preview is listed with
 * what it was sent and answered, one refused with its message, an e-mail held back is opened from
 * there, and a password is not among them.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const TEMPLATE = `${API}/partial-view/${encodeURIComponent('/content-types/homePage.tsx')}`

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

test('Activity lists what a preview’s posts were sent and answered', async ({ page }) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = unique('Posts')
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(made.status()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string

  const opened = await page.request.post('/crombolo/crombolo/api/workspaces', {
    data: { name: unique('Posting') },
  })
  expect(opened.ok()).toBe(true)
  const inside = { 'crombolo-workspace': ((await opened.json()) as { key: string }).key }
  const action = await page.request.post(`${API}/partial-view`, {
    headers: inside,
    data: {
      name: 'activity-notes.ts',
      parent: { path: '/actions' },
      content: `import { interceptable, ok, Outcome } from '@crombolo/crombolo/server'

export const keepNote = interceptable(async (form, { site }) => {
  if (!form.get('note')) return Outcome.unprocessableContent([{ field: 'note', message: 'Say more' }], 'Not kept')
  await site().email.send({ to: 'maya@example.com', subject: 'Your note', body: String(form.get('note')) })
  return ok({})
})
`,
    },
  })
  expect(action.status(), await action.text()).toBeLessThan(300)
  const { content } = (await (await page.request.get(TEMPLATE, { headers: inside })).json()) as {
    content: string
  }
  const saved = await page.request.put(TEMPLATE, {
    headers: inside,
    data: {
      content: `import { keepNote } from '../actions/activity-notes.ts'\n${content.replace(
        '</main>',
        '<form action={keepNote}><input name="note" aria-label="Note" /><input type="hidden" name="password" value="not-to-be-seen" /><button>Keep the note</button></form></main>',
      )}`,
    },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const entered = await page.request.get(`${API}/document/${key}/preview-url`, { headers: inside })
  expect(entered.status()).toBe(200)
  await page.goto(`/crombolo/preview?id=${key}`)
  const frame = page.frameLocator('umb-preview iframe')
  await expect(frame.getByLabel('Note')).toBeVisible({ timeout: 30_000 })

  await page.getByRole('switch', { name: 'Page tools' }).click()
  const panel = page.getByRole('region', { name: 'Page tools' })
  await panel.getByRole('tab', { name: 'Activity' }).click()
  const posts = panel.getByRole('button', { name: /keepNote/ })
  await expect(posts).toHaveCount(0)

  await frame.getByLabel('Note').fill('Two loaves')
  await frame.getByRole('button', { name: 'Keep the note' }).click()
  await expect(posts).toHaveCount(1, { timeout: 20_000 })
  await expect(posts).toContainText('Accepted')
  await expect(posts).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toContainText('Two loaves')
  await expect(panel).toContainText('Email to maya@example.com: Your note')
  await expect(panel).not.toContainText('password')
  await expect(panel).not.toContainText('not-to-be-seen')

  const [email] = await Promise.all([
    page.context().waitForEvent('page'),
    panel.getByRole('link', { name: 'See the email' }).click(),
  ])
  await expect(email.getByText('Two loaves')).toBeVisible()
  await email.close()

  // Refused: the newest, open, and the one before it closed.
  await frame.getByLabel('Note').fill('')
  await frame.getByRole('button', { name: 'Keep the note' }).click()
  await expect(posts).toHaveCount(2, { timeout: 20_000 })
  await expect(posts.first()).toContainText('Refused')
  await expect(panel).toContainText('Say more')
  await expect(posts.last()).toHaveAttribute('aria-expanded', 'false')
  await posts.last().click()
  await expect(posts.last()).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toContainText('Two loaves')
})
