/**
 * Every browser test gets a `diagnostics` recorder and fails on anything it
 * saw: a console error, an uncaught exception, a request that failed, or a
 * Management API response of 4xx/5xx (a 501 is an operation the client needs
 * that we have not built). Those are exactly the failures that leave the
 * backoffice showing a spinner with nothing logged on the server.
 */
import { test as base, expect, type Frame, type Page, type Request } from '@playwright/test'

/** The editor's own paths and the API's, which do not move with it. */
const OURS = /^\/(crombolo|umbraco)\//

export const BROWSER_ADMIN = { login: 'admin@crombolo.local', password: 'browser-suite-password' }
/** Story 445: the API client the suite's server keeps members for. */
export const MEMBER_DIRECTORY = {
  id: 'crombolo-back-office-member-directory',
  secret: 'a-member-directory-secret',
}

/** Story 444: the service account a second site signs in to the suite's server as, for its members. */
export const MEMBERS_CONTENT_SITE = {
  id: 'crombolo-back-office-content-site',
  secret: 'a-content-site-secret',
}

/** Story 830: what the content site's own code says needs attention, beside its name in the switcher. */
export const SITE_ATTENTION = { label: 'Storage nearly full', href: 'section/settings' }

/**
 * Story 444: the second site `serve.ts` boots, whose members the suite's server holds.
 * At 127.0.0.1, not localhost, so its sign-in cookies are its own: cookies ignore the port.
 */
export const CONTENT_SITE_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 1}`

/**
 * Story 461: the content site reaches the suite's server for its members through a
 * front `serve.ts` runs here; POST `down` or `up` to this path on it to make it fail or
 * answer again.
 */
export const MEMBERS_SOURCE_URL = `http://localhost:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 5}`
/** Story 602: the stand-in for Plausible the suite's site counts with. */
export const PLAUSIBLE_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 7}`
/** Story 625: the stand-in for Google, its tag and its figures. */
export const GOOGLE_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 9}`
export const MEMBERS_SOURCE_SWITCH = '/__browser-suite/members-source'
/**
 * Story 1149: POST `{ name, page, title, from }` here on the same front to give a page another title
 * in one step, a change with no workspace; with `from`, as if it came from that site.
 */
export const CHANGE_SWITCH = '/__browser-suite/change'

/**
 * Story 446: a third site `serve.ts` boots, open only to its back-office users. On
 * 127.0.0.1 beside the content site, its cookies kept apart by its own site name.
 */
export const CLOSED_SITE_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 2}`

/**
 * Story 572: a sixth site `serve.ts` boots, naming the sample shop, with the cart's
 * parts as `crombolo commerce add` writes them; its home page sells the mug.
 */
export const CART_SITE_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 6}`

/**
 * Story 703: a site `serve.ts` boots whose Main takes changes only from a workspace, holding the
 * page named below, published in Main.
 */
export const MERGE_ONLY_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 8}`
/** Story 785: a page there a site's own panel publishes; publishing.browser.ts. */
export const MERGE_ONLY_SCREEN_PAGE = 'Spring opening hours'

/** Story 824: a site whose extensions its host installs, and the switch for what that host does. */
export const HOST_SITE_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 10}`
export const HOST_SITE_SWITCH = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 11}`

/** The closed site's published home page, which `serve.ts` makes. */
export const CLOSED_SITE_HOME = 'Closed home'

/**
 * Story 459: a fourth site `serve.ts` boots, with an extension that owns /shop, its
 * cookies kept apart by its own site name; and a `web` node on the same database.
 */
export const EXTENSION_SITE_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 3}`
export const EXTENSION_WEB_URL = `http://127.0.0.1:${Number(process.env.CROMBOLO_BROWSER_PORT ?? 3210) + 4}`
export const EXTENSION_SITE_NAME = 'Shop'

/** The page `serve.ts` makes under the extension's root. */
export const EXTENSION_ROOT_CHILD = 'Delivery'

/** An element type `serve.ts` writes with no library flag, for the workspace hint. */
export const BLOCK_ONLY_ELEMENT_TYPE = '7c4b1f0e-2a5d-4e8b-9f31-6d2c8a0b5e17'

/** The key of the suite's site's *Write to the cove* form. */
export const CONTACT_FORM = '7b1f4c20-9a63-4e18-8d25-3c6f5a1e9b04'

/** Who made the approved bookings whose next step has failed (story 745). */
export const FAILED_BOOKINGS = ['Ada Overbooked', 'Bea Overbooked', 'Cy Overbooked']

