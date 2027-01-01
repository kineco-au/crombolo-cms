/**
 * Story 1337: a field sent in a group or tab its type doesn't have is refused, and nothing a person
 * does on a type's own screen sends one.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, signIn, test, workInWorkspace } from './fixtures.ts'

const API = '/umbraco/management/api/v1'
const TEXTSTRING = '0cc0eba1-9960-42c9-bf9b-60e150b429ae'

const KINDS = {
  page: { path: 'document-type', ref: 'documentType', allowed: 'allowedDocumentTypes' },
  media: { path: 'media-type', ref: 'mediaType', allowed: 'allowedMediaTypes' },
} as const

interface Group {
  id: string
  name: string
  type: string
  parent: { id: string } | null
}
interface Type {
  containers: Group[]
  properties: Array<{ name: string; container: { id: string } | null }>
}

const container = (name: string, parent?: string) => ({
  id: crypto.randomUUID(),
  name,
  type: parent ? 'Group' : 'Tab',
  parent: parent ? { id: parent } : null,
  sortOrder: 0,
})
const field = (name: string, at: string) => ({
  id: crypto.randomUUID(),
  container: { id: at },
  sortOrder: 0,
  alias: name.toLowerCase(),
  name,
  description: null,
  dataType: { id: TEXTSTRING },
  variesByCulture: false,
  variesBySegment: false,
  validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
  appearance: { labelOnTop: false },
})

const groupOf = (page: Page, name: string) =>
  page.locator(`umb-content-type-design-editor-group[data-mark="group:${name}"]`)
const fieldOf = (page: Page, name: string) =>
  page.locator(`umb-content-type-design-editor-property[data-mark="property-type:${name}"]`)
const tabOf = (page: Page, name: string) => page.locator(`uui-tab[data-mark="tab:${name}"]`)

/** Drags by hand, over each place in turn, as the screen's own dragging is the browser's. */
async function drag(page: Page, what: Locator, ...over: Locator[]) {
  await what.hover()
  await page.mouse.down()
  for (const place of over) {
    await expect(place).toBeVisible()
    const box = await place.boundingBox()
    if (!box) throw new Error('not drawn')
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(x - 4, y - 4, { steps: 8 })
    await page.mouse.move(x, y, { steps: 4 })
    await page.waitForTimeout(400)
  }
  await page.mouse.up()
}

