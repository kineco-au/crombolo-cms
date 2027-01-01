/**
 * Story 582: a part of the preview clicked opens its field in Page tools, in a block and by the
 * keyboard; what is saved is drawn again; and a part another page holds is offered before it is
 * opened, once what is unsaved is let go of. In a narrow window the bar keeps Page tools and folds the rest.
 */
import { BLOCK_ONLY_ELEMENT_TYPE, expect, signIn, test } from './fixtures.ts'

test.use({ setUpPublished: true })

const API = '/crombolo/management/api/v1'
const PLUGIN = '/crombolo/crombolo/api'

const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 7)}`

test('a click on a part of the preview opens the field it came from', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn(page)
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const typeOf = (name: string) => types.items.find((type) => type.name === name)?.id
  const value = (alias: string, value: unknown) => ({ alias, culture: null, segment: null, value })
  const made = async (path: string, data: object) => {
    const response = await page.request.post(`${API}/${path}`, { data })
    expect(response.status(), await response.text()).toBe(201)
    return response.headers()['umb-generated-resource'] as string
  }
  const publish = async (path: string) => {
    const response = await page.request.put(`${API}/${path}/publish`, {
      data: { publishSchedules: [{ culture: null }] },
    })
    expect(response.status(), await response.text()).toBe(200)
  }
  const [name, aside] = [unique('Bakery'), unique('Hours')]

  // Another page, whose title the first one shows.
  const other = await made('document', {
    documentType: { id: typeOf('Home Page') },
    template: null,
    parent: null,
    values: [value('title', `${aside} from eight`)],
    variants: [{ culture: null, segment: null, name: aside }],
  })
  await publish(`document/${other}`)
  const block = crypto.randomUUID()
  const key = await made('document', {
    documentType: { id: typeOf('Aliased blocks page') },
    template: null,
    parent: null,
    values: [
      value('blocks', {
        layout: { 'Umbraco.BlockList': [{ contentKey: block }] },
        contentData: [
          {
            key: block,
            contentTypeKey: BLOCK_ONLY_ELEMENT_TYPE,
            values: [{ ...value('text', 'Rye'), editorAlias: 'Umbraco.TextBox' }],
          },
        ],
        settingsData: [],
        expose: [{ contentKey: block, culture: null, segment: null }],
      }),
    ],
    variants: [{ culture: null, segment: null, name }],
  })

  // How they are drawn, in a workspace, away from Main's.
  const opened = await page.request.post(`${PLUGIN}/workspaces`, {
    data: { name: unique('Loaves') },
  })
  expect(opened.ok()).toBe(true)
  const workspace = (await opened.json()) as { key: string; name: string }
  const inside = { 'crombolo-workspace': workspace.key }
  await page.evaluate(
    (chosen) => sessionStorage.setItem('crombolo.workspace', JSON.stringify(chosen)),
    { key: workspace.key, name: workspace.name },
  )
  for (const [file, content] of [
    [
      'aliasedBlocksPage.tsx',
      `import { Blocks } from '@crombolo/crombolo'
