/** Story 924: the editor of a file whose text is lost says so, and never shows it as an empty file. */
import { expect, settle, signIn, test } from './fixtures.ts'

const FILES = '/crombolo/management/api/v1/partial-view'

test('a file whose text is lost opens as an error naming it, not as an empty file', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('partial-view/%2Fshared%2Flost', 'is lost. Save the file again')
  await signIn(page)
  const folder = `lost${Math.random().toString(36).slice(2, 7)}`
  const name = `${folder}/view.tsx`
  const holder = await page.request.post(`${FILES}/folder`, {
    data: { name: folder, parent: null },
  })
  expect(holder.status(), await holder.text()).toBe(201)
  const made = await page.request.post(FILES, {
    data: {
      name: 'view.tsx',
      parent: { path: `/shared/${folder}` },
      content: 'export default () => <main />\n',
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const detail = `The text of components/shared/${name} is lost. Save the file again, or undo its changes to have Main's.`
  try {
    // The server's own answer (`lostTextResponse`), proven in `tests/lost-texts.test.ts`.
    await page.route(
      (url) => decodeURIComponent(url.pathname) === `${FILES}//shared/${name}`,
      (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({
              status: 409,
              contentType: 'application/problem+json',
              body: JSON.stringify({
                type: 'Error',
                title: "This file's text is lost",
                status: 409,
                detail,
                operationStatus: 'TextLost',
              }),
            })
          : route.fallback(),
    )
    await page.goto(
      `/crombolo/section/content/code/workspace/partial-view/edit/${encodeURIComponent(`/shared/${name}`).replace('.', '%25dot%25')}`,
    )
    await settle(page)
    await expect(page.getByText(detail).first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('umb-code-editor')).toHaveCount(0)
  } finally {
    await page.request.delete(`${FILES}/${encodeURIComponent(`/shared/${name}`)}`)
    await page.request.delete(`${FILES}/folder/${encodeURIComponent(`/shared/${folder}`)}`)
  }
})
