/**
 * Story 866: a picture added in a workspace is shown there on its Details and in the media list,
 * and one replaced there shows the workspace's file; a visitor gets neither.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, settle, signIn, test, workspaceSwitch } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const WORKSPACES = '/crombolo/crombolo/api/workspaces'

const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`

async function fileValue(page: Page, name: string) {
  const id = crypto.randomUUID()
  const upload = await page.request.post(`${API}/temporary-file`, {
    multipart: {
      Id: id,
      File: {
        name,
        mimeType: 'image/png',
        buffer: readFileSync(join(process.cwd(), 'tests/fixtures/halves.png')),
      },
    },
  })
  expect(upload.status()).toBe(201)
  return [
    {
      alias: 'umbracoFile',
      culture: null,
      segment: null,
      value: { src: '', temporaryFileId: id, crops: [], focalPoint: { left: 0.25, top: 0.5 } },
    },
  ]
}

test('a picture only in a workspace is shown on its Details and in the list there', async ({
  page,
  browser,
}) => {
  await signIn(page)
  const types = (await (await page.request.get(`${API}/tree/media-type/root?take=100`)).json()) as {
    items: Array<{ id: string; name: string }>
  }
  const image = types.items.find((t) => t.name === 'Image')?.id
  const opened = await page.request.post(WORKSPACES, { data: { name: unique('Pictures') } })
  expect(opened.status(), await opened.text()).toBe(201)
  const workspace = (await opened.json()) as { key: string; name: string }
  const variantsOf = (name: string) => [{ culture: null, segment: null, name }]
  const make = async (name: string, headers: Record<string, string> = {}) => {
    const made = await page.request.post(`${API}/media`, {
      headers,
      data: {
        mediaType: { id: image },
        parent: null,
        variants: variantsOf(name),
        values: await fileValue(page, 'before.png'),
      },
    })
    expect(made.status(), await made.text()).toBe(201)
    return made.headers()['umb-generated-resource'] as string
  }
  const there = { 'crombolo-workspace': workspace.key }
  const [added, logo] = [unique('Added there'), unique('Replaced there')]
  const addedKey = await make(added, there)
  const logoKey = await make(logo)
  const replaced = await page.request.put(`${API}/media/${logoKey}`, {
    headers: there,
    data: { variants: variantsOf(logo), values: await fileValue(page, 'after.png') },
  })
  expect(replaced.status(), await replaced.text()).toBeLessThan(300)

  await page.evaluate(
    (chosen) => sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen)),
    { key: workspace.key, name: workspace.name },
  )
  const visitor = await (await browser.newContext()).newPage()
  for (const [key, name] of [
    [addedKey, 'before.png'],
    [logoKey, 'after.png'],
  ] as const) {
    await page.goto(`/crombolo/section/media/workspace/media/edit/${key}`)
    await settle(page)
    await expect(workspaceSwitch(page)).toContainText(workspace.name, { timeout: 30_000 })
    const picture = page.locator(`umb-image-cropper-focus-setter img[src$="/${name}"]`)
    await expect(picture).toBeVisible({ timeout: 30_000 })
    await expect
      .poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
    const src = await picture.evaluate((img) => (img as HTMLImageElement).src)
    expect((await visitor.request.get(src)).status()).toBe(404)
    expect((await visitor.request.get(`${src}?width=8&height=8`)).status()).toBe(404)
  }

  await page.goto('/crombolo/section/media')
  await settle(page)
  await page.getByRole('textbox', { name: 'Type to filter...' }).fill(added)
  const card = page.locator(`uui-card-media[name="${added}"]`)
  await expect(card.locator('img')).toHaveAttribute('src', /before\.png/, { timeout: 30_000 })
})
