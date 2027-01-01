/** Story 924: the editor of a file whose text is lost says so, and never shows it as an empty file. */
import { expect, settle, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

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

test('a review with a lost file says so beside Approve, which waits', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push(
    'Tree context is not set',
    'repository is missing',
    'provideAt is not a function',
  )
  const API = '/crombolo/crombolo/api'
  const id = Math.random().toString(36).slice(2, 7)
  await signIn(page)
  const flow = `${API}/approvals/workflows/lost${id}`
  const saved = await page.request.put(flow, {
    data: {
      workflow: {
        alias: `lost${id}`,
        name: 'Code review',
        appliesTo: { kinds: ['types'], branches: [], contentTypes: [] },
        publishersMaySkip: false,
        selfApproval: 'allowed',
        comments: 'optional',
        onChange: 'keep',
        stages: [
          {
            alias: 'editor',
            name: 'Editor',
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
  let key: string | undefined
  try {
    const made = await page.request.post(`${API}/workspaces`, { data: { name: `Lost ${id}` } })
    expect(made.status(), await made.text()).toBe(201)
    key = ((await made.json()) as { key: string }).key
    const file = await page.request.post(FILES, {
      headers: { 'crombolo-workspace': key },
      data: { name: `lost${id}.tsx`, parent: null, content: 'export default () => <main />\n' },
    })
    expect(file.status(), await file.text()).toBe(201)
    const sent = await page.request.post(`${API}/workspaces/${key}/send`, { data: { accept: [] } })
    expect(sent.status(), await sent.text()).toBe(201)
    const says = `The text of components/shared/lost${id}.tsx is lost. Save the file again, or undo its changes to have Main's.`
    await page.route(
      (url) => new RegExp(`^${API}/approvals/workspace/[^/]+$`).test(url.pathname),
      async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        const answer = await route.fetch()
        await route.fulfill({ response: answer, json: { ...(await answer.json()), lost: [says] } })
      },
    )
    await page.goto('/crombolo/section/inbox/view/items?kind=approval')
    await settle(page)
    await page
      .locator('crombolo-inbox .row')
      .filter({ hasText: `Lost ${id}` })
      .click()
    const review = page.locator('crombolo-workspace-review')
    await expect(review.getByRole('status').filter({ hasText: says })).toBeVisible({
      timeout: 30_000,
    })
    await expect(review.getByRole('button', { name: 'Approve' })).toBeDisabled()
    await expect(review.getByRole('button', { name: 'Send back' })).toBeEnabled()
  } finally {
    if (key) {
      await page.request.post(`${API}/workspaces/${key}/withdraw`, { data: {} })
      await page.request.delete(`${API}/workspaces/${key}`)
    }
    await page.request.delete(flow, { data: {} })
  }
})
