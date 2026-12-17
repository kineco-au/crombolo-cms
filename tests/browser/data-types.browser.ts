/**
 * Story 630: a data type kept as Umbraco 19 has it opens in 18.2's back office with its
 * editor and settings, and saving it changes nothing. Story 277 removes the translation.
 */
import { expect, signIn, test } from './fixtures.ts'

const API = '/umbraco/management/api/v1'

const CASES: ReadonlyArray<[name: string, editor: string, ui: string, Record<string, unknown>]> = [
  ['Number', 'Integer', 'Integer', { min: 2, max: 9, step: 1 }],
  ['Decimal', 'Decimal', 'Decimal', { min: 0.5, max: 2.5, step: 0.5 }],
  ['Slider', 'Slider', 'Slider', { enableRange: false, minVal: 0, maxVal: 50, step: 5 }],
  ['Range', 'Slider', 'Slider', { enableRange: true, minVal: 10, maxVal: 90, step: 10 }],
  ['Texts', 'MultipleTextstring', 'MultipleTextString', { min: 1, max: 4 }],
  ['Link', 'MultiUrlPicker', 'MultiUrlPicker', { minNumber: 0, maxNumber: 1 }],
  ['Links', 'MultiUrlPicker', 'MultiUrlPicker', { minNumber: 1, maxNumber: 3 }],
  ['One of', 'DropDown.Flexible', 'Dropdown', { multiple: false, items: ['Red', 'Blue'] }],
  ['Some of', 'DropDown.Flexible', 'Dropdown', { multiple: true, items: ['Red', 'Blue'] }],
  ['Image', 'MediaPicker3', 'MediaPicker', { multiple: false }],
  ['Images', 'MediaPicker3', 'MediaPicker', { multiple: true }],
  ['Count', 'Label', 'Label', { umbracoDataValueType: 'INT' }],
  ['When', 'Label', 'Label', { umbracoDataValueType: 'DATETIME' }],
]

interface DataType {
  editorAlias: string
  editorUiAlias: string
  values: { alias: string; value: unknown }[]
}

test('each data type Umbraco 19 changed opens and saves as it was', async ({ page }) => {
  test.setTimeout(240_000)
  await signIn(page)
  for (const [name, editor, ui, settings] of CASES) {
    const id = crypto.randomUUID()
    const made = await page.request.post(`${API}/data-type`, {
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
      const type = (await (await page.request.get(`${API}/data-type/${id}`)).json()) as DataType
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
    expect((await page.request.delete(`${API}/data-type/${id}`)).status()).toBe(200)
  }
})
