/**
 * Story 275: every one of Crombolo's own screens, as the accessibility sweep opens it.
 * `covers` names the extension aliases each visit shows, which
 * `tests/accessibility-screens.test.ts` holds against what the plugin registers.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { contentSiteAccount, onContentSite, signInToContentSite } from './content-site.ts'
import {
  BLOCK_ONLY_ELEMENT_TYPE,
  CONTENT_SITE_URL,
  expect,
  inMain,
  settle,
  workInMain,
  workInWorkspace,
} from './fixtures.ts'

export const API = '/umbraco/management/api/v1'

export interface Screen {
  name: string
  covers: string[]
  /** Opens the screen; answers the selector of the element it shows. */
  open: (page: Page, find: Lookups) => Promise<string>
  /** Opened in a context with nobody signed in. */
  signedOut?: boolean
  /** Keeps a connection open, so its network is never idle. */
  live?: boolean
  /** Undoes what `open` set up for the screen alone. */
  close?: (page: Page) => Promise<void>
}

/** Entities a screen needs, found or made once per run. */
export class Lookups {
  readonly #cache = new Map<string, Promise<string>>()
  constructor(private readonly page: Page) {}

  #once(key: string, make: () => Promise<string>): Promise<string> {
    let found = this.#cache.get(key)
    if (!found) {
      found = make()
      this.#cache.set(key, found)
    }
    return found
  }

  async #json<T>(path: string): Promise<T> {
    const response = await this.page.request.get(`${API}${path}`)
    if (!response.ok()) throw new Error(`${path}: ${response.status()}`)
    return (await response.json()) as T
  }

  async #made(path: string, data: unknown, headers?: Record<string, string>): Promise<string> {
    const response = await this.page.request.post(`${API}${path}`, { headers, data })
    if (response.status() !== 201)
      throw new Error(`${path}: ${response.status()} ${await response.text()}`)
    return response.headers()['umb-generated-resource'] as string
  }

  document(): Promise<string> {
    return this.#once('document', async () => {
      const tree = await this.#json<{ items: Array<{ id: string }> }>('/tree/document/root?take=1')
      return tree.items[0]?.id as string
    })
  }

  /** A live page with one block on it, and what draws them. */
  blocksPage(): Promise<string> {
    return this.#once('blocks-page', async () => {
      const types = await this.#json<{ items: Array<{ id: string; name: string }> }>(
        '/document-type/allowed-at-root?skip=0&take=100',
      )
      return inMain(this.page, async (headers) => {
        for (const [name, content] of [
          [
            'aliasedBlocksPage.tsx',
            `import { Blocks } from '@crombolo/crombolo'
export default ({ model }) => (
  <html lang="en"><body><main><Blocks items={model.value('blocks')} /></main></body></html>
)
`,
          ],
          ['blockOnly.tsx', "export default ({ content }) => <h2>{content.text('text')}</h2>\n"],
        ] as const) {
          const data = { name, parent: { path: '/content-types' }, content }
          const written = await this.page.request.post(`${API}/partial-view`, { headers, data })
          // Each theme goes over the one site: written once.
          if (!written.ok() && !(await written.text()).includes('AlreadyExists'))
            throw new Error(`${name}: ${written.status()}`)
        }
        const block = crypto.randomUUID()
        return this.#made(
          '/document',
          {
            documentType: { id: types.items.find((t) => t.name === 'Aliased blocks page')?.id },
            template: null,
            parent: null,
            values: [
              {
                alias: 'blocks',
                culture: null,
                segment: null,
                value: {
                  layout: { 'Umbraco.BlockList': [{ contentKey: block }] },
                  contentData: [
                    {
                      key: block,
                      contentTypeKey: BLOCK_ONLY_ELEMENT_TYPE,
                      values: [
                        {
                          alias: 'text',
                          culture: null,
                          segment: null,
                          value: 'Rye',
                          editorAlias: 'Umbraco.TextBox',
                        },
                      ],
                    },
                  ],
                  settingsData: [],
                  expose: [{ contentKey: block, culture: null, segment: null }],
                },
              },
            ],
            variants: [{ culture: null, segment: null, name: 'Sweep blocks' }],
          },
          headers,
        )
      })
    })
  }

  /** A type the suite's site defines in code, so it has every tab a type can. */
  documentType(): Promise<string> {
    return this.#once('document-type', async () => {
      const tree = await this.#json<{ items: Array<{ id: string; name: string }> }>(
        '/tree/document-type/root?take=100',
      )
      return tree.items.find((t) => t.name === 'Every editor')?.id as string
    })
  }

  /** The administrators' group, as it is before the sweep changes it. */
  adminGroup(): Promise<string> {
    return this.#once('admin-group', async () => {
      const groups = await this.#json<{ items: Array<{ id: string; alias: string }> }>(
        '/user-group?skip=0&take=100',
      )
      return groups.items.find((g) => g.alias === 'admin')?.id as string
    })
  }

  /** Gives the administrators a section for one screen, or takes it away again. */
  async section(alias: string, given: boolean): Promise<void> {
    const id = await this.adminGroup()
    const group = await this.#json<{ sections: string[] }>(`/user-group/${id}`)
    const sections = given
      ? [...new Set([...group.sections, alias])]
      : group.sections.filter((s) => s !== alias)
    const saved = await this.page.request.put(`${API}/user-group/${id}`, {
      data: { ...group, sections },
    })
    if (!saved.ok()) throw new Error(`user group: ${saved.status()} ${await saved.text()}`)
  }

  /** A workflow over the sweep's page alone, so its Workflow tab shows; taken away after. */
  async workflow(given: boolean): Promise<void> {
    const alias = 'accessibilitySweep'
    const path = `/crombolo/crombolo/api/approvals/workflows/${alias}`
    if (!given) {
      await this.page.request.delete(path)
      return
    }
    const saved = await this.page.request.put(path, {
      data: {
        workflow: {
          alias,
          name: 'Sweep review',
          appliesTo: { branches: [await this.document()], contentTypes: [] },
          publishersMaySkip: true,
          selfApproval: 'allowed',
          comments: 'optional',
          unpublish: true,
          onChange: 'keep',
          stages: [
            {
              alias: 'review',
              name: 'Review',
              approvers: ['admin'],
              required: 'one',
              next: [],
              sendBack: 'editor',
              position: { x: 0, y: 0 },
            },
          ],
        },
      },
    })
    if (!saved.ok()) throw new Error(`workflow: ${saved.status()} ${await saved.text()}`)
  }

  media(): Promise<string> {
    return this.#once('media', async () => {
      const tree = await this.#json<{ items: Array<{ id: string; name: string }> }>(
        '/tree/media/root?skip=0&take=100',
      )
      const kept = tree.items.find((m) => m.name === 'Sweep photo')
      if (kept) return kept.id
      const id = crypto.randomUUID()
      const upload = await this.page.request.post(`${API}/temporary-file`, {
        multipart: {
          Id: id,
          File: {
            name: 'pixel.png',
            mimeType: 'image/png',
            buffer: readFileSync(join(process.cwd(), 'tests/fixtures/pixel.png')),
          },
        },
      })
      if (upload.status() !== 201) throw new Error(`temporary file: ${upload.status()}`)
      const types = await this.#json<{ items: Array<{ id: string; name: string }> }>(
        '/tree/media-type/root?take=100',
      )
      const image = types.items.find((t) => t.name === 'Image')?.id
      return inMain(this.page, (headers) =>
        this.#made(
          '/media',
          {
            mediaType: { id: image },
            parent: null,
            values: [
              {
                alias: 'umbracoFile',
                culture: null,
                segment: null,
                value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
              },
            ],
            variants: [{ culture: null, segment: null, name: 'Sweep photo' }],
          },
          headers,
        ),
      )
    })
  }

  /**
   * Story 844: a media type that varies by language, a field of each kind on it, and an item of it
   * in English alone, on a site with Danish too.
   */
  leaflet(): Promise<{ type: string; item: string }> {
    return this.#once('leaflet', async () => {
      // Each theme goes over the one site: made once.
      const types = await this.#json<{ items: Array<{ id: string; name: string }> }>(
        '/tree/media-type/root?take=100',
      )
      const kept = types.items.find((t) => t.name === 'Sweep leaflet')?.id
      const media = await this.#json<{
        items: Array<{ id: string; variants: { name: string }[] }>
      }>('/tree/media/root?skip=0&take=100')
      const item = media.items.find((m) => m.variants[0]?.name === 'Sweep leaflet')?.id
      if (kept && item) return JSON.stringify({ type: kept, item })
      const danish = await this.page.request.post(`${API}/language`, {
        data: {
          isoCode: 'da-DK',
          name: 'Danish',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: 'en-US',
        },
      })
      if (![201, 400].includes(danish.status())) throw new Error(`language: ${danish.status()}`)
      const text = await this.#json<{ items: Array<{ id: string }> }>(
        '/filter/data-type?editorUiAlias=Umb.PropertyEditorUi.TextBox&take=1',
      )
      const [type, group] = [crypto.randomUUID(), crypto.randomUUID()]
      const property = (alias: string, name: string, variesByCulture: boolean) => ({
        id: crypto.randomUUID(),
        container: { id: group },
        alias,
        name,
        description: null,
        dataType: { id: text.items[0]?.id },
        sortOrder: 0,
        variesByCulture,
        variesBySegment: false,
        validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
        appearance: { labelOnTop: false },
      })
      const made = await inMain(this.page, async (headers) => {
        await this.#made(
          '/media-type',
          {
            id: type,
            alias: 'sweepLeaflet',
            name: 'Sweep leaflet',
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
            containers: [{ id: group, parent: null, name: 'Leaflet', type: 'Group', sortOrder: 0 }],
            properties: [
              property('alternativeText', 'Alternative text', true),
              property('credit', 'Credit', false),
            ],
          },
          headers,
        )
        return this.#made(
          '/media',
          {
            parent: null,
            mediaType: { id: type },
            values: [],
            variants: [{ culture: 'en-US', segment: null, name: 'Sweep leaflet' }],
          },
          headers,
        )
      })
      return JSON.stringify({ type, item: made })
    }).then((found) => JSON.parse(found) as { type: string; item: string })
  }

  userGroup(): Promise<string> {
    return this.#once('user-group', async () => {
      const groups = await this.#json<{ items: Array<{ id: string; alias: string }> }>(
        '/user-group?skip=0&take=100',
      )
      return (groups.items.find((g) => g.alias === 'editor') ?? groups.items[0])?.id as string
    })
  }

  user(): Promise<string> {
    return this.#once('user', async () => {
      const users = await this.#json<{ items: Array<{ id: string }> }>('/user?skip=0&take=1')
      return users.items[0]?.id as string
    })
  }

  memberGroup(): Promise<string> {
    return this.#once('member-group', async () => {
      const groups = await this.#json<{ items: Array<{ id: string; name: string }> }>(
        '/member-group?skip=0&take=100',
      )
      return (
        groups.items.find((g) => g.name === 'Sweep readers')?.id ??
        this.#made('/member-group', { name: 'Sweep readers' })
      )
    })
  }

  member(): Promise<string> {
    return this.#once('member', async () => {
      const found = await this.#json<{ items: Array<{ id: string }> }>(
        '/filter/member?filter=sweep%40example.com&skip=0&take=1',
      )
      if (found.items[0]) return found.items[0].id
      const types = await this.#json<{ items: Array<{ id: string }> }>(
        '/tree/member-type/root?skip=0&take=10',
      )
      return this.#made('/member', {
        email: 'sweep@example.com',
        username: 'sweep@example.com',
        password: 'a-long-sweep-password-1',
        memberType: { id: types.items[0]?.id },
        isApproved: true,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Sweep member' }],
      })
    })
  }

  /** The theme the person chose, as `theme-sync.js` keeps it; undefined for none. */
  async theme(): Promise<string | undefined> {
    const kept = await this.#json<{ items: Array<{ value: string }> }>(
      '/user-data?groups=crombolo&identifiers=theme&take=1',
    )
    return kept.items[0]?.value
  }

  /** A member of a type the content site has with one field more than the suite's server, which holds them. */
  memberFieldLacking(): Promise<string> {
    return this.#once('member-field-lacking', async () => {
      const type = 'b0d3a5c2-61f7-4c1e-9a48-2e7c5f90d1a6'
      const box = {
        id: crypto.randomUUID(),
        parent: null,
        name: 'Sweep',
        type: 'Group',
        sortOrder: 0,
      }
      const typeWith = (fields: unknown[]) => ({
        id: type,
        alias: 'sweepMember',
        name: 'Sweep member type',
        description: null,
        icon: 'icon-user',
        allowedAsRoot: false,
        variesByCulture: false,
        variesBySegment: false,
        isElement: false,
        containers: [box],
        compositions: [],
        properties: fields,
      })
      const held = await this.page.request.get(`${API}/member-type/${type}`)
      if (!held.ok()) await this.#made('/member-type', typeWith([]))
      // Listed, not asked for by its id: a 404 in the page is a problem the sweep fails on.
      const there = await onContentSite(this.page, 'GET', '/tree/member-type/root?skip=0&take=100')
      const { items } = JSON.parse(there.text) as { items: Array<{ id: string }> }
      if (!items.some((one) => one.id === type)) {
        const texts = await onContentSite(
          this.page,
          'GET',
          '/item/data-type/search?query=Textstring&take=1',
        )
        const made = await onContentSite(
          this.page,
          'POST',
          '/member-type',
          typeWith([
            {
              id: crypto.randomUUID(),
              container: { id: box.id },
              sortOrder: 0,
              alias: 'berth',
              name: 'Berth',
              description: null,
              dataType: { id: JSON.parse(texts.text).items[0]?.id },
              variesByCulture: false,
              variesBySegment: false,
              validation: {
                mandatory: false,
                mandatoryMessage: null,
                regEx: null,
                regExMessage: null,
              },
              appearance: { labelOnTop: false },
              isSensitive: false,
              visibility: { memberCanView: false, memberCanEdit: false },
            },
          ]),
        )
        if (made.status !== 201) throw new Error(`the content site's type: ${made.text}`)
      }
      const found = await this.#json<{ items: Array<{ id: string }> }>(
        '/filter/member?filter=sweep-berth%40example.com&skip=0&take=1',
      )
      return (
        found.items[0]?.id ??
        this.#made('/member', {
          email: 'sweep-berth@example.com',
          username: 'sweep-berth@example.com',
          password: 'a-long-sweep-password-1',
          memberType: { id: type },
          isApproved: true,
          values: [],
          variants: [{ culture: null, segment: null, name: 'Sweep berth' }],
        })
      )
    })
  }

  webhook(): Promise<string> {
    return this.#once('webhook', async () => {
      const found = await this.#json<{ items: Array<{ id: string }> }>('/webhook?skip=0&take=1')
      if (found.items[0]) return found.items[0].id
      return this.#made('/webhook', {
        url: 'https://example.com/hook',
        events: ['Crombolo.ContentPublish'],
        contentTypeKeys: [],
        headers: {},
        enabled: true,
      })
    })
  }

  /** Puts something made for the sweep in the recycle bin. */
  async #binned(path: string, key: string, headers?: Record<string, string>): Promise<string> {
    const gone = await this.page.request.put(`${API}${path}/${key}/move-to-recycle-bin`, {
      headers,
      data: {},
    })
    if (!gone.ok()) throw new Error(`${path}: ${gone.status()} ${await gone.text()}`)
    return key
  }

  /** Story 1154: a page in the recycle bin. */
  binnedPage(): Promise<string> {
    return this.#once('binned-page', async () => {
      const types = await this.#json<{ items: Array<{ id: string; name: string }> }>(
        '/document-type/allowed-at-root?skip=0&take=100',
      )
      const page = {
        documentType: { id: types.items.find((t) => t.name === 'Home Page')?.id },
        template: null,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Sweep deleted page' }],
        variants: [{ culture: null, segment: null, name: 'Sweep deleted page' }],
      }
      const key = await inMain(this.page, (headers) => this.#made('/document', page, headers))
      return inMain(this.page, (headers) => this.#binned('/document', key, headers))
    })
  }

  /** Story 1154: a Library folder in the recycle bin. */
  binnedFolder(): Promise<string> {
    return this.#once('binned-folder', async () => {
      const id = crypto.randomUUID()
      await this.#made('/element/folder', { id, name: 'Sweep deleted folder', parent: null })
      return this.#binned('/element/folder', id)
    })
  }

  /** What an agent asks for before the person sees its page (story 643): that page. */
  agentRequest(): Promise<string> {
    return this.#once('agent', async () => {
      const back = 'http://localhost:33419/callback'
      const registered = await this.page.request.post('/crombolo/mcp/register', {
        data: { client_name: 'Claude', redirect_uris: [back] },
      })
      const { client_id } = (await registered.json()) as { client_id: string }
      const challenge = createHash('sha256')
        .update('a-sweep-verifier-long-enough-for-pkce-43-chars-min')
        .digest('base64url')
      const asked = await this.page.request.get(
        `/crombolo/mcp/authorize?${new URLSearchParams({
          response_type: 'code',
          client_id,
          redirect_uri: back,
          state: 'sweep',
          code_challenge: challenge,
          code_challenge_method: 'S256',
        })}`,
        { maxRedirects: 0 },
      )
      return asked.headers().location as string
    })
  }
}

