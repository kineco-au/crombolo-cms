/**
 * Story 846: a media item's History tab. Each version has its picture, one is compared with the
 * current one and restored from the bar at the foot, in a workspace, and one is deleted for good with its file.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  expect,
  goOnInNewWorkspace,
  inMain,
  publishWorkspace,
  settle,
  signIn,
  test,
  workInMain,
} from './fixtures.ts'

const API = '/umbraco/management/api/v1'

test('a replaced picture is compared, restored and deleted for good', async ({ page }) => {
  await signIn(page)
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
  const before = await file('before.png')
  const made = await inMain(
    page,
    async (headers) =>
      await page.request.post(`${API}/media`, {
        headers,
        data: {
          id: key,
          mediaType: { id: image },
          parent: null,
          variants,
          values: before,
        },
      }),
  )
  expect(made.status(), await made.text()).toBe(201)
  const after = await file('after.png')
  const saved = await inMain(
    page,
    async (headers) =>
      await page.request.put(`${API}/media/${key}`, {
        headers,
        data: { variants, values: after },
      }),
  )
  expect(saved.status(), await saved.text()).toBeLessThan(300)

  const address = `/crombolo/section/media/workspace/media/edit/${key}/invariant/view/history`
  await page.goto(address)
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
  await bar
    .getByRole('button', { name: /^Restore/ })
    .last()
    .click()
  // Restored in a workspace, as Main asks; a replaced file is Main's to keep and to delete.
  const workspace = await goOnInNewWorkspace(page)
  await settle(page)
  await expect(versions).toHaveCount(3, { timeout: 30_000 })
  await workInMain(page)
  await page.reload()
  await settle(page)
  await publishWorkspace(page, workspace)
  await page.goto(address)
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

  // The tab takes the place of Umbraco's box on the Info view, and the bar's own button is back.
  await page.goto(`/crombolo/section/media/workspace/media/edit/${key}/invariant/view/info`)
  await expect(page.locator('umb-media-workspace-view-info')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('umb-media-history-workspace-info-app')).toHaveCount(0)
  await expect(bar.getByRole('button', { name: /^Edit in workspace/ })).toBeVisible()
})