export interface Problem {
  kind: 'console' | 'pageerror' | 'requestfailed' | 'response'
  text: string
  /** The frame whose request was cut short. */
  aborted?: Frame
}

/** The client asks whether a session exists on first load, and 401 is its answer when none does. */
const UPSTREAM_BY_DESIGN = [
  '/management/api/v1/user/current/configuration',
  // Logged by the back office, not thrown, when a screen is left before a context it
  // asked for arrives: leaving one quickly is ordinary, on a fast runner most of all.
  'Context request was cancelled, host was disconnected',
]

const frameOf = (request: Request): Frame | undefined => {
  try {
    return request.frame()
  } catch {
    // A navigation's request has none until it is answered.
    return undefined
  }
}

export class Diagnostics {
  readonly problems: Problem[] = []
  /** Problems a test expects; matched by substring and removed from the failure set. */
  readonly allowed: string[] = [...UPSTREAM_BY_DESIGN]

  attach(page: Page): void {
    page.on('console', (message) => {
      if (message.type() === 'error')
        this.problems.push({
          kind: 'console',
          text: `${message.text()} (${message.location().url})`,
        })
    })
    page.on('pageerror', (error) =>
      this.problems.push({
        kind: 'pageerror',
        text: `${error.name}: ${error.message}\n${error.stack ?? ''}`,
      }),
    )
    page.on('requestfailed', async (request) => {
      const errorText = request.failure()?.errorText ?? 'failed'
      // Chrome reports a finished request as aborted when the page never reads
      // its body: the client skips empty (Content-Length: 0) bodies, and the
      // login page navigates away. The server answered, so it is not a failure.
      const response = await request.response().catch(() => null)
      if (errorText === 'net::ERR_ABORTED' && response && response.status() < 400) return
      this.problems.push({
        kind: 'requestfailed',
        text: `${request.method()} ${request.url()} — ${errorText}`,
        ...(errorText === 'net::ERR_ABORTED' ? { aborted: frameOf(request) } : {}),
      })
    })
    page.on('response', async (response) => {
      const url = new URL(response.url())
      if (!OURS.test(url.pathname) || response.status() < 400) return
      let body = ''
      try {
        body = (await response.text()).slice(0, 400)
      } catch {}
      this.problems.push({
        kind: 'response',
        text: `${response.status()} ${response.request().method()} ${url.pathname}${url.search} ${body}`,
      })
    })
  }

  unexpected(): Problem[] {
    return this.problems
      .filter(
        // What a frame taken off the page was still loading: Page tools' editor, left early.
        (p) => !p.aborted?.isDetached() && !this.allowed.some((a) => p.text.includes(a)),
      )
      .map(({ kind, text }) => ({ kind, text }))
  }
}

/**
 * A test out of time runs none of its own clean-up, and a workflow it leaves fails every later
 * test that expects none.
 */
async function deleteWorkflows(page: Page): Promise<void> {
  const workflows = '/crombolo/crombolo/api/approvals/workflows'
  const listed = await page.request.get(workflows, { timeout: 10_000 })
  const { items } = (await listed.json()) as { items: Array<{ alias: string }> }
  for (const { alias } of items)
    await page.request.delete(`${workflows}/${alias}`, {
      data: { accept: ['workflow-requests-withdrawn'] },
      timeout: 10_000,
    })
}

