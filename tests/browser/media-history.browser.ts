/**
 * Story 846: a media item's History tab. Each version has its picture, one is compared with the
 * current one and restored from the bar at the foot, and one is deleted for good with its file.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, signIn, test, workInWorkspace } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

test('a replaced picture is compared, restored and deleted for good', async ({ page }) => {
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  const types = (await (await page.request.get(`${API}/tree/media-type/root?take=100`)).json()) as {
    items: Array<{ id: string; name: string }>
  }
  const image = types.items.find((t) => t.name === 'Image')?.id
  const key = crypto.randomUUID()
  const variants = [{ culture: null, segment: null, name: `History ${key.slice(0, 5)}` }]
  const file = async (name: string) => {
    const id = crypto.randomUUID()
    const upload = await page.request.post(`${API}/temporary-file`, {
      multipart: {
        Id: id,
        File: {
          name,
          mimeType: 'image/png',
          buffer: readFileSync(join(process.cwd(), 'tests/fixtures/pixel.png')),
        },
      },
    })
    expect(upload.status()).toBe(201)
    return [
      {
        alias: 'umbracoFile',
        culture: null,
        segment: null,
        value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
      },
    ]
  }
  const made = await page.request.post(`${API}/media`, {
    headers,
    data: {
      id: key,
      mediaType: { id: image },
      parent: null,
      variants,
      values: await file('before.png'),
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const saved = await page.request.put(`${API}/media/${key}`, {
    headers,
    data: { variants, values: await file('after.png') },
  })
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  await page.goto(`/crombolo/section/media/workspace/media/edit/${key}/invariant/view/history`)
  const tab = page.locator('crombolo-media-history-tab')
  const versions = tab.getByRole('region', { name: 'Versions' }).locator('button.version')
  await expect(versions).toHaveCount(2, { timeout: 30_000 })
  await expect(versions.first()).toContainText('Current')
  await expect(versions.locator('img')).toHaveCount(2)

  const compare = tab.getByRole('region', { name: 'Compare' })
  await expect(compare.getByRole('row', { name: /^File/ })).toContainText('before.png')
  await expect(compare.getByRole('row', { name: /^File/ })).toContainText('after.png')

  const bar = page.locator('umb-workspace-footer')
  await expect(bar.getByRole('button', { name: /^Save/ })).toHaveCount(0)
  await bar.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(versions).toHaveCount(3)
  await expect(versions.first()).toContainText('Current')

  // The one chosen now is the version that had after.png, whose file nothing else has.
  await expect(compare.getByRole('row', { name: /^File/ })).toContainText('after.png')
  await compare.getByRole('button', { name: 'Delete this version' }).click()
  const dialog = page.locator('dialog.crombolo-media-version-dialog')
  await expect(dialog).toContainText('after.png is deleted for good.')
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(versions).toHaveCount(2)

  // The tab takes the place of Umbraco's box on the Info view, and Save is back in the bar.
  await page.goto(`/crombolo/section/media/workspace/media/edit/${key}/invariant/view/info`)
  await expect(page.locator('umb-media-workspace-view-info')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('umb-media-history-workspace-info-app')).toHaveCount(0)
  await expect(bar.getByRole('button', { name: /^Save/ }).first()).toBeVisible()
})