/**
 * Opens every shadow root as it is made, so the sweeps reach inside the few Umbraco closes
 * (the profile panel among them) as a person's keyboard and screen reader do. For the sweeps
 * alone: `page.addInitScript(openShadowRoots)`.
 */
export function openShadowRoots(): void {
  const attach = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    return attach.call(this, { ...init, mode: 'open' })
  }
}

async function at(page: Page, path: string, selector: string): Promise<string> {
  await page.goto(path)
  return selector
}

const SETTINGS = '/crombolo/section/settings/dashboard'
const PLAUSIBLE_CONNECTION = '/crombolo/crombolo/api/analytics/connections/plausible'

/** Story 602: Plausible connected and counting, against the suite's stand-in, for the screens that show it. */
async function counted(page: Page): Promise<void> {
  const saved = await page.request.put(PLAUSIBLE_CONNECTION, {
    data: { values: { site: 'harbour.example' } },
  })
  if (!saved.ok()) throw new Error(`analytics setup: ${saved.status()} ${await saved.text()}`)
}

async function uncounted(page: Page): Promise<void> {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.request.delete(PLAUSIBLE_CONNECTION)
}

const TWO_WEBSITES = [
  { key: 'harbour', name: 'Harbour', hosts: ['harbour.example'] },
  { key: 'shop', name: 'Shop', hosts: ['shop.example'] },
]

