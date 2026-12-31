/**
 * Story 1114: each kind of thing a workspace can hold, opened in Main: its values, and nothing to
 * type in. And what Main's tree does to a page asks first where it is to be done.
 */
import type { Page } from '@playwright/test'
import {
  editInWorkspace,
  expect,
  inMain,
  mainAsks,
  modalButton,
  openAction,
  settle,
  showInTree,
  signIn,
  test,
} from './fixtures.ts'

const API = '/crombolo/management/api/v1'
const CONTENT = '/crombolo/section/content'
const NOISE = ['provideAt is not a function', 'Tree context is not set', 'repository is missing']
const FOLDER = 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d'
const QUOTE = '3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3'
const QUOTE_PICKER = '6e1b4f88-5a2c-4d73-8e90-b3c1a7d5e920'

/** What can be typed in, in the main area: a box to search or filter with is not of the item. */
const openToTyping = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    const typed = /^(text|number|email|url|tel|date|time|datetime-local|file)$/
    const walk = (root: Element | ShadowRoot) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.localName === 'umb-code-editor') {
          const { editor } = el as unknown as {
            editor?: { monacoEditor?: { getRawOptions(): { readOnly?: boolean } } }
          }
          if (!editor?.monacoEditor?.getRawOptions().readOnly) found.push('the code')
          continue
        }
        // An editor with no read-only state of its own is under the client's cover.
        if (el.localName === 'umb-property' && el.shadowRoot?.querySelector('#overlay')) continue
        const field = el as HTMLInputElement
        const isField =
          el.localName === 'textarea' ||
          (el.localName === 'input' && typed.test(field.type)) ||
          el.getAttribute('contenteditable') === 'true'
        const says = `${field.getAttribute('aria-label') ?? ''} ${field.placeholder ?? ''}`
        if (
          isField &&
          !field.disabled &&
          !field.readOnly &&
          field.checkVisibility() &&
          !/find|filter|search/i.test(says)
        )
          found.push(`${el.localName} ${says}`.trim())
        if (el.shadowRoot) walk(el.shadowRoot)
      }
    }
    const main = (root: Document | ShadowRoot): Element | undefined => {
      for (const el of root.querySelectorAll('*')) {
        if (el.localName === 'umb-section-main') return el
        const inside = el.shadowRoot && main(el.shadowRoot)
        if (inside) return inside
      }
      return undefined
    }
    const area = main(document)
    if (!area) return ['no main area']
    walk(area)
    if (area.shadowRoot) walk(area.shadowRoot)
    return found
  })

/** What a key changes in the fields the client only covers, each focused in turn (story 1167). */
const typedUnderCover = async (page: Page) => {
  const at = (index: number, act: 'focus' | 'read') =>
    page.evaluate(
      ([index, act]) => {
        const fields: Array<HTMLInputElement | HTMLElement> = []
        const walk = (root: Element | ShadowRoot, covered: boolean) => {
          for (const el of root.querySelectorAll('*')) {
            const under =
              covered ||
              (el.localName === 'umb-property' && !!el.shadowRoot?.querySelector('#overlay'))
            const field = el as HTMLInputElement
            if (
              under &&
              (el.localName === 'textarea' ||
                (el.localName === 'input' && field.type !== 'hidden') ||
                el.getAttribute('contenteditable') === 'true') &&
              !field.disabled &&
              field.checkVisibility()
            )
              fields.push(field)
            if (el.shadowRoot) walk(el.shadowRoot, under)
          }
        }
        walk(document.body, false)
        const field = fields[index as number]
        if (!field) return undefined
        if (act === 'focus') field.focus()
        return 'value' in field
          ? `${(field as HTMLInputElement).value} ${(field as HTMLInputElement).checked}`
          : (field.textContent ?? '')
      },
      [index, act] as const,
    )
  const changed: string[] = []
  let tried = 0
  for (; ; tried++) {
    const before = await at(tried, 'focus')
    if (before === undefined) break
    for (const key of ['7', 'ArrowUp', 'Space']) await page.keyboard.press(key)
    const after = await at(tried, 'read')
    if (after !== before) changed.push(`${before} is ${after}`)
  }
  return { tried, changed }
}

const file = (path: string) => encodeURIComponent(path).replaceAll('.', '%25dot%25')

