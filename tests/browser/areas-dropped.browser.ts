/**
 * Story 854: *Form entries* on a group's Access tab, and a member type's sensitive field as
 * someone with Members and outside the Sensitive data group sees it, without Components.
 */
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

/** A group of this test's own, with these areas; its key. */
async function group(page: Page, sections: string[]): Promise<string> {
  const name = `Keepers${Math.random().toString(36).slice(2, 7)}`
  const made = await page.request.post(`${API}/user-group`, {
    data: {
      name,
      alias: name,
      sections,
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [],
      permissions: [],
    },
  })
  expect(made.status()).toBe(201)
  return made.headers()['umb-generated-resource'] as string
}

test('Form entries is a switch, and reviewing them needs their sensitive answers', async ({
  page,
}) => {
  await signIn(page)
  const key = await group(page, ['Umb.Section.Content'])
  await page.goto(`/crombolo/section/user-management/workspace/user-group/edit/${key}`)
  const area = page.locator('uui-box.area', { hasText: 'Form entries' })
  const sensitive = area.getByRole('checkbox', { name: 'See sensitive answers' })
  const review = area.getByRole('checkbox', { name: 'Approve, reject and delete' })
  const flip = () => area.locator('.area-head').getByRole('switch').click()
  await expect(area).toBeVisible()
  await expect(sensitive).toHaveCount(0)
  // Marked in words, off as well as on, and told with the switch (story 853).
  await expect(area.locator('.trusted')).toHaveText('Trusted people only')
  await expect(area.getByRole('switch')).toHaveAccessibleDescription(
    'Trusted people only They can read names, email addresses and other personal details.',
  )
  for (const gone of ['Types and forms', 'Approvals'])
    await expect(page.locator('uui-box.area h2', { hasText: gone })).toHaveCount(0)

  await flip()
  await expect(review).toBeDisabled()
  await sensitive.check()
  await review.check()
  await sensitive.uncheck()
  await expect(review).not.toBeChecked()
  await expect(review).toBeDisabled()
  await sensitive.check()
  await review.check()
  await flip()
  await expect(sensitive).toHaveCount(0)
  await flip()
  await expect(sensitive).not.toBeChecked()
})

test('a sensitive member field is read only outside its group, and Components is not shown', async ({
  page,
  browser,
  diagnostics,
}) => {
  await signIn(page)
  const listed = await page.request.get(`${API}/tree/member-type/root?skip=0&take=10`)
  const { items } = (await listed.json()) as { items: Array<{ id: string }> }
  const id = items[0]?.id
  const was = (await (await page.request.get(`${API}/member-type/${id}`)).json()) as {
    containers: Array<{ id: string }>
    properties: unknown[]
  }
  const texts = await page.request.get(`${API}/item/data-type/search?query=Textstring&take=1`)
  const dataType = ((await texts.json()) as { items: Array<{ id: string }> }).items[0]?.id
  const box = { id: crypto.randomUUID(), parent: null, name: 'Kept', type: 'Group', sortOrder: 9 }
  const field = (alias: string, name: string, isSensitive: boolean) => ({
    id: crypto.randomUUID(),
    container: { id: box.id },
    sortOrder: 0,
    alias,
    name,
    description: null,
    dataType: { id: dataType },
    variesByCulture: false,
    variesBySegment: false,
    validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
    appearance: { labelOnTop: false },
    isSensitive,
    visibility: { memberCanView: false, memberCanEdit: false },
  })
  const saved = await page.request.put(`${API}/member-type/${id}`, {
    data: {
      ...was,
      containers: [...was.containers, box],
      properties: [
        ...was.properties,
        field('nickname854', 'Nickname', false),
        field('taxNumber854', 'Tax number', true),
      ],
    },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  try {
    const key = await group(page, ['Umb.Section.Content', 'Umb.Section.Members'])
    const email = `keeper${Math.random().toString(36).slice(2, 7)}@example.com`
    const user = await page.request.post(`${API}/user`, {
      data: {
        kind: 'Default',
        email,
        userName: email,
        name: 'Keeper',
        userGroupIds: [{ id: key }],
      },
    })
    expect(user.status()).toBe(201)
    const reset = await page.request.post(
      `${API}/user/${user.headers()['umb-generated-resource']}/reset-password`,
    )
    const { resetPassword } = (await reset.json()) as { resetPassword: string }
    const context = await browser.newContext()
    const keeper = await context.newPage()
    diagnostics.attach(keeper)
    await signIn(keeper, { login: email, password: resetPassword })
    await keeper.goto(`/crombolo/section/member-management/workspace/member-type/edit/${id}`)
    const fieldOf = (alias: string) =>
      keeper.locator('umb-content-type-design-editor-property', { hasText: alias })
    const kept = fieldOf('taxNumber854')
    await expect(kept).toContainText('Only the Sensitive data group can change this field')
    await expect(kept.locator('#name-alias-input')).toHaveCount(0)
    await expect(kept.locator('[data-mark="action:delete"]')).toHaveCount(0)
    await expect(keeper.locator('#name-alias-input')).not.toHaveCount(0)
    await keeper.goto('/crombolo/section/content')
    await expect(keeper.locator('umb-backoffice-header')).toBeVisible()
    await expect(keeper.getByRole('link', { name: 'Components', exact: true })).toHaveCount(0)
    await context.close()
  } finally {
    await page.request.put(`${API}/member-type/${id}`, { data: was })
  }
})
