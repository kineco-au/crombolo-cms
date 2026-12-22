/**
 * Story 728: Actions lists every action with what uses it, what it has intercepted off the
 * live site and whose rule says where; a module's panel says the same of its own; and the
 * tree marks a module that has something intercepted.
 */
import { expect, settle, signIn, test } from './fixtures.ts'

const FILES = '/crombolo/management/api/v1/partial-view'

const MAIL = `import { interceptable } from '@crombolo/crombolo/server'

export const sendMail = (to: string) => interceptable('Send an email', () => console.log(to))
`

const JOIN = `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'
import { sendMail } from './mail.ts'

export const register = interceptable(
  async (form: FormData) => {
    await sendMail(String(form.get('email')))
    return ok()
  },
  { interceptIn: ({ preview, workspace }) => preview || workspace !== undefined },
)

export async function resend(form: FormData) {
  await sendMail(String(form.get('email')))
  await interceptable(\`Note \${form.get('email')}\`, () => {})
  return ok()
}
`

const PART = `import * as join from '../../actions/join.ts'

export default function JoinForm() {
  return <form action={join.register}><button>Join</button></form>
}
`

test('Actions lists what each has intercepted, as a module’s panel does, and the tree marks it', async ({
  page,
}) => {
  await signIn(page)
  const name = `joining${Math.random().toString(36).slice(2, 7)}`
  const at = (path: string) => `${FILES}/${encodeURIComponent(path)}`
  const make = async (parent: string, name: string, content: string) => {
    const made = await page.request.post(FILES, {
      data: { name, parent: { path: parent }, content },
    })
    expect(made.status(), await made.text()).toBe(201)
  }
  const made = await page.request.post(`${FILES}/folder`, { data: { name, parent: null } })
  expect(made.status(), await made.text()).toBe(201)
  // A folder made at the top of the Components tree goes in components/shared.
  const folder = `shared/${name}`
  try {
    await make(`/${folder}`, 'mail.ts', MAIL)
    await make('/actions', 'join.ts', JOIN.replace('./mail.ts', `../${folder}/mail.ts`))
    await make(`/${folder}`, 'join-form.tsx', PART)

    await page.goto('/crombolo/section/content/structure/actions')
    await settle(page)
    const list = page.locator('crombolo-actions-overview')
    await expect(list.getByRole('heading', { name: 'Actions' })).toBeVisible({ timeout: 20_000 })
    await expect(list.locator('uui-tag')).toHaveText('4 actions')
    await expect(list.locator('uui-table-head-cell')).toHaveText([
      'Action',
      'Used by',
      'Intercepted',
      'Rule',
    ])
    const cells = (id: string) =>
      list.locator('uui-table-row', { hasText: id }).locator('uui-table-cell')
    await expect(cells('join.register')).toHaveText([
      'join.register',
      'join-form',
      'Site and cart, Send an email',
      'Its own',
    ])
    await expect(cells('join.resend')).toHaveText([
      'join.resend',
      '',
      'Send an email, An operation',
      'Default',
    ])
    await expect(cells('notes.save').nth(2)).toHaveText('Nothing')
    await expect(cells('notes.save').nth(3)).toHaveText('')

    const tree = page.locator('crombolo-actions-tree')
    const mark = (name: string) =>
      tree
        .locator(`uui-menu-item[label="${name}"]`)
        .getByRole('img', { name: 'Intercepted off the live site' })
    await expect(mark('join.ts')).toBeVisible()
    await expect(mark('notes.ts')).toHaveCount(0)

    await list.getByRole('link', { name: 'join.register' }).click()
    await expect(page).toHaveURL(/structure\/actions\?module=join\.ts/)
    const panel = page
      .locator('crombolo-action-module')
      .getByRole('complementary', { name: 'Actions' })
    const said = (id: string) => panel.locator('li', { hasText: id }).locator('span')
    await expect(said('join.register')).toHaveText([
      'Used by join-form',
      'Intercepted: site and cart, Send an email',
      'Rule: its own',
    ])
    await expect(said('join.resend')).toHaveText([
      'Intercepted: Send an email, an operation',
      'Rule: default',
    ])
    await expect(panel.getByRole('link', { name: 'Send an email' }).first()).toHaveAttribute(
      'href',
      new RegExp(`partial-view/edit/%2Fshared%2F${name}%2Fmail%25dot%25ts$`),
    )
  } finally {
    for (const path of [`/${folder}/join-form.tsx`, '/actions/join.ts', `/${folder}/mail.ts`])
      await page.request.delete(at(path))
    await page.request.delete(`${FILES}/folder/${encodeURIComponent(`/${folder}`)}`)
  }
})