test('each kind opens in Main with nothing to type in', async ({ page, diagnostics }) => {
  test.setTimeout(180_000)
  diagnostics.allowed.push(...NOISE)
  await signIn(page)
  const word = `ro${Math.random().toString(36).slice(2, 7)}`
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const home = types.items.find((t) => t.name === 'Home Page')?.id as string
  const { defaultTemplate } = (await (
    await page.request.get(`${API}/document-type/${home}`)
  ).json()) as { defaultTemplate: { id: string } }
  const mediaTypes = (await (
    await page.request.get(`${API}/tree/media-type/root?take=100&foldersOnly=false`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const variants = [{ culture: null, segment: null, name: word }]
  const text = (alias: string) => [{ alias, culture: null, segment: null, value: 'Before' }]
  const keys = await inMain(page, async (headers) => {
    const make = async (kind: string, data: object) => {
      const made = await page.request.post(`${API}/${kind}`, { headers, data })
      expect(made.status(), `${kind}: ${await made.text()}`).toBe(201)
      return made.headers()['umb-generated-resource'] as string
    }
    await make('stylesheet', { name: `${word}.css`, parent: null, content: 'p {}\n' })
    await make('script', { name: `${word}.js`, parent: null, content: '// nothing\n' })
    const code = async (folder: string, content: string) =>
      await make('partial-view', { name: `${word}.ts`, parent: { path: folder }, content })
    await code('/shared', 'export const nothing = 0\n')
    await code(
      '/routes',
      `import { ok, route } from '@crombolo/crombolo/routes'\nexport const one = route('/${word}', { GET: () => ok('') })\n`,
    )
    await code(
      '/middleware',
      `import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'\nexport const one = defineRequestMiddleware({ name: '${word}', matcher: '/${word}/:path*' }, (_, next) => next())\n`,
    )
    return {
      media: await make('media', {
        mediaType: { id: FOLDER },
        parent: null,
        values: [],
        variants,
      }),
      element: await make('element', {
        documentType: { id: QUOTE },
        parent: null,
        values: text('body'),
        variants,
      }),
      page: await make('document', {
        documentType: { id: home },
        template: null,
        parent: null,
        values: text('title'),
        variants,
      }),
    }
  })
  // The suite's own search takes no synonyms, so the site's answer is given for it.
  await page.route('**/crombolo/api/synonyms**', (route) =>
    route.fulfill({
      json: {
        takes: true,
        answering: true,
        locked: false,
        languages: ['en-US'],
        items: [{ id: 'one', words: ['delivery', 'postage'], culture: null }],
      },
    }),
  )

  const structure = `${CONTENT}/structure`
  const code = `${CONTENT}/code/workspace`
  for (const [kind, address, shows] of [
    ['page', `${CONTENT}/workspace/document/edit/${keys.page}`, 'umb-property'],
    ['media', `${CONTENT}/media/workspace/media/edit/${keys.media}`, '#name-input'],
    ['Library item', `${CONTENT}/library/workspace/element/edit/${keys.element}`, 'umb-property'],
    ['type', `${structure}/workspace/document-type/edit/${home}`, 'umb-content-type-design-editor'],
    [
      'block type',
      `${structure}/workspace/document-type/edit/${QUOTE}/view/settings`,
      'umb-workspace-editor',
    ],
    [
      'media type',
      `${structure}/workspace/media-type/edit/${mediaTypes.items.find((t) => t.name === 'Video')?.id}`,
      'umb-content-type-design-editor',
    ],
    [
      'data type',
      `${structure}/workspace/data-type/edit/${QUOTE_PICKER}/view/details`,
      'umb-data-type-details-workspace-property-editor-picker',
    ],
    ['template', `${code}/template/edit/${defaultTemplate.id}`, 'umb-code-editor .monaco-editor'],
    [
      'component',
      `${code}/partial-view/edit/${file(`/shared/${word}.ts`)}`,
      'umb-code-editor .monaco-editor',
    ],
    [
      'stylesheet',
      `${code}/stylesheet/edit/${file(`/${word}.css`)}`,
      'umb-code-editor .monaco-editor',
    ],
    ['script', `${code}/script/edit/${file(`/${word}.js`)}`, 'umb-code-editor .monaco-editor'],
    [
      'form',
      `${structure}/forms?file=${encodeURIComponent('forms/tableReservations.tsx')}`,
      'umb-code-editor .monaco-editor',
    ],
    ['action', `${structure}/actions?module=notes.ts`, 'umb-code-editor .monaco-editor'],
    ['route', `${structure}/routes?module=${word}.ts`, 'umb-code-editor .monaco-editor'],
    ['middleware', `${structure}/middleware?module=${word}.ts`, 'umb-code-editor .monaco-editor'],
    [
      'SEO',
      '/crombolo/section/settings/dashboard/search-and-sharing/settings',
      'crombolo-seo-dashboard',
    ],
    ['synonyms', '/crombolo/section/settings/dashboard/search/synonyms', 'crombolo-synonyms'],
  ] as const)
    await test.step(kind, async () => {
      await page.goto(address)
      await expect(page.locator(shows).first(), kind).toBeVisible({ timeout: 30_000 })
      await settle(page)
      await expect(editInWorkspace(page).first(), kind).toBeVisible({ timeout: 30_000 })
      await expect.poll(() => openToTyping(page), { message: kind }).toEqual([])
      const covered = await typedUnderCover(page)
      expect(covered.changed, kind).toEqual([])
      if (kind === 'data type') expect(covered.tried, kind).toBeGreaterThan(0)
      await expect(
        page.locator('umb-section-main').getByRole('button', { name: 'Save', exact: true }),
        kind,
      ).toHaveCount(0)
    })

  // Other specs count what runs here.
  await inMain(page, async (headers) => {
    for (const folder of ['routes', 'middleware'])
      expect(
        (
          await page.request.delete(
            `${API}/partial-view/${encodeURIComponent(`/${folder}/${word}.ts`)}`,
            { headers },
          )
        ).ok(),
      ).toBe(true)
  })
})

test('copying, moving, sorting and making in Main’s tree each ask where first', async ({
  page,
  diagnostics,
}) => {
  test.setTimeout(120_000)
  // The client logs an action of its own that was cancelled.
  diagnostics.allowed.push(...NOISE, 'UmbCancelError', 'AbortError', 'Error executing action')
  await signIn(page)
  const word = Math.random().toString(36).slice(2, 7)
  const [parent, child, other] = [`Old town ${word}`, `Bridge ${word}`, `New town ${word}`]
  const types = (await (
    await page.request.get(`${API}/document-type/allowed-at-root?skip=0&take=100`)
  ).json()) as { items: Array<{ id: string; name: string }> }
  const keys = await inMain(page, async (headers) => {
    const make = async (name: string, under: string | null) => {
      const made = await page.request.post(`${API}/document`, {
        headers,
        data: {
          documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
          template: null,
          parent: under ? { id: under } : null,
          values: [{ alias: 'title', culture: null, segment: null, value: name }],
          variants: [{ culture: null, segment: null, name }],
        },
      })
      expect(made.status(), await made.text()).toBe(201)
      return made.headers()['umb-generated-resource'] as string
    }
    const made = await make(parent, null)
    await make(other, null)
    return { parent: made, child: await make(child, made) }
  })
  const tree = async () => {
    const read = async (path: string) =>
      (
        (await (await page.request.get(`${API}/tree/document/${path}&take=500`)).json()) as {
          items: Array<{ id: string; variants: Array<{ name: string }> }>
        }
      ).items.flatMap((item) => item.variants.map((v) => v.name))
    return [await read('root?skip=0'), await read(`children?parentId=${keys.parent}&skip=0`)]
  }
  const before = await tree()
  const asked = async () => {
    await expect(mainAsks(page).getByRole('heading', { name: 'Edit in workspace' })).toBeVisible({
      timeout: 30_000,
    })
    await mainAsks(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(mainAsks(page)).toHaveCount(0)
  }
  const sidebar = page.locator('uui-modal-sidebar').last()
  const fresh = async (key = keys.parent) => {
    await page.goto(`${CONTENT}/workspace/document/edit/${key}`)
    await settle(page)
    await showInTree(page, parent)
  }

  await fresh()
  await openAction(page, parent, 'DuplicateTo')
  await sidebar.getByText('Content', { exact: true }).click()
  await modalButton(page, 'Copy').click()
  await asked()

  await fresh(keys.child)
  await openAction(page, child, 'MoveTo')
  await sidebar.getByText(other, { exact: true }).click()
  await modalButton(page, /^(Move|Choose)$/).click()
  await asked()

  await fresh()
  await openAction(page, parent, 'SortChildrenOf')
  await sidebar.getByText('Name', { exact: true }).click()
  await modalButton(page, 'Sort').click()
  await asked()

  await fresh()
  await openAction(page, parent, 'Create')
  const options = page.locator('umb-document-create-options-modal')
  await options
    .locator('uui-ref-node-document-type')
    .filter({ hasText: 'Home Page' })
    .click({ timeout: 30_000 })
  // Where the site has a blueprint of the type, it is offered first.
  const blank = page
    .locator('uui-modal-dialog, uui-modal-sidebar')
    .getByText('Blank', { exact: true })
  await expect(blank.or(mainAsks(page))).toBeVisible({ timeout: 30_000 })
  if (await blank.isVisible()) await blank.click()
  await asked()

  expect(await tree()).toEqual(before)
})
