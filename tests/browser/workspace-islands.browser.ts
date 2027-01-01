/**
 * Story 755: once a workspace changes a component, the islands of its site mount there, with its
 * version of them, and one's action runs in the workspace.
 */
import { expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'
const partial = (path: string) => `${API}/partial-view/${encodeURIComponent(path)}`

const COUNTER = `'use client'
import { useState } from 'react'

export default function Counter({ start, save }) {
  const [count, setCount] = useState(start)
  const [said, setSaid] = useState('')
  return (
    <p>
      <button type="button" onClick={() => setCount(count + 1)}>Counted {count}</button>
      <button type="button" onClick={async () => setSaid(String((await save({})).value))}>Keep</button>
      <output>{said}</output>
    </p>
  )
}
`
const GREETING = `export default function mount(element) {
  element.textContent = 'Mounted in the workspace'
}
`
const KEEP = `import { ok } from '@crombolo/common'

export function keep(form, { workspace }) {
  return ok('kept in ' + workspace)
}
`

test('a workspace’s islands mount on its site and through its preview link', async ({
  page,
  browser,
}) => {
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=10`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const name = `Islands ${Math.random().toString(36).slice(2, 7)}`
  const created = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    },
  })
  expect(created.status()).toBe(201)
  const key = created.headers()['umb-generated-resource'] as string
  const published = await page.request.put(`${API}/document/${key}/publish`, {
    data: { publishSchedules: [{ culture: null }] },
  })
  expect(published.status(), await published.text()).toBe(200)
  const urls = (await (await page.request.get(`${API}/document/urls?id=${key}`)).json()) as Array<{
    urlInfos: Array<{ url: string }>
  }>
  const path = new URL(urls[0]?.urlInfos[0]?.url ?? '/', 'http://x').pathname

  const made = await page.request.post(WORKSPACES, { data: { name } })
  expect(made.ok()).toBe(true)
  const workspace = ((await made.json()) as { key: string }).key
  const headers = { 'crombolo-workspace': workspace }
  const template = (await (
    await page.request.get(partial('/content-types/homePage.tsx'), { headers })
  ).json()) as { content: string }
  for (const [file, parent, content] of [
    ['counter.tsx', '/shared', COUNTER],
    ['greeting.ts', '/client', GREETING],
    ['keep.ts', '/actions', KEEP],
  ] as const) {
    const saved = await page.request.post(`${API}/partial-view`, {
      headers,
      data: { name: file, parent: { path: parent }, content },
    })
    expect(saved.status(), await saved.text()).toBe(201)
  }
  const saved = await page.request.put(partial('/content-types/homePage.tsx'), {
    headers,
    data: {
      content: `import { Island } from '@crombolo/crombolo'
import * as keep from '../actions/keep.ts'
import Counter from '../shared/counter.tsx'
${template.content.replace(
  '<main>',
  '<main><Counter start={2} save={keep.keep} /><Island name="greeting" fallback={<p>Not yet</p>} />',
)}`,
    },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const opening = await page.request.post(`${WORKSPACES}/${workspace}/open`, { data: { path } })
  expect(opening.status(), await opening.text()).toBe(200)
  const link = await page.request.post('/crombolo/crombolo/api/preview-link', {
    data: { document: key, workspace },
  })
  expect(link.status(), await link.text()).toBeLessThan(300)

  const context = await browser.newContext()
  const guest = await context.newPage()
  for (const [on, answered] of [
    [page, opening],
    [guest, link],
  ] as const) {
    await on.goto(((await answered.json()) as { url: string }).url)
    await on.getByRole('button', { name: 'Counted 2' }).click({ timeout: 20_000 })
    await expect(on.getByRole('button', { name: 'Counted 3' })).toBeVisible()
    await expect(on.getByText('Mounted in the workspace')).toBeVisible()
    await on.getByRole('button', { name: 'Keep' }).click()
    await expect(on.getByText(`kept in ${name}`)).toBeVisible()
  }
  await context.close()
})
