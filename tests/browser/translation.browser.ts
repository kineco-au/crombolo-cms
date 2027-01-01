/**
 * Story 585: a page sent for translation from its Info tab, through New translation job (story
 * 600), its file taken down and the translated one given back on the Translations screen, whose
 * In review opens the workspace it is in.
 */
import { readFile } from 'node:fs/promises'
import { expect, settle, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/umbraco/management/api/v1'
const CROMBOLO = '/crombolo/crombolo/api'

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
  await info.getByRole('button', { name: 'New translation job' }).click()
  const view = page.locator('crombolo-translation-new-job')
  await expect(view.getByRole('heading', { name: 'New translation job' })).toBeVisible()
  const danish = view.getByRole('checkbox', { name: 'Danish' })
  // Chosen already where it is the only other language.
  if (!(await danish.isChecked())) await view.locator('uui-checkbox[label="Danish"]').click()
  await page.screenshot({ path: 'output/translation-send.png' })
  await view.getByRole('button', { name: 'Send', exact: true }).click()

  // Send goes to the list, with the job made open.
  await expect(page).toHaveURL(/dashboard\/translations\?job=/)
  const jobUrl = page.url()
  const screen = page.locator('crombolo-translations')
  await expect(screen).toContainText(name)
  // Story 1003: the page is previewed from the job, in a tab of its own.
  const opening = page.waitForEvent('popup')
  await screen.getByRole('button', { name: `Preview: ${name}` }).click()
  const preview = await opening
  await expect(preview.locator('body')).toContainText('Welcome')
  await preview.close()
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
  const row = screen.locator('.job', { hasText: name })
  const inReview = row.getByRole('button', { name: 'In review', exact: true })
  await expect(inReview).toBeVisible()
  await page.screenshot({ path: 'output/translations.png' })
  await inReview.click()
  await expect(page).toHaveURL(/section\/content\/workspaces\?workspace=/)
  // Its page, not the list beside it, which shows ten at a time.
  await expect(
    page.locator('crombolo-workspaces-page').getByRole('textbox', { name: 'Name', exact: true }),
  ).toHaveValue(`Translation: ${name}, Danish`)

  // Left in review it would wait in everyone's Inbox for the rest of the suite.
  const job = new URL(jobUrl).searchParams.get('job')
  const workspace = new URL(page.url()).searchParams.get('workspace')
  const discarded = await page.request.delete(`${CROMBOLO}/workspaces/${workspace}`)
  expect(discarded.status(), await discarded.text()).toBe(204)
  const cancelled = await page.request.post(`${CROMBOLO}/translation/jobs/${job}/cancel`)
  expect(cancelled.status(), await cancelled.text()).toBe(200)
})
