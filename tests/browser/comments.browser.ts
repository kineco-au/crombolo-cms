/**
 * Comments in the page editor (story 583): one started from a field's mark, counted there and
 * in the panel, answered, resolved, and opened from a link to its thread.
 */
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/crombolo/api/comments'

/** A page of the suite's Home Page type, by its key. */
async function newPage(page: Page): Promise<string> {
  const types = (await (
    await page.request.get(
      '/umbraco/management/api/v1/document-type/allowed-at-root?skip=0&take=100',
    )
  ).json()) as { items: Array<{ id: string; name: string }> }
  const type = types.items.find((t) => t.name === 'Home Page')?.id
  const name = `Talked about ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post('/umbraco/management/api/v1/document', {
    data: {
      documentType: { id: type },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  return created.headers()['umb-generated-resource'] as string
}

test('a comment on a field is counted, answered, resolved, and opened from its link', async ({
  page,
}) => {
  await signIn(page)
  const key = await newPage(page)
  const editor = `/crombolo/section/content/workspace/document/edit/${key}`
  await page.goto(editor)
  await settle(page)

  const marks = page.locator('crombolo-comment-mark uui-button')
  await expect(marks.first()).toBeVisible()
  const label = (await marks.first().getAttribute('label')) as string
  expect(label).toMatch(/^Comment on /)
  await marks.first().click()
  const panel = page.locator('crombolo-comments-panel')
  const write = panel.locator('crombolo-comment-composer.new')
  await write.locator('textarea').fill('Could this be shorter?')
  await write.getByRole('button', { name: 'Comment', exact: true }).click()
  await expect(marks.first()).toHaveAttribute('label', label.replace('Comment', '1 open comment'))
  await expect(panel.getByRole('button', { name: 'Open (1)' })).toBeVisible()

  const reply = panel.locator('li crombolo-comment-composer')
  await reply.locator('textarea').fill('It is now')
  await reply.getByRole('button', { name: 'Reply' }).click()
  await expect(panel.locator('li .comment')).toHaveCount(2)
  await expect(reply.locator('textarea')).toHaveValue('')

  const { threads } = (await (await page.request.get(`${API}?page=${key}`)).json()) as {
    threads: Array<{ id: string }>
  }
  await panel.getByRole('button', { name: 'Resolve', exact: true }).click()
  await expect(marks.first()).toHaveAttribute('label', label)
  // Story 675: the page has no thread of its own, so one field starts it.
  await expect(panel.locator('crombolo-comment-composer.new')).toHaveAttribute(
    'label',
    'Comment on the page',
  )

  // As an e-mail's link opens it: the panel at the thread, though it is resolved.
  await page.goto(`${editor}?comments=${threads[0]?.id}`)
  await expect(panel.locator('li[picked]')).toContainText('It is now', { timeout: 20_000 })
  await expect(page).not.toHaveURL(/comments=/)
  await panel.getByRole('button', { name: 'Reopen', exact: true }).click()
  await expect(marks.first()).toHaveAttribute('label', label.replace('Comment', '1 open comment'))
})

test('a person is offered after an @, and shown when their handle is reached (869)', async ({
  page,
}) => {
  await signIn(page)
  const key = await newPage(page)
  const groups = (await (
    await page.request.get('/umbraco/management/api/v1/user-group?skip=0&take=100')
  ).json()) as { items: Array<{ id: string; alias: string }> }
  const last = [...crypto.randomUUID().replace(/\D/g, '')]
    .map((digit) => 'abcdefghij'[Number(digit)])
    .join('')
  const email = `kit.${last}@example.com`
  const person = await page.request.post('/umbraco/management/api/v1/user', {
    data: {
      kind: 'Default',
      email,
      userName: email,
      name: `Kit ${last}`,
      userGroupIds: [{ id: groups.items.find((g) => g.alias === 'admin')?.id }],
    },
  })
  expect(person.status(), await person.text()).toBe(201)

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await page.locator('crombolo-comment-mark uui-button').first().click()
  const panel = page.locator('crombolo-comments-panel')
  const write = panel.locator('crombolo-comment-composer.new')
  await write.locator('textarea').pressSequentially(`Ask @${last}`)
  await expect(write.getByRole('option')).toContainText(`@kit${last}`)
  await page.keyboard.press('Enter')
  await expect(write.locator('textarea')).toHaveValue(`Ask @kit${last} `)
  await write.getByRole('button', { name: 'Comment', exact: true }).click()

  const mention = panel.getByRole('button', { name: `@kit${last}` })
  const shown = panel.locator('crombolo-mention #card')
  await mention.focus()
  await expect(shown).toBeVisible()
  await expect(shown.locator('crombolo-person .name')).toContainText(`Kit ${last}`)
  await page.keyboard.press('Escape')
  await expect(shown).toBeHidden()
})

test('a link to a comment in a workspace opens the page there, at the comment', async ({
  page,
}) => {
  await signIn(page)
  const key = await newPage(page)
  const name = `Winter ${Math.random().toString(36).slice(2, 7)}`
  const made = await page.request.post('/crombolo/crombolo/api/workspaces', { data: { name } })
  expect(made.status(), await made.text()).toBeLessThan(300)
  const workspace = (await made.json()) as { key: string }
  const said = await page.request.post(API, {
    headers: { 'crombolo-workspace': workspace.key },
    data: { page: key, text: 'Only said in here' },
  })
  expect(said.status(), await said.text()).toBe(200)
  const thread = (await said.json()) as { id: string }

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}?comments=${thread.id}`)
  await expect(workspaceSwitch(page)).toContainText(name, { timeout: 20_000 })
  await expect(page.locator('crombolo-comments-panel li[picked]')).toContainText(
    'Only said in here',
    { timeout: 20_000 },
  )
})