export default ({ model, nav }) => (
  <html lang="en"><body>
    <main><Blocks items={model.value('blocks')} /></main>
    <aside>{nav.byKey('${other}')?.text('title')}</aside>
    <a href="#top">To the top</a>
  </body></html>
)
`,
    ],
    ['blockOnly.tsx', "export default ({ content }) => <h2>{content.text('text')}</h2>\n"],
  ] as const) {
    const written = await page.request.post(`${API}/partial-view`, {
      headers: inside,
      data: { name: file, parent: { path: '/content-types' }, content },
    })
    expect(written.status(), await written.text()).toBeLessThan(300)
  }

  const entered = await page.request.get(`${API}/document/${key}/preview-url`, { headers: inside })
  expect(entered.status()).toBe(200)
  await page.goto(`/crombolo/preview?id=${key}`)
  const frame = page.frameLocator('umb-preview iframe')
  const loaf = frame.getByRole('heading', { level: 2 })
  await expect(loaf).toHaveText('Rye', { timeout: 30_000 })
  const tools = page.getByRole('switch', { name: 'Page tools' })
  await expect(tools).toHaveAttribute('aria-checked', 'false', { timeout: 20_000 })
  await tools.click()

  // Opened on the page's own editor, picking.
  const panel = page.getByRole('region', { name: 'Page tools' })
  await expect(panel.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true')
  const pick = panel.getByRole('button', { name: 'Pick from page' })
  await expect(pick).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 })
  const editor = panel.frameLocator('iframe[title="Edit"]')
  await expect(panel.getByRole('navigation')).toContainText(name, { timeout: 30_000 })

  /** A click at the middle of a part, on whatever Page tools have over the page. */
  const click = async (part: typeof loaf) => {
    const box = await part.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.click((box?.x ?? 0) + 12, (box?.y ?? 0) + (box?.height ?? 0) / 2)
  }
  await click(loaf)
  const words = editor.locator('crombolo-page-editor-block').getByRole('textbox')
  await expect(words).toHaveValue('Rye', { timeout: 20_000 })
  await expect(panel.getByRole('navigation')).toContainText(new RegExp(`${name}.*Blocks`))

  // Saved with the page's own button, the preview says it, and the field stays open.
  await words.fill('Sourdough')
  await editor
    .getByTestId('workspace-action:Crombolo.WorkspaceAction.Document.SaveInWorkspace')
    .click()
  await expect(loaf).toHaveText('Sourdough', { timeout: 20_000 })
  await expect(words).toHaveValue('Sourdough')

  // What another page holds is offered; opening it asks about what is unsaved.
  await words.fill('Unsaved')
  await click(frame.locator('aside'))
  const go = panel.getByRole('button', { name: `Edit ${aside}` })
  await go.click()
  await editor.getByRole('button', { name: 'Stay' }).click()
  await expect(words).toHaveValue('Unsaved')
  await click(frame.locator('aside'))
  await go.click()
  await editor.getByRole('button', { name: 'Discard changes' }).click()
  await expect(panel.getByRole('navigation')).toContainText(aside, { timeout: 20_000 })
  const title = editor.getByRole('textbox', { name: 'Title' }).first()
  await expect(title).toHaveValue(`${aside} from eight`)
  await expect(title).toBeFocused()

  // By the keyboard: to the first part, in the block, and opened.
  await frame.locator('body').evaluate((body) => {
    body.tabIndex = -1
    body.focus()
  })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('navigation')).toContainText('Blocks', { timeout: 20_000 })

  // Off, the page's own links work, and a click opens nothing.
  await pick.click()
  await expect(pick).toHaveAttribute('aria-pressed', 'false')
  await click(frame.getByRole('link', { name: 'To the top' }))
  await expect(pick).toHaveAttribute('aria-pressed', 'false')

  // On a phone the panel is beneath the page, and the bar holds Page tools and the rest behind More.
  const bar = page.locator('umb-preview #menu')
  const more = bar.getByRole('button', { name: 'More', exact: true })
  const leave = bar.getByRole('button', { name: 'Exit' })
  await expect(more).toHaveCount(0)
  await expect(leave).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(more).toBeVisible()
  await expect(tools).toBeInViewport({ ratio: 1 })
  await expect(more).toBeInViewport({ ratio: 1 })
  await expect(leave).toBeHidden()
  await expect.poll(async () => (await panel.boundingBox())?.width).toBe(390)
  await expect
    .poll(async () => (await page.locator('umb-preview iframe').boundingBox())?.width)
    .toBe(390)
  await more.focus()
  await more.press('Enter')
  await expect(leave).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(leave).toBeHidden()
  await expect(more).toBeFocused()
  await more.click()
  await expect(leave).toBeVisible()
  await page.mouse.click(60, 200)
  await expect(leave).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(more).toHaveCount(0)
  await expect(leave).toBeVisible()

  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(tools).toHaveAttribute('aria-checked', 'false')
  await expect(panel).toHaveCount(0)
})