for (const [kind, of] of Object.entries(KINDS))
  test(`a ${kind} type's groups, tabs and fields are changed on its screen, and every save is taken`, async ({
    page,
  }) => {
    test.setTimeout(180_000)
    page.setDefaultTimeout(20_000)
    // Every group in view, as a drag goes where the mouse does.
    await page.setViewportSize({ width: 1280, height: 1600 })
    await signIn(page)
    const { headers } = await workInWorkspace(page)
    const make = async (name: string, more: object) => {
      const made = await page.request.post(`${API}/${of.path}`, {
        headers,
        data: {
          id: crypto.randomUUID(),
          alias: `${kind}${name}${Math.random().toString(36).slice(2, 7)}`,
          name,
          description: null,
          icon: 'icon-document',
          allowedAsRoot: true,
          variesByCulture: false,
          variesBySegment: false,
          isElement: false,
          compositions: [],
          [of.allowed]: [],
          parent: null,
          ...more,
        },
      })
      expect(made.status(), await made.text()).toBe(201)
      return made.headers()['umb-generated-resource'] as string
    }
    const [theirs, one, two] = [container('One'), container('One'), container('Two')]
    const [shared, inner, other] = [
      container('Shared', theirs.id),
      container('Inner', one.id),
      container('Other', two.id),
    ]
    const part = await make('Part', {
      containers: [theirs, shared],
      properties: [field('Lent', shared.id)],
    })
    const key = await make('Whole', {
      containers: [one, two, inner, other],
      properties: [field('Extra', inner.id), field('Second', other.id)],
      compositions: [{ [of.ref]: { id: part }, compositionType: 'Composition' }],
    })
    /** Each field by the group or tab it is in, and each group by its tab. */
    const stands = async () => {
      const type = (await (
        await page.request.get(`${API}/${of.path}/${key}`, { headers })
      ).json()) as Type
      const named = (id?: string) => type.containers.find((c) => c.id === id)?.name ?? null
      return {
        fields: Object.fromEntries(type.properties.map((p) => [p.name, named(p.container?.id)])),
        groups: Object.fromEntries(
          type.containers
            .filter((c) => c.type === 'Group')
            .map((c) => [c.name, named(c.parent?.id)]),
        ),
      }
    }
    const saved = async () => {
      const sent = page.waitForResponse(
        (r) => r.request().method() === 'PUT' && r.url().includes(`/${of.path}/${key}`),
      )
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      const answer = await sent
      expect(answer.status(), answer.request().postData() ?? '').toBe(200)
      return stands()
    }
    const open = async () => {
      await page.goto(
        `/crombolo/section/content/structure/workspace/${of.path}/edit/${key}/view/design`,
      )
      await expect(groupOf(page, 'Inner')).toBeVisible()
    }
    const addField = async (place: Locator, name: string) => {
      await place.getByRole('link', { name: 'Add property' }).click()
      const settings = page.locator('umb-property-type-workspace-editor')
      await settings.locator('umb-input-with-alias').getByRole('textbox').first().fill(name)
      await settings.locator('umb-data-type-flow-input').click()
      await page.getByPlaceholder('Type to filter...').last().fill('Textstring')
      await page.getByRole('button', { name: 'Textstring', exact: true }).last().click()
      await settings.getByRole('button', { name: 'Submit' }).click()
      await expect(settings).toHaveCount(0)
    }

    await open()
    await test.step('a field in a composition’s group', async () => {
      await addField(groupOf(page, 'Shared'), 'Beside')
      expect((await saved()).fields).toEqual({ Extra: 'Inner', Second: 'Other', Beside: 'Shared' })
    })
    await test.step('a new group and a field in it', async () => {
      await page.getByRole('button', { name: 'Add group' }).click()
      const name = page.getByPlaceholder('Enter a name...').last()
      await name.fill('New')
      await name.press('Tab')
      await addField(groupOf(page, 'New'), 'Fresh')
      expect(await saved()).toMatchObject({ fields: { Fresh: 'New' }, groups: { New: 'One' } })
    })
    await test.step('a field dragged to another group, and one to a group of another tab', async () => {
      await page.getByRole('button', { name: 'Reorder' }).click()
      await drag(page, fieldOf(page, 'Fresh'), fieldOf(page, 'Extra'))
      await drag(page, fieldOf(page, 'Extra'), tabOf(page, 'Two'), fieldOf(page, 'Second'))
      expect((await saved()).fields).toMatchObject({ Fresh: 'Inner', Extra: 'Other' })
    })
    await test.step('a group dragged to another tab', async () => {
      await tabOf(page, 'One').click()
      await drag(
        page,
        groupOf(page, 'Inner').locator('.drag-handle uui-icon'),
        tabOf(page, 'Two'),
        groupOf(page, 'Other').locator('.drag-handle'),
      )
      expect(await saved()).toMatchObject({ fields: { Fresh: 'Inner' }, groups: { Inner: 'Two' } })
    })
    await test.step('a tab deleted, with what is in it', async () => {
      await page.getByRole('button', { name: /^(I am )?done/i }).click()
      await tabOf(page, 'Two').click()
      await tabOf(page, 'Two').getByRole('button', { name: 'Remove' }).click()
      await page.locator('umb-confirm-modal').getByRole('button', { name: 'Delete' }).click()
      expect((await saved()).fields).toEqual({ Beside: 'Shared' })
    })
  })
