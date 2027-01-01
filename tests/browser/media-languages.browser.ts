/**
 * Story 581: one language for Content, Media and Library, chosen under Site, and media with a
 * file for each language: the choice kept across the three and a reload, unsaved changes asked
 * about, two languages side by side, a language added to an item and taken away again.
 */
import type { Page, Route } from '@playwright/test'
import { expect, settle, signIn, test, type Working, workInWorkspace } from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const another = () => Math.random().toString(36).slice(2, 7)
const id = another()

const picker = (page: Page) => page.getByTestId('language-picker')
const choose = async (page: Page, language: RegExp) => {
  await picker(page).click()
  await page.getByRole('option', { name: language }).click()
}
const nameField = (page: Page) => page.getByTestId('input:entity-name').locator('input')
const save = async (page: Page) => {
  const saved = page.waitForResponse(
    // The save checks what it holds first, at the item's own `/validate`.
    (r) => r.request().method() === 'PUT' && /\/media\/[0-9a-f-]+$/.test(new URL(r.url()).pathname),
  )
  await page.getByTestId('workspace-action:Umb.WorkspaceAction.Media.Save').click()
  expect((await saved).status()).toBeLessThan(300)
}

/** A media type that varies by language, and one item of it, in English alone. */
async function brochure(page: Page, { headers }: Working, named = id): Promise<string> {
  await page.request.post(`${API}/language`, {
    data: {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: 'en-US',
    },
  })
  const search = await page.request.get(
    `${API}/filter/data-type?editorUiAlias=Umb.PropertyEditorUi.UploadField&take=1`,
  )
  const upload = ((await search.json()) as { items: Array<{ id: string }> }).items[0]?.id
  expect(upload).toBeTruthy()
  const [type, group] = [crypto.randomUUID(), crypto.randomUUID()]
  const made = await page.request.post(`${API}/media-type`, {
    headers,
    data: {
      id: type,
      alias: `brochure${named}`,
      name: `Brochure ${named}`,
      description: null,
      icon: 'icon-document',
      allowedAsRoot: true,
      variesByCulture: true,
      variesBySegment: false,
      isElement: false,
      leaveOutWhereMissing: true,
      parent: null,
      collection: null,
      allowedMediaTypes: [],
      compositions: [],
      containers: [{ id: group, parent: null, name: 'File', type: 'Group', sortOrder: 0 }],
      properties: [
        {
          id: crypto.randomUUID(),
          container: { id: group },
          alias: 'umbracoFile',
          name: 'File',
          description: null,
          dataType: { id: upload },
          sortOrder: 0,
          variesByCulture: true,
          variesBySegment: false,
          validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
          appearance: { labelOnTop: false },
        },
      ],
    },
  })
  expect(made.status(), await made.text()).toBe(201)
  const file = crypto.randomUUID()
  await page.request.post(`${API}/temporary-file`, {
    multipart: {
      Id: file,
      File: { name: 'hours.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 en') },
    },
  })
  const key = crypto.randomUUID()
  const item = await page.request.post(`${API}/media`, {
    headers,
    data: {
      id: key,
      parent: null,
      mediaType: { id: type },
      values: [
        { alias: 'umbracoFile', culture: 'en-US', segment: null, value: { temporaryFileId: file } },
      ],
      variants: [{ culture: 'en-US', segment: null, name: `Hours ${named}` }],
    },
  })
  expect(item.status(), await item.text()).toBe(201)
  return key
}

test('one language for Content, Media and Library, and a file for each', async ({ page }) => {
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const key = await brochure(page, workspace)
  await page.goto('/crombolo/section/content/media')
  await settle(page)
  await expect(picker(page)).toContainText('English')

  // Danish in Media is Danish in Content and Library, and after a reload; elsewhere, no choice.
  await choose(page, /Danish/)
  await expect(
    page.locator('crombolo-media-tree-item').filter({ hasText: `(Hours ${id})` }),
  ).toBeVisible()
  await expect(
    page.locator('crombolo-media-card').filter({ hasText: 'Not in Danish' }),
  ).toHaveCount(1)
  for (const place of ['content', 'content/library', 'content/media']) {
    await page.goto(`/crombolo/section/${place}`)
    await expect(picker(page)).toContainText('Danish')
  }
  await page.goto('/crombolo/section/content/structure')
  await expect(picker(page)).toContainText('All languages')
  await expect(picker(page)).toBeDisabled()

  // Opened in the language chosen; the file and name given make it.
  await page.goto(`/crombolo/section/content/media/workspace/media/edit/${key}`)
  await expect(page).toHaveURL(/\/da-DK$/)
  await expect(page.locator('umb-workspace-variant-menu-breadcrumb')).toContainText(`(Hours ${id})`)
  await nameField(page).fill(`Tider ${id}`)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a file' }).click()
  await (await chooser).setFiles({
    name: 'tider.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 da'),
  })
  await expect(page.getByText('tider.pdf')).toBeVisible()
  // Its name, and a way to clear it, are shown while it is still on its way.
  await expect(page.getByRole('button', { name: 'Replace' })).toBeVisible()
  await save(page)
  await expect(
    page.locator('crombolo-media-tree-item').filter({ hasText: `Tider ${id}` }),
  ).toBeVisible()

  // With something unsaved, changing language asks; staying keeps both.
  await page.getByRole('button', { name: 'Clear file' }).click()
  await choose(page, /United States/)
  await page.getByRole('button', { name: 'Stay' }).click()
  await expect(picker(page)).toContainText('Danish')
  await expect(page).toHaveURL(/\/da-DK$/)
  await choose(page, /United States/)
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page).toHaveURL(/\/en-US$/)
  await expect(page.getByText('hours.pdf')).toBeVisible()

  // Side by side, the picker leaves both be; with one closed it says the other's language.
  await page.getByRole('button', { name: 'Languages' }).click()
  await expect(page.locator('crombolo-media-variant-selector')).toContainText('Has a file')
  await page.getByRole('button', { name: /Open in split view: Danish/ }).click()
  await expect(page).toHaveURL(/en-US_&_da-DK$/)
  await page.locator('#variant-close').first().click()
  await expect(page).toHaveURL(/\/da-DK$/)
  await expect(picker(page)).toContainText('Danish')

  // A link in a language opens in it, the picker agreeing; a name cleared takes Danish away.
  await page.goto(`/crombolo/section/content/media/workspace/media/edit/${key}/en-US`)
  await expect(picker(page)).toContainText('English')
  await page.goto(`/crombolo/section/content/media/workspace/media/edit/${key}/da-DK`)
  await expect(nameField(page)).toHaveValue(`Tider ${id}`)
  await nameField(page).fill('')
  await save(page)
  const left = (await (
    await page.request.get(`${API}/media/${key}`, { headers: workspace.headers })
  ).json()) as {
    variants: Array<{ culture: string }>
  }
  expect(left.variants.map((variant) => variant.culture)).toEqual(['en-US'])
})

