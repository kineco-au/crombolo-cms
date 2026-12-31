/**
 * Stories 630 and 277: a data type of each editor Umbraco 19 changed or added opens in the
 * back office with its settings, and saving it changes nothing.
 */
import { expect, signIn, test, workInWorkspace } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

const CASES: ReadonlyArray<[name: string, editor: string, ui: string, Record<string, unknown>]> = [
  ['Number', 'Integer', 'Integer', { validationRange: { min: 2, max: 9 }, step: 1 }],
  ['Decimal', 'Decimal', 'Decimal', { validationRange: { min: 0.5, max: 2.5 }, step: 0.5 }],
  ['Slider', 'Slider', 'Slider', { validationRange: { min: 0, max: 50 }, step: 5 }],
  ['Range', 'Slider.Range', 'Slider.Range', { validationRange: { min: 10, max: 90 }, step: 10 }],
  ['Texts', 'MultipleTextstring', 'MultipleTextString', { validationLimit: { min: 1, max: 4 } }],
  ['Link', 'UrlPicker.Single', 'UrlPicker.Single', {}],
  ['Links', 'MultiUrlPicker', 'MultiUrlPicker', { validationLimit: { min: 1, max: 3 } }],
  ['One of', 'DropDown.Single', 'Dropdown.Single', { items: ['Red', 'Blue'] }],
  ['Some of', 'DropDown.Flexible', 'Dropdown', { multiple: true, items: ['Red', 'Blue'] }],
  ['Image', 'MediaPicker.Single', 'MediaPicker.Single', {}],
  ['Images', 'MediaPicker3', 'MediaPicker', { validationLimit: { min: 0, max: 4 } }],
  ['Pages', 'DocumentPicker.Multiple', 'DocumentPicker.Multiple', { validationLimit: { max: 4 } }],
  ['Members', 'MemberPicker.Multiple', 'MemberPicker.Multiple', { validationLimit: { max: 4 } }],
  ['Count', 'Label.Integer', 'Label.Integer', {}],
  ['When', 'Label.DateTime', 'Label.DateTime', {}],
]

interface DataType {
  editorAlias: string
  editorUiAlias: string
  values: { alias: string; value: unknown }[]
}

test('each data type Umbraco 19 changed opens and saves as it was', async ({ page }) => {
  test.setTimeout(240_000)
  await signIn(page)
  const { headers } = await workInWorkspace(page)
  for (const [name, editor, ui, settings] of CASES) {
    const id = crypto.randomUUID()
    const made = await page.request.post(`${API}/data-type`, {
      headers,
      data: {
        id,
        name: `630 ${name}`,
        parent: null,
        editorAlias: `Umbraco.${editor}`,
        editorUiAlias: `Umb.PropertyEditorUi.${ui}`,
        values: Object.entries(settings).map(([alias, value]) => ({ alias, value })),
      },
    })
    expect(made.status(), `${name}: ${await made.text()}`).toBe(201)
    const read = async () => {
      const type = (await (
        await page.request.get(`${API}/data-type/${id}`, { headers })
      ).json()) as DataType
      return {
        editor: type.editorAlias,
        ui: type.editorUiAlias,
        settings: Object.fromEntries(type.values.map((v) => [v.alias, v.value])),
      }
    }
    const before = await read()
    expect(before, name).toMatchObject({
      editor: `Umbraco.${editor}`,
      ui: `Umb.PropertyEditorUi.${ui}`,
      settings,
    })

    await page.goto(`/crombolo/section/content/structure/workspace/data-type/edit/${id}`)
    await page
      .locator('umb-workspace-editor uui-tab')
      .filter({ hasText: /^\s*Details\s*$/ })
      .click()
    await expect(
      page.locator('umb-data-type-details-workspace-property-editor-picker'),
    ).toBeVisible()
    if (Object.keys(settings).length > 0)
      await expect(page.locator('umb-property-editor-config umb-property').first()).toBeVisible()
    await expect(page.getByText(/could not be found/i)).toHaveCount(0)
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && response.url().includes(`/data-type/${id}`),
    )
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    expect((await saved).status(), name).toBe(200)
    expect(await read(), name).toEqual(before)
    // An open page asks again for a type that is deleted.
    await page.goto('about:blank')
    expect((await page.request.delete(`${API}/data-type/${id}`, { headers })).status()).toBe(200)
  }
})