/** Two websites, as a site with two domains answers, for the controls shown only then. */
async function twoWebsites(page: Page): Promise<void> {
  await page.route('**/crombolo/api/analytics/{setup,top}*', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    body.websites =
      'tools' in body
        ? [
            { ...TWO_WEBSITES[0], counted: true },
            { ...TWO_WEBSITES[1], counted: false },
          ]
        : TWO_WEBSITES
    await route.fulfill({ response, json: body })
  })
}
const MEDIA = '/crombolo/section/content/media/workspace/media/edit'
const DOCUMENT = '/crombolo/section/content/workspace/document/edit'
const TYPE = '/crombolo/section/content/structure/workspace/document-type/edit'
/** A form's type not saved yet: the suite's site has none of its own. */
const NEW_FORM_TYPE =
  '/crombolo/section/content/structure/workspace/document-type/create/parent/document-type-root/null/form'

export const SCREENS: Screen[] = [
  {
    name: 'Home',
    covers: [
      'Crombolo.HomeView.Overview',
      'Crombolo.HeaderApp.Settings',
      'Crombolo.HeaderApp.ReadOnly',
      'Crombolo.HeaderApp.BundlesChanged',
      'Crombolo.HeaderApp.MediaJobs',
    ],
    open: (page) => at(page, '/crombolo', 'crombolo-overview-dashboard'),
  },
  {
    name: 'Settings',
    covers: ['Crombolo.SectionLayout.Settings'],
    open: (page) => at(page, '/crombolo/section/settings', 'crombolo-settings-landing'),
  },
  ...(
    [
      [
        'Service accounts',
        'service-accounts',
        'crombolo-service-accounts',
        'Crombolo.Dashboard.ServiceAccounts',
      ],
      ['Deployment pipelines', 'ci-access', 'crombolo-ci-access', 'Crombolo.Dashboard.CiAccess'],
      ['E-mail', 'email', 'crombolo-email-settings', 'Crombolo.Dashboard.Email'],
      ['Workflows', 'workflows', 'crombolo-workflow-designer', 'Crombolo.Dashboard.Workflows'],
      ['Schema', 'schema', 'crombolo-schema-transfer', 'Crombolo.Dashboard.Schema'],
      [
        'Trusted signers',
        'trusted-signers',
        'crombolo-trusted-signers',
        'Crombolo.Dashboard.TrustedSigners',
      ],
      ['Extensions', 'extensions', 'crombolo-bundles-tool', 'Crombolo.Dashboard.Bundles'],
      [
        'Content settings',
        'content-settings',
        'crombolo-content-settings-dashboard',
        'Crombolo.Dashboard.ContentSettings',
      ],
      [
        'Page addresses',
        'addresses',
        'crombolo-addresses-dashboard',
        'Crombolo.Dashboard.Addresses',
      ],
      [
        'Upgrades and imports',
        'upgrades-and-imports',
        'crombolo-changes-dashboard',
        'Crombolo.Dashboard.Changes',
      ],
      ['Commerce', 'commerce', 'crombolo-commerce-dashboard', 'Crombolo.Dashboard.Commerce'],
      [
        'Background jobs',
        'background-jobs',
        'crombolo-jobs-dashboard',
        'Crombolo.Dashboard.BackgroundJobs',
      ],
      ['Audit log', 'audit-log', 'crombolo-audit-dashboard', 'Crombolo.Dashboard.AuditLog'],
      [
        'Member types',
        'member-types',
        'crombolo-definition-type-tree',
        'Crombolo.Dashboard.MemberTypes',
      ],
    ] as const
  ).map(
    ([name, pathname, element, alias]): Screen => ({
      name,
      covers: [alias],
      open: (page) => at(page, `${SETTINGS}/${pathname}`, element),
    }),
  ),
  {
    name: 'Site',
    covers: ['Crombolo.Section.LiveContent', 'Crombolo.Dashboard.ContentHome'],
    // The home dashboard shows where the site has no page to open first.
    open: async (page) => {
      await page.route('**/management/api/v1/tree/document/root*', (route) =>
        route.fulfill({ json: { total: 0, items: [] } }),
      )
      return at(page, '/crombolo/section/content', 'crombolo-content-home-dashboard')
    },
    close: (page) => page.unroute('**/management/api/v1/tree/document/root*'),
  },
  {
    name: 'Components',
    covers: [
      'Crombolo.Section.Types',
      'Crombolo.SectionLayout.Structure',
      'Crombolo.SectionSidebarMenu.Structure',
      'Crombolo.MenuItem.Types',
      'Crombolo.MenuItem.MediaTypes',
      'Crombolo.MenuItem.DataTypes',
      'Crombolo.MenuItem.SharedCode',
      'Crombolo.MenuItem.Forms',
      'Crombolo.MenuItem.Actions',
      'Crombolo.MenuItem.Routes',
      'Crombolo.MenuItem.Middleware',
    ],
    open: (page) => at(page, '/crombolo/section/content/structure', 'crombolo-type-tree'),
  },
  {
    name: 'Code',
    covers: [
      'Crombolo.Section.Code',
      'Crombolo.SectionLayout.Components',
      'Crombolo.SectionSidebarMenu.Code',
    ],
    open: (page) => at(page, '/crombolo/section/content/code', 'crombolo-settings-section'),
  },
  {
    name: 'Workspaces',
    covers: ['Crombolo.Section.Workspaces', 'Crombolo.SectionLayout.Workspaces'],
    open: (page) => at(page, '/crombolo/section/content/workspaces', 'crombolo-workspaces-page'),
  },
  {
    name: 'Changes',
    covers: ['Crombolo.Section.Changes', 'Crombolo.SectionLayout.Changes'],
    open: (page) => at(page, '/crombolo/section/content/changes', 'crombolo-changes-list'),
  },
  {
    name: 'Media',
    covers: ['Crombolo.Section.LiveMedia'],
    open: (page) => at(page, '/crombolo/section/content/media', 'crombolo-content-strip'),
  },
  {
    name: 'Translations',
    covers: ['Crombolo.Dashboard.Translations.*'],
    open: (page) =>
      at(
        page,
        '/crombolo/section/content/translation/dashboard/translations',
        'crombolo-translations',
      ),
  },
  {
    name: 'Forms',
    covers: [],
    open: (page) => at(page, '/crombolo/section/content/forms', 'crombolo-forms-overview'),
  },
  {
    name: 'Form editor',
    covers: [],
    open: async (page) => {
      await page.goto('/crombolo/section/content/forms')
      await page
        .locator('crombolo-forms-overview')
        .getByRole('button', { name: 'Edit' })
        .first()
        .click()
      return 'crombolo-forms-overview'
    },
  },
  {
    name: 'Actions',
    covers: [],
    open: (page) =>
      at(page, '/crombolo/section/content/structure/actions', 'crombolo-actions-overview'),
  },
  {
    name: 'New action',
    covers: [],
    open: (page) =>
      at(page, '/crombolo/section/content/structure/actions?new=', 'crombolo-action-module'),
  },
  {
    name: 'Action module',
    covers: [],
    open: (page) =>
      at(
        page,
        '/crombolo/section/content/structure/actions?module=notes.ts',
        'crombolo-action-module',
      ),
  },
  {
    name: 'Routes',
    covers: [],
    open: (page) =>
      at(page, '/crombolo/section/content/structure/routes', 'crombolo-routes-overview'),
  },
  {
    name: 'New route',
    covers: [],
    open: (page) =>
      at(page, '/crombolo/section/content/structure/routes?new=', 'crombolo-route-module'),
  },
  {
    name: 'Middleware',
    covers: [],
    open: (page) =>
      at(page, '/crombolo/section/content/structure/middleware', 'crombolo-middleware-overview'),
  },
  {
    name: 'New middleware',
    covers: [],
    open: (page) =>
      at(page, '/crombolo/section/content/structure/middleware?new=', 'crombolo-middleware-module'),
  },
  {
    name: 'Inbox',
    covers: [
      'Crombolo.Section.Approvals',
      'Crombolo.SectionLayout.Workflow',
      'Crombolo.SectionView.Inbox',
      'Crombolo.SectionView.Inbox.Approvals',
      'Crombolo.SectionView.Inbox.Entries',
      'Crombolo.SectionView.Inbox.Received',
    ],
    open: (page) => at(page, '/crombolo/section/inbox/view/items', 'crombolo-inbox'),
  },
  {
    name: 'Insights',
    covers: [
      'Crombolo.Section.Insights',
      'Crombolo.SectionSidebarApp.Insights',
      'Crombolo.SectionView.Insights.Searches',
    ],
    open: (page) => at(page, '/crombolo/section/insights', 'crombolo-insights-tree'),
  },
  {
    name: 'Releases',
    covers: ['Crombolo.Section.Releases', 'Crombolo.SectionLayout.Releases'],
    open: (page) => at(page, '/crombolo/section/releases', 'crombolo-releases-section'),
  },
  {
    name: 'New release',
    covers: [],
    open: (page) => at(page, '/crombolo/section/releases?new=1', 'crombolo-releases-section'),
  },
  {
    name: 'Top pages',
    covers: ['Crombolo.SectionView.Insights.TopPages'],
    open: async (page) => {
      await counted(page)
      return at(page, '/crombolo/section/insights/view/top-pages', 'crombolo-top-pages')
    },
    close: uncounted,
  },
  {
    name: 'Analytics',
    covers: ['Crombolo.Dashboard.Analytics'],
    open: async (page) => {
      await counted(page)
      return at(page, `${SETTINGS}/analytics`, 'crombolo-analytics-settings')
    },
    close: uncounted,
  },
  {
    name: 'Analytics, Counting, several websites',
    covers: [],
    open: async (page) => {
      await counted(page)
      await twoWebsites(page)
      const selector = await at(page, `${SETTINGS}/analytics`, 'crombolo-analytics-settings')
      await page.locator(selector).getByRole('tab', { name: 'Counting' }).click()
      return selector
    },
    close: uncounted,
  },
  {
    name: 'Top pages, several websites',
    covers: [],
    open: async (page) => {
      await counted(page)
      await twoWebsites(page)
      return at(page, '/crombolo/section/insights/view/top-pages', 'crombolo-top-pages')
    },
    close: uncounted,
  },
  {
    name: 'Analytics, no tool connected',
    covers: [],
    open: (page) => at(page, `${SETTINGS}/analytics`, 'crombolo-analytics-settings'),
  },
  {
    name: "A page's analytics",
    covers: ['Crombolo.WorkspaceView.Document.Analytics'],
    open: async (page, find) => {
      await counted(page)
      return at(
        page,
        `${DOCUMENT}/${await find.blocksPage()}/invariant/view/analytics`,
        'crombolo-analytics-tab',
      )
    },
    close: uncounted,
  },
  {
    name: 'Custom tables',
    covers: ['Crombolo.Section.Tables', 'Crombolo.SectionLayout.Tables'],
    // A section no group in the suite's site is given: the administrators have it for this alone.
    open: async (page, find) => {
      await find.section('Crombolo.Section.Tables', true)
      return at(page, '/crombolo/section/tables', 'crombolo-data-section')
    },
    close: async (page) => {
      await new Lookups(page).section('Crombolo.Section.Tables', false)
    },
  },
  {
    name: 'Members',
    covers: [
      'Crombolo.SectionSidebarApp.MembersSource',
      'Crombolo.CollectionView.Member.Table',
      'Crombolo.MenuItem.MemberTypes',
    ],
    open: async (page, find) => {
      await find.member()
      await page.goto('/crombolo/section/member-management')
      await page
        .locator('umb-section-sidebar')
        .getByRole('link', { name: 'Members', exact: true })
        .click()
      return 'crombolo-member-table'
    },
  },
  {
    name: 'A member',
    covers: [
      'Crombolo.WorkspaceFooterApp.MemberManaged',
      'Crombolo.WorkspaceInfoApp.Member.SignIns',
    ],
    open: async (page, find) =>
      at(
        page,
        `/crombolo/section/member-management/workspace/member/edit/${await find.member()}`,
        'umb-workspace-editor',
      ),
  },
  {
    name: "A member's fields the live site lacks",
    covers: ['Crombolo.WorkspaceFooterApp.MemberFieldsLacking'],
    open: async (page, find) => {
      const theme = await find.theme()
      await contentSiteAccount(page)
      await signInToContentSite(page)
      const member = await find.memberFieldLacking()
      await page.evaluate((alias) => {
        if (alias) localStorage.setItem('umb-theme-alias', alias)
      }, theme)
      await page.goto(
        `${CONTENT_SITE_URL}/crombolo/section/member-management/workspace/member/edit/${member}`,
      )
      await expect(page.locator('crombolo-members-lacking-line')).toContainText('"Berth"')
      return 'umb-workspace-editor'
    },
  },
  {
    name: 'A member group',
    covers: ['Crombolo.WorkspaceView.MemberGroup.Info'],
    open: async (page, find) =>
      at(
        page,
        `/crombolo/section/member-management/workspace/member-group/edit/${await find.memberGroup()}/view/info`,
        'crombolo-member-group-info',
      ),
  },
  {
    name: 'A page',
    covers: [
      'Crombolo.WorkspaceInfoApp.Document.Sharing',
      'Crombolo.WorkspaceInfoApp.Document.Translation',
      'Crombolo.WorkspaceInfoApp.Workspace',
      'Crombolo.WorkspaceInfoApp.ContentLocked',
      'Crombolo.WorkspaceFooterApp.EditConflict',
      'Crombolo.PropertyEditorUi.FormPicker',
    ],
    open: async (page, find) =>
      at(page, `${DOCUMENT}/${await find.document()}/invariant/view/info`, 'umb-workspace-editor'),
  },
  {
    name: "A page's history",
    covers: ['Crombolo.WorkspaceView.Document.History', 'Crombolo.WorkspaceView.Element.History'],
    open: async (page, find) =>
      at(
        page,
        `${DOCUMENT}/${await find.document()}/invariant/view/history`,
        'crombolo-history-tab',
      ),
  },
  {
    name: "A media item's history",
    covers: ['Crombolo.WorkspaceView.Media.History'],
    open: async (page, find) =>
      at(
        page,
        `/crombolo/section/media/workspace/media/edit/${await find.media()}/invariant/view/history`,
        'crombolo-media-history-tab',
      ),
  },
  {
    name: "A page's workflow, on its Info tab",
    covers: ['Crombolo.WorkspaceInfoApp.Document.Workflow'],
    open: async (page, find) => {
      await find.workflow(true)
      return at(
        page,
        `${DOCUMENT}/${await find.document()}/invariant/view/info`,
        'crombolo-workflow-info',
      )
    },
    close: (page) => new Lookups(page).workflow(false),
  },
  {
    name: 'Comments',
    covers: ['Crombolo.SidePanel.Comments'],
    open: async (page, find) => {
      await page.goto(`${DOCUMENT}/${await find.document()}`)
      await page.locator('umb-workspace-editor').waitFor()
      await page.getByRole('button', { name: 'Comments' }).first().click()
      return 'crombolo-comments-panel'
    },
  },
  {
    name: 'A page type',
    covers: [
      'Crombolo.WorkspaceView.*.Content',
      'Crombolo.WorkspaceFooterApp.ElementTypeHint',
      'Crombolo.WorkspaceFooterApp.ExtensionOwner',
    ],
    open: async (page, find) =>
      at(page, `${TYPE}/${await find.documentType()}/view/design`, 'crombolo-type-content-view'),
  },
  {
    name: "A page type's template",
    covers: ['Crombolo.WorkspaceView.DocumentType.Template'],
    open: async (page, find) =>
      at(page, `${TYPE}/${await find.documentType()}/view/template`, 'crombolo-type-template-view'),
  },
  {
    name: "A page type's source",
    covers: ['Crombolo.WorkspaceView.DocumentType.Source'],
    open: async (page, find) => {
      await page.goto(`${TYPE}/${await find.documentType()}/view/design`)
      await page.getByRole('button', { name: 'Source', exact: true }).click()
      return 'crombolo-type-source-view'
    },
  },
  {
    name: "A form's type's settings",
    covers: ['Crombolo.WorkspaceView.DocumentType.FormSettings'],
    open: async (page) => {
      await page.goto(NEW_FORM_TYPE)
      await page.locator('umb-workspace-editor').getByRole('tab', { name: 'Settings' }).click()
      return 'crombolo-form-type-settings'
    },
  },
  {
    name: "A form's field",
    covers: ['Crombolo.Modal.FormField'],
    open: async (page) => {
      await workInWorkspace(page)
      await page.goto(NEW_FORM_TYPE)
      await page.getByRole('button', { name: 'Add a field' }).click()
      return 'crombolo-form-field-modal'
    },
    close: workInMain,
  },
  {
    name: 'A picture',
    covers: ['Crombolo.WorkspaceInfoApp.Media.Access'],
    open: async (page, find) => {
      await page.goto(`/crombolo/section/content/media/workspace/media/edit/${await find.media()}`)
      await page.getByRole('tab', { name: 'Info' }).click()
      return 'crombolo-media-access-info'
    },
  },
  {
    name: "A picture's permissions",
    covers: ['Crombolo.Modal.MediaAccess'],
    open: async (page, find) => {
      await page.goto(`/crombolo/section/content/media/workspace/media/edit/${await find.media()}`)
      await settle(page)
      const permissions = page.getByText('Permissions', { exact: true }).filter({ visible: true })
      await expect(async () => {
        await page.getByRole('button', { name: 'Actions', exact: true }).click()
        await expect(permissions).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 15_000 })
      await permissions.click()
      return 'crombolo-media-access-modal'
    },
  },
  {
    name: 'A user group',
    covers: ['Crombolo.WorkspaceView.UserGroup.Editor'],
    open: async (page, find) =>
      at(
        page,
        `/crombolo/section/settings/users/workspace/user-group/edit/${await find.userGroup()}/view/details`,
        'crombolo-group-editor',
      ),
  },
  {
    // Story 650: Data Transfer, with Members' Import members.
    name: "A user group's Data Transfer",
    covers: ['Crombolo.WorkspaceView.UserGroup.Editor'],
    open: async (page, find) => {
      await page.goto(
        `/crombolo/section/settings/users/workspace/user-group/edit/${await find.userGroup()}/view/details`,
      )
      await page.getByRole('tab', { name: 'Data Transfer' }).click()
      await page.getByText('Import members to this site').waitFor()
      return 'crombolo-group-editor'
    },
  },
  {
    name: "A user's details",
    covers: ['Crombolo.WorkspaceView.User.DetailsWithHandle'],
    open: async (page, find) => {
      await page.goto(
        `/crombolo/section/settings/users/workspace/user/edit/${await find.user()}/view/details`,
      )
      await page.getByLabel('Handle', { exact: true }).waitFor()
      return 'crombolo-user-details'
    },
  },
  {
    name: "A user's details, their sign-in read only",
    covers: ['Crombolo.WorkspaceView.User.Details'],
    open: async (page, find) => {
      // An administrator may change anyone's, so the answer is one for someone who may not
      await page.route(/users-managed\?signIn=/, (route) => route.fulfill({ json: { signIn: [] } }))
      await page.goto(
        `/crombolo/section/settings/users/workspace/user/edit/${await find.user()}/view/details`,
      )
      return 'crombolo-user-details'
    },
    close: (page) => page.unroute(/users-managed\?signIn=/),
  },
  {
    name: "A user's tokens",
    covers: ['Crombolo.WorkspaceView.User.CliTokens'],
    open: async (page, find) =>
      at(
        page,
        `/crombolo/section/settings/users/workspace/user/edit/${await find.user()}/view/tokens`,
        'crombolo-cli-tokens-user',
      ),
  },
  {
    name: 'A webhook',
    covers: ['Crombolo.WorkspaceView.Webhook.Workflows'],
    open: async (page, find) =>
      at(
        page,
        `/crombolo/section/settings/workspace/webhook/edit/${await find.webhook()}/view/workflows`,
        'crombolo-webhook-workflows',
      ),
  },
  {
    name: 'A new extension',
    covers: [
      'Crombolo.Workspace.BundleEditor',
      'Crombolo.WorkspaceView.BundleEditor.Content',
      'Crombolo.WorkspaceView.BundleEditor.Types',
      'Crombolo.WorkspaceView.BundleEditor.Code',
      'Crombolo.WorkspaceView.BundleEditor.Language',
      'Crombolo.WorkspaceView.BundleEditor.Forms',
      'Crombolo.WorkspaceView.BundleEditor.Workflows',
      'Crombolo.WorkspaceView.BundleEditor.UserGroups',
    ],
    open: (page) =>
      at(page, `${SETTINGS}/bundles/created/package-builder/create`, 'crombolo-bundle-editor'),
  },
  {
    name: "An extension's pages",
    covers: ['Crombolo.Workspace.ExtensionRoot', 'Crombolo.PropertyEditorUi.FileBody'],
    open: (page) => at(page, `${SETTINGS}/extensions/installed`, 'crombolo-bundles-installed'),
  },
  {
    name: 'Site search',
    covers: [],
    open: (page) => at(page, `${SETTINGS}/search/site-search`, 'crombolo-site-searches-settings'),
  },
  {
    name: 'Synonyms',
    covers: ['Crombolo.Modal.Synonyms'],
    // The synonyms answer from the site's search engine, which the suite's site has none of.
    open: async (page) => {
      await page.route('**/crombolo/api/synonyms**', (route) =>
        route.fulfill({
          json: { takes: true, answering: true, locked: false, languages: ['en-US'], items: [] },
        }),
      )
      await workInWorkspace(page)
      await page.goto(`${SETTINGS}/search/synonyms`)
      await page.locator('crombolo-synonyms').getByRole('button', { name: 'Add synonyms' }).click()
      return 'crombolo-synonyms-modal'
    },
    close: async (page) => {
      await page.unroute('**/crombolo/api/synonyms**')
      await workInMain(page)
    },
  },
  {
    name: 'View as a group',
    covers: ['Crombolo.Modal.ViewAs'],
    open: async (page) => {
      await page.goto('/crombolo')
      await settle(page)
      await page.locator('crombolo-profile-menu #picture').click()
      await page.getByRole('menuitem', { name: 'View as' }).click()
      return 'crombolo-view-as-modal'
    },
  },
  {
    name: 'Your profile',
    covers: [
      'Crombolo.Section.Profile',
      'Crombolo.UserProfileApp.Appearance',
      'Crombolo.UserProfileApp.SigningIn',
      'Crombolo.UserProfileApp.SignedInDevices',
      'Crombolo.UserProfileApp.CliTokens',
      'Crombolo.UserProfileApp.Comments',
    ],
    open: async (page) => {
      await page.goto('/crombolo/section/profile')
      await page.locator('crombolo-signed-in-devices').waitFor()
      return 'crombolo-profile-card'
    },
  },
  {
    name: 'The menu your picture opens',
    covers: ['Crombolo.HeaderApp.Profile'],
    open: async (page) => {
      await page.goto('/crombolo/section/profile')
      await settle(page)
      await page.locator('crombolo-profile-menu #picture').click()
      return 'crombolo-profile-menu [role="menu"]'
    },
  },
  {
    name: 'A personalised part',
    covers: ['Crombolo.Modal.PersonalisedPart'],
    open: async (page) => {
      await workInWorkspace(page)
      await page.goto(
        '/crombolo/section/content/code/workspace/partial-view/create/parent/partial-view-root/null',
      )
      await page.locator('umb-code-editor').waitFor()
      await page.locator('#insert-button').click()
      await page.getByText('A personalised part', { exact: true }).filter({ visible: true }).click()
      return 'crombolo-personalised-part-modal'
    },
    close: workInMain,
  },
  {
    name: "Page tools, on a block's own fields",
    covers: ['Crombolo.Section.PageEditor', 'Crombolo.Modal.PageEditorBlock'],
    live: true,
    open: async (page, find) => {
      const key = await find.blocksPage()
      const entered = await page.request.get(`${API}/document/${key}/preview-url`)
      if (!entered.ok()) throw new Error(`preview: ${entered.status()}`)
      await page.goto(`/crombolo/preview?id=${key}`)
      const tools = page.getByRole('switch', { name: 'Page tools' })
      await tools.waitFor()
      if ((await tools.getAttribute('aria-checked')) !== 'true') await tools.click()
      const editor = page.frameLocator('iframe[title="Edit"]')
      await editor.locator('umb-block-list-entry').first().click()
      await editor.locator('crombolo-page-editor-block').getByRole('textbox').waitFor()
      return 'umb-preview'
    },
  },
  {
    name: "An item's languages",
    covers: [],
    open: async (page, find) => {
      const { item } = await find.leaflet()
      await page.goto(`${MEDIA}/${item}/da-DK`)
      await page.getByRole('button', { name: 'Languages' }).click()
      await page.getByText('Open in split view').first().waitFor()
      return 'crombolo-media-variant-selector'
    },
  },
  {
    name: 'Two languages side by side',
    covers: [],
    open: async (page, find) =>
      at(page, `${MEDIA}/${(await find.leaflet()).item}/en-US_&_da-DK`, '#variant-close'),
  },
  {
    name: 'A type that varies by language',
    covers: [],
    open: async (page, find) => {
      await page.goto(
        `/crombolo/section/content/structure/workspace/media-type/edit/${(await find.leaflet()).type}`,
      )
      await page.getByText('Varies by language').first().waitFor()
      return 'umb-content-type-design-editor-property'
    },
  },
  {
    name: 'The recycle bin',
    covers: ['Crombolo.MenuItem.*.RecycleBin', 'Crombolo.Workspace.*.RecycleBin'],
    open: async (page, find) => {
      await find.binnedPage()
      await page.goto('/crombolo/section/content/workspace/document-recycle-bin-root')
      await page.locator('crombolo-recycle-bin-list').getByRole('listitem').first().waitFor()
      return 'crombolo-recycle-bin-list'
    },
  },
  {
    name: 'A page in the recycle bin',
    covers: ['Crombolo.WorkspaceFooterApp.BackToBin'],
    open: async (page, find) => {
      await page.goto(`${DOCUMENT}/${await find.binnedPage()}`)
      await page.locator('crombolo-back-to-bin').getByRole('link').waitFor()
      return 'umb-workspace-editor'
    },
  },
  {
    name: 'A Library folder in the recycle bin',
    covers: ['Crombolo.WorkspaceView.ElementFolder.InBin'],
    open: async (page, find) => {
      await page.goto(
        `/crombolo/section/content/library/workspace/element-folder/edit/${await find.binnedFolder()}`,
      )
      await page.locator('crombolo-bin-folder').waitFor({ state: 'attached' })
      return 'umb-workspace-editor'
    },
  },
  {
    name: 'Where a deleted page is restored to',
    covers: ['Crombolo.Modal.RestoreFromBin'],
    open: async (page, find) => {
      await page.goto(`${DOCUMENT}/${await find.binnedPage()}`)
      await page
        .locator('umb-workspace-footer')
        .getByRole('button', { name: 'Restore', exact: true })
        .click()
      await page.locator('crombolo-restore-from-bin-modal').getByRole('radio').first().waitFor()
      return 'crombolo-restore-from-bin-modal'
    },
  },
  {
    name: "A terminal's sign-in",
    covers: [],
    open: (page) => at(page, '/crombolo/device', 'crombolo-device'),
  },
  {
    name: "An agent's sign-in",
    covers: [],
    open: async (page, find) => at(page, await find.agentRequest(), 'crombolo-agent'),
  },
  {
    name: "A push's approval",
    covers: [],
    open: (page) => at(page, '/crombolo/remote-approval?job=none', 'crombolo-remote-approval'),
  },
  {
    name: 'Sign-in',
    covers: [],
    signedOut: true,
    open: (page) => at(page, '/crombolo/login', 'crombolo-login, umb-auth-app, form'),
  },
]

/** The pages outside the back office, by their script in `packages/backoffice-host/assets`. */
export const OUTSIDE = {
  'login.js': 'Sign-in',
  'device.js': "A terminal's sign-in",
  'agent.js': "An agent's sign-in",
  'remote-approval.js': "A push's approval",
} as const