export const test = base.extend<{ diagnostics: Diagnostics }>({
  diagnostics: [
    async ({ page }, use, testInfo) => {
      const diagnostics = new Diagnostics()
      diagnostics.attach(page)
      await use(diagnostics)
      if (testInfo.status === 'timedOut') await deleteWorkflows(page).catch(() => {})
      if (diagnostics.problems.length > 0)
        await testInfo.attach('browser-problems.json', {
          body: JSON.stringify(
            diagnostics.problems.map(({ kind, text }) => ({ kind, text })),
            null,
            2,
          ),
          contentType: 'application/json',
        })
      expect(diagnostics.unexpected(), 'the browser reported problems').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/**
 * Waits until the section the backoffice opened has finished rendering. Umbraco's
 * client throws from inside its own code ("Tree context is not set",
 * "context.provideAt is not a function") when a section is left while its tree
 * and dashboards are still initialising — a race a person cannot trigger but a
 * test that clicks within a second of sign-in can, more so on a loaded machine.
 */
export async function settle(page: Page): Promise<void> {
  // The main area, which every section has; Settings' tools hide the sidebar (story 234).
  // Home is outside any section (story 288), so it stands in for one.
  await expect(page.locator('umb-section-main, crombolo-overview-dashboard').first()).toBeVisible({
    timeout: 30_000,
  })
  await page.waitForLoadState('networkidle')
}

/** Loads the tree until it holds the page: it shows a hundred at a time, and the suite makes more. */
export async function showInTree(page: Page, name: string): Promise<void> {
  const tree = page.locator('umb-section-sidebar')
  const row = tree.getByRole('link', { name, exact: true }).filter({ visible: true })
  await expect(async () => {
    if ((await row.count()) > 0) return
    await tree.getByRole('button', { name: 'Show more' }).last().click({ timeout: 2_000 })
    await expect(row).not.toHaveCount(0, { timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
}

/** Signs in through the real login screen, as an editor would, and lets the backoffice settle. */
export async function signIn(
  page: Page,
  credentials: { login: string; password: string } = BROWSER_ADMIN,
): Promise<void> {
  await page.goto('/crombolo')
  await page.locator('input[name="username"]').fill(credentials.login)
  await page.locator('input[name="password"]').fill(credentials.password)
  // The label differs between login builds ("Login", "Sign in"); the role does not.
  await page.getByRole('button', { name: /^(Login|Sign in)$/ }).click()
  await expect(page.locator('umb-backoffice-header')).toBeVisible({ timeout: 30_000 })
  await settle(page)
}

/**
 * Components with its Shared code row open (story 524), where the Code tab's trees are:
 * Shared components, Stylesheets and Scripts. Answers the row.
 */
export async function openSharedCode(page: Page) {
  await page.goto('/crombolo/section/content/structure')
  const row = page.locator('crombolo-shared-code')
  await expect(row).toBeVisible({ timeout: 30_000 })
  if ((await row.locator('umb-menu').count()) === 0)
    await row.locator(treeRow('Shared code')).getByText('Shared code').click()
  await expect(row.getByText('Shared components', { exact: true }).first()).toBeVisible()
  return row
}

/** A section by its label in the header. */
export async function goToSection(page: Page, name: string): Promise<void> {
  // Settings opens from the gear among the header's buttons, not from a tab.
  if (name === 'Settings') {
    await page.locator('umb-backoffice-header-apps').getByRole('link', { name: 'Settings' }).click()
    await settle(page)
    return
  }
  // Users are in Settings (story 429), opened from their card there.
  if (name === 'Users') {
    await goToSection(page, 'Settings')
    await page
      .locator('crombolo-settings-landing')
      .getByRole('link', { name: /^Users and groups/ })
      .click()
    await settle(page)
    return
  }
  // Media is a place under Content (story 385), reached from the row beneath the header.
  if (name === 'Media') {
    await goToSection(page, 'Content')
    await page.locator('crombolo-content-strip').getByRole('link', { name }).click()
    await settle(page)
    return
  }
  // The section the tests call Content is labelled Site; its tree is Content beneath it.
  const label = name === 'Content' ? 'Site' : name
  const tab = page.locator('umb-backoffice-header-sections').getByRole('tab', { name: label })
  // Clicking the open section's tab navigates again, closing whatever a test opens next
  if ((await tab.getAttribute('active')) === null) await tab.click()
  await settle(page)
}

/** Crombolo's, in the place of Umbraco's own (story 581). */
const OWN_EDITORS = [
  'crombolo-upload-field',
  'crombolo-media-picker',
  'crombolo-single-media-picker',
]

/**
 * Waits until every property on the page has rendered its editor, then
 * requires that none is Umbraco's missing-UI placeholder — which a data type
 * naming an unregistered UI shows, with nothing in the console.
 */
export async function expectEveryPropertyEditorRenders(page: Page): Promise<void> {
  // Properties and their editors live in shadow roots, so walk them all.
  const scan = () =>
    page.evaluate((own) => {
      let properties = 0
      const editors: string[] = []
      const walk = (root: Document | ShadowRoot) => {
        for (const el of root.querySelectorAll('*')) {
          const tag = el.tagName.toLowerCase()
          if (tag === 'umb-property') properties += 1
          // Umbraco names most editors `umb-property-editor-ui-<name>`, but not
          // all of them: the element picker is `umb-element-picker-property-editor-ui`.
          // Matching only the prefix counts a rendered editor as missing.
          if (
            tag.startsWith('umb-property-editor-ui-') ||
            tag.endsWith('-property-editor-ui') ||
            own.includes(tag)
          )
            editors.push(tag)
          if (el.shadowRoot) walk(el.shadowRoot)
        }
      }
      walk(document)
      return { properties, editors }
    }, OWN_EDITORS)
  await expect
    .poll(
      async () => {
        const { properties, editors } = await scan()
        return properties > 0 && editors.length >= properties
      },
      { timeout: 15_000, message: 'every property renders an editor' },
    )
    .toBe(true)
  expect((await scan()).editors.filter((tag) => tag.endsWith('-missing-ui'))).toEqual([])
}

/**
 * Save and publish through the editor's dialog, choosing exactly one language.
 * The dialog's container reads as hidden to Playwright, so its parts are found
 * on the page: its heading, its menu of languages and its confirm button.
 */
export async function saveAndPublish(page: Page, culture: string): Promise<void> {
  await page.getByTestId('workspace-action:Umb.WorkspaceAction.Document.SaveAndPublish').click()
  await expect(page.getByRole('heading', { name: 'Save and publish' })).toBeVisible()
  for (const item of await page.getByRole('menu').last().getByRole('menuitem').all()) {
    const wanted = (await item.textContent())?.includes(culture) ?? false
    const selected = await item.evaluate((el) => el.hasAttribute('selected'))
    const disabled = await item.evaluate((el) => el.hasAttribute('disabled'))
    if (wanted !== selected && !disabled) await item.getByRole('button').first().click()
  }
  await page.getByRole('button', { name: 'Save and publish', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Save and publish' })).toHaveCount(0)
}

/** Story 793: a page's main button in a workspace. */
export const saveInWorkspace = (page: Page) =>
  page.getByTestId('workspace-action:Crombolo.WorkspaceAction.Document.SaveInWorkspace')

/** *Scheduling*, where a workspace or a release is published or given a time (story 1116). */
export const scheduling = (page: Page) => page.getByRole('region', { name: 'Scheduling' })

/** Story 1114: the button that takes what is open in Main to a workspace. */
export const editInWorkspace = (page: Page) =>
  page.locator('crombolo-edit-in-workspace').getByRole('button', { name: 'Edit in workspace' })

/** Story 1114: from Main to a new workspace, named after what is open. */
export async function editInNewWorkspace(page: Page) {
  await editInWorkspace(page).click({ timeout: 30_000 })
  await page
    .locator('crombolo-edit-in-workspace')
    .getByRole('menuitem', { name: 'New workspace', exact: true })
    .click()
  await expect(editInWorkspace(page)).toHaveCount(0, { timeout: 30_000 })
}

/** Publishes what *Scheduling* is about, now. */
export async function publishNow(page: Page) {
  await expect(scheduling(page).getByRole('radio', { name: 'Now' })).toBeChecked()
  await scheduling(page).getByRole('button', { name: 'Publish', exact: true }).click()
}

/** The switch at the head of Content, which names the workspace the tab is in. */
export const workspaceSwitch = (page: Page) =>
  page.locator('crombolo-workspace-switch button[aria-haspopup="menu"]')

/** The back office's toasts showing. */
export const toasts = (page: Page) => page.locator('uui-toast-notification')

/** Story 792: a success a save says of itself, which "Saved to <workspace>" takes the place of. */
export const PLAIN_SAVED = /\w+ (saved|created|published|unpublished|scheduled)\b|^\s*Saved\.?\s*$/i

/** Told once where the change was saved, with *Open* or else *Publish…*, and nothing beside it. */
export async function expectSavedIn(page: Page, workspace: string, { open = false } = {}) {
  const said = toasts(page).filter({ hasText: `Saved to ${workspace}` })
  await expect(said).toHaveCount(1, { timeout: 30_000 })
  await expect(said.getByRole('link', { name: 'Open' })).toHaveCount(open ? 1 : 0)
  await expect(said.getByRole('button', { name: 'Publish…' })).toHaveCount(open ? 0 : 1)
  await expect(toasts(page).filter({ hasText: PLAIN_SAVED })).toHaveCount(0)
  return said
}

/** One of the workspace's buttons beside the switch, by its words. */
export const workspaceControl = (page: Page, name: string) =>
  page.locator('crombolo-workspace-controls').getByRole('button', { name, exact: true })

/** A tree row by its name: one that holds things is named with their count after it (story 275). */
export const treeRow = (name: string): string =>
  `uui-menu-item:is([label="${name}"], [label^="${name} "])`
