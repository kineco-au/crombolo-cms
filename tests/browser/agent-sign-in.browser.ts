/**
 * Story 643: a person allows their own agent from the back office, choosing what
 * it can do, and is sent back to it; or declines, and the agent is told so.
 */
import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

const BACK = 'http://localhost:33418/callback'
const verifier = 'a-verifier-long-enough-to-be-one-of-pkce-s-own-43-chars-at-least'
const challenge = createHash('sha256').update(verifier).digest('base64url')

/** What the agent does before the person sees anything: the page it sends them to. */
async function askedBy(page: Page, name: string): Promise<string> {
  const registered = await page.request.post('/crombolo/mcp/register', {
    data: { client_name: name, redirect_uris: [BACK] },
  })
  expect(registered.status()).toBe(201)
  const { client_id } = (await registered.json()) as { client_id: string }
  const asked = await page.request.get(
    `/crombolo/mcp/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: BACK,
      state: 'xyz',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })}`,
    { maxRedirects: 0 },
  )
  expect(asked.status()).toBe(302)
  return asked.headers().location as string
}

/** The agent's own address, answered here: what it was sent back with. */
async function agentAt(page: Page): Promise<URL[]> {
  const returned: URL[] = []
  await page.context().route(`${BACK}**`, async (route) => {
    returned.push(new URL(route.request().url()))
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Back in the agent</p>' })
  })
  return returned
}

test('an agent is allowed with what it can do, and sent back with a code', async ({ page }) => {
  const returned = await agentAt(page)
  await signIn(page)
  await page.goto(await askedBy(page, 'Claude'))
  await expect(page.getByRole('heading', { name: 'Allow Claude to act as you?' })).toBeVisible()
  await expect(page.getByText('localhost:33418')).toBeVisible()
  // The browser site allows the remote at content: everything is not offered.
  await expect(page.getByRole('radio', { name: /Pages and media/ })).toBeChecked()
  await expect(page.getByRole('radio', { name: /Everything you can do/ })).toHaveCount(0)
  await page.getByRole('radio', { name: /Look only/ }).check()
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page.getByRole('heading', { name: 'Claude is allowed' })).toBeVisible()
  await page.waitForURL(`${BACK}**`)
  await expect(page.getByText('Back in the agent')).toBeVisible()
  const [back] = returned
  expect(back?.searchParams.get('code')).toBeTruthy()
  expect(back?.searchParams.get('state')).toBe('xyz')
})

test('a declined agent is told so, and the page says it can be closed', async ({ page }) => {
  const returned = await agentAt(page)
  await signIn(page)
  await page.goto(await askedBy(page, 'Another agent'))
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByRole('heading', { name: 'Declined' })).toBeVisible()
  await expect(
    page.getByText('Another agent was not given access. You can close this window.'),
  ).toBeVisible()
  await expect.poll(() => returned.length).toBe(1)
  expect(returned[0]?.searchParams.get('error')).toBe('access_denied')
  expect(page.url()).toContain('/crombolo/agent')
})
