/**
 * Story 585: a page sent for translation from its Info tab, its file taken down and the
 * translated one given back on the Translations screen, which opens the workspace it is in.
 */
import { readFile } from 'node:fs/promises'
import { expect, settle, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

test('a page is sent, and its translation taken back for review', async ({ page, diagnostics }) => {
  diagnostics.allowed.push('Tree context is not set', 'repository is missing')
  const name = `Ferries ${crypto.randomUUID().slice(0, 6)}`
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/tree/document-type/root?take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const made = await page.request.post(`${API}/document`, {
    data: {
      documentType: { id: types.items.find((t) => t.name === 'Variant page')?.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: 'en-US', segment: null, value: 'Welcome' }],
      variants: [{ culture: 'en-US', segment: null, name }],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const key = made.headers()['umb-generated-resource'] as string

  await page.goto(`/crombolo/section/content/workspace/document/edit/${key}`)
  await settle(page)
  await page.getByRole('tab', { name: 'Info' }).click()
  const info = page.locator('crombolo-translation-info')
  await expect(info).toContainText('Not translated', { timeout: 20_000 })
  await info.getByRole('button', { name: 'Send for translation' }).click()
  const modal = page.locator('crombolo-translation-send')
  const danish = modal.getByRole('checkbox', { name: 'Danish' })
  // Chosen already where it is the only other language.
  if (!(await danish.isChecked())) await modal.locator('uui-checkbox[label="Danish"]').click()
  await page.screenshot({ path: 'output/translation-send.png' })
  await modal.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(info).toContainText('Sent for translation')
  await page.screenshot({ path: 'output/translation-info.png' })

  await page.goto('/crombolo/section/content/dashboard/translations')
  const screen = page.locator('crombolo-translations')
  await screen.getByRole('button', { name: new RegExp(name) }).click()
  const downloading = page.waitForEvent('download')
  await screen.getByRole('button', { name: 'Download file' }).click()
  const file = await readFile(await (await downloading).path(), 'utf8')
  expect(file).toContain('Welcome')
  await screen.locator('input[type=file]').setInputFiles({
    name: 'translated.xlf',
    mimeType: 'application/xliff+xml',
    buffer: Buffer.from(
      file.replace(/<source[^>]*>([\s\S]*?)<\/source>/g, '$&<target>DA $1</target>'),
    ),
  })
  await expect(screen).toContainText('In review')
  await page.screenshot({ path: 'output/translations.png' })
  await screen.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(page).toHaveURL(/section\/content\/workspaces\?workspace=/)
  await expect(page.getByText(`Translation: ${name}`).first()).toBeVisible()
})