/** Holds what a file chosen on the page is sent with until it is let go, in the way given. */
async function holdUploads(page: Page) {
  let letGo = (_: (route: Route) => Promise<void>) => {}
  const how = new Promise<(route: Route) => Promise<void>>((resolve) => {
    letGo = resolve
  })
  let asked = () => {}
  const begun = new Promise<void>((resolve) => {
    asked = resolve
  })
  await page.route(/\/temporary-file$/, async (route) => {
    asked()
    await (await how)(route)
  })
  return { begun, letGo }
}

/** Danish of an item in English alone: a name and a file, and Save pressed before the file is there. */
async function savedEarly(page: Page, headers: Record<string, string>, key: string) {
  const uploads = await holdUploads(page)
  const saves: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().endsWith(`/media/${key}`))
      saves.push(request.url())
  })
  await page.goto(`/crombolo/section/content/media/workspace/media/edit/${key}/da-DK`)
  await settle(page)
  await nameField(page).fill(`Tider ${key.slice(0, 5)}`)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a file' }).click()
  await (await chooser).setFiles({
    name: 'tider.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 da'),
  })
  await uploads.begun
  const button = page.getByTestId('workspace-action:Umb.WorkspaceAction.Media.Save')
  await button.click()
  // Pressed again while it waits, which makes no second save.
  await button.click({ force: true })
  await page.waitForTimeout(1500)
  const early = saves.length
  return {
    early,
    saves,
    letGo: uploads.letGo,
    danish: async () => {
      const item = (await (await page.request.get(`${API}/media/${key}`, { headers })).json()) as {
        values: Array<{ culture: string; value: { src: string } }>
        variants: Array<{ culture: string }>
      }
      return {
        there: item.variants.some(({ culture }) => culture === 'da-DK'),
        file: item.values.find(({ culture }) => culture === 'da-DK')?.value.src,
      }
    },
  }
}

test('Save pressed while a file is on its way waits for it, and saves once (story 1355)', async ({
  page,
}) => {
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const key = await brochure(page, workspace, another())
  const { early, saves, letGo, danish } = await savedEarly(page, workspace.headers, key)
  expect(early).toBe(0)
  letGo((route) => route.continue())
  await expect.poll(async () => (await danish()).file).toMatch(/\/tider\.pdf$/)
  await expect(page.getByRole('button', { name: 'Replace' })).toBeVisible()
  expect(saves).toHaveLength(1)
})

test('Save pressed while a file is on its way goes on without it where it fails (story 1355)', async ({
  page,
  diagnostics,
}) => {
  diagnostics.allowed.push('/temporary-file')
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const key = await brochure(page, workspace, another())
  const { early, saves, letGo, danish } = await savedEarly(page, workspace.headers, key)
  expect(early).toBe(0)
  letGo((route) => route.fulfill({ status: 500, json: { title: 'No room', status: 500 } }))
  await expect.poll(async () => (await danish()).there).toBe(true)
  expect(await danish()).toEqual({ there: true, file: undefined })
  // What the upload says of it, and still does once the rest is saved.
  await expect(page.getByText('An error occurred')).toBeVisible()
  expect(saves).toHaveLength(1)
})

test('an item left while Save waits for its file is not saved (story 1355)', async ({
  page,
  diagnostics,
}) => {
  // The upload is stopped as its field goes.
  diagnostics.allowed.push('/temporary-file')
  await signIn(page)
  const workspace = await workInWorkspace(page)
  const key = await brochure(page, workspace, another())
  const { saves, letGo, danish } = await savedEarly(page, workspace.headers, key)
  await page.getByRole('link', { name: 'Library' }).click()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page).toHaveURL(/\/content\/library/)
  letGo((route) => route.continue())
  await page.waitForTimeout(1000)
  expect(saves).toHaveLength(0)
  expect((await danish()).there).toBe(false)
})
