/**
 * Boots crombolo for the browser suite on a throwaway copy of apps/site: its
 * schema and views, a fresh SQLite file, a known admin password.
 */
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  BUNDLE_SCHEMA_VERSION,
  packageInRoot,
  prepareRoot,
  recordExtension,
} from '@crombolo/backoffice-host'
import { sampleCommerce } from '@crombolo/commerce-sample'
import { componentMiddleware } from '@crombolo/common'
import { COMMERCE_CART_TYPE_KEY } from '@crombolo/core'
import {
  ChangeSourceRepository,
  ContentTypeRepository,
  DEFAULT_DATA_TYPES,
  DocumentRepository,
  FormEntryRepository,
  JobRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { googleAnalytics } from '@crombolo/google-analytics'
import { plausible } from '@crombolo/plausible'
import { setActionFormSigner } from '@crombolo/render'
import {
  createServer,
  extensionRootKey,
  loadConfig,
  localBundleAdmin,
  type PackageInstaller,
  VERSION,
} from '@crombolo/server'
import { writeKit } from '../../packages/cli/src/support/commerce-kit.ts'
import { decisionCarried, ENTRY_DECIDED_JOB } from '../../packages/server/src/entry-decisions.ts'
import { formSigningSecret } from '../../packages/server/src/signing.ts'
import { signActionForm } from '../../packages/server/src/site-forms.ts'
import { addFixture, packDirectory } from '../support/bundles.ts'
import { formsExtension, formsGrant } from '../support/forms-extension.ts'
import { serveGoogle, serviceAccount } from '../support/google-analytics.ts'
import { signIn, V1 } from '../support/harness.ts'
import { inMain } from '../support/in-main.ts'
import { writeFiles } from '../support/schema-files.ts'
import { formFiles } from '../support/site-forms.ts'
import { seedBlockProblem } from './blocks/seed.ts'
import { writeBlockSite } from './blocks/site.ts'
import {
  BLOCK_ONLY_ELEMENT_TYPE,
  BROWSER_ADMIN,
  CHANGE_SWITCH,
  CLOSED_SITE_HOME,
  CONTACT_FORM,
  EXTENSION_ROOT_CHILD,
  EXTENSION_SITE_NAME,
  FAILED_BOOKINGS,
  GOOGLE_URL,
  MEMBER_DIRECTORY,
  MEMBERS_CONTENT_SITE,
  MEMBERS_SOURCE_SWITCH,
  MERGE_ONLY_SCREEN_PAGE,
  PLAUSIBLE_URL,
  SITE_ATTENTION,
} from './fixtures.ts'
import { serveHostSite } from './host-site.ts'
import { servePlausible } from './plausible.ts'

const repo = join(import.meta.dir, '../..')
mkdirSync(join(repo, 'output'), { recursive: true })

/**
 * Sweeps the sites earlier runs left behind.
 *
 * `stop` below removes this run's copy, but only on SIGTERM and SIGINT — a
 * SIGKILL, a crash, or Playwright giving up on the web server leaves one. Each is
 * a few megabytes, mostly SQLite WAL, and they accumulate silently because
 * `output/` is gitignored: 273 of them, 1.1 GB, had collected before anyone
 * looked. On a CI runner the same leak is disk pressure during the run.
 */
for (const entry of readdirSync(join(repo, 'output'), { withFileTypes: true })) {
  if (entry.isDirectory() && entry.name.startsWith('browser-site-'))
    rmSync(join(repo, 'output', entry.name), { recursive: true, force: true })
}

const root = mkdtempSync(join(repo, 'output', 'browser-site-'))
cpSync(join(repo, 'apps/site/schema'), join(root, 'schema'), { recursive: true })
cpSync(join(repo, 'apps/site/components'), join(root, 'components'), { recursive: true })

const SCHEMA = '@crombolo/crombolo/schema'
const pages = join(root, 'components', 'content-types')
const blocks = join(root, 'components', 'content-types')
mkdirSync(blocks, { recursive: true })

// Story 645: an action module, for Components' Actions row and its screen.
mkdirSync(join(root, 'components', 'actions'), { recursive: true })
writeFileSync(
  join(root, 'components', 'actions', 'notes.ts'),
  `import { ok } from '@crombolo/common'
import { onApproved } from '@crombolo/crombolo/server'
import { steppedBooking } from '../content-types/steppedBooking.type.ts'

export function save() {
  return ok('saved')
}

export function remove() {
  return ok('removed')
}

// Story 745: what runs once a stepped booking is approved.
export const booked = onApproved(steppedBooking, () => {})
`,
)

mkdirSync(join(root, 'components', 'forms'), { recursive: true })
mkdirSync(join(root, 'schema'), { recursive: true })
writeFiles(root, {
  // One for the form picker, and one that waits for approval, for the Inbox.
  ...formFiles('contactEnquiry', {
    key: CONTACT_FORM,
    name: 'Write to the cove',
    fields: [
      ['visitorName', 'textstring', 'Name', 'mandatory: true'],
      ['visitorEmail', 'email', 'Email', 'mandatory: true'],
      ['topic', 'dropdown', 'Subject', "choices: ['Your order', 'Trade and allocation']"],
      ['company', 'textstring', 'Company'],
      ['phone', 'textstring', 'Phone'],
      ['message', 'textarea', 'Message', 'mandatory: true'],
      ['consent', 'trueFalse', 'You may keep this'],
    ],
  }),
  ...formFiles('tableReservations', {
    name: 'Table reservations',
    reviewed: true,
    fields: [
      ['notes', 'textarea', 'Anything else?'],
      ['guest', 'textstring', 'Your name'],
      ['phone', 'textstring', 'Telephone', 'sensitive: true'],
    ],
  }),
  // What a Library form is since 0.109.0 (story 751): an element that shows a form.
  'components/content-types/formBlock.type.ts': `import { blockType, formPicker, textstring } from '${SCHEMA}'

export const formBlock = blockType({
  name: 'Form block',
  allowInLibrary: true,
  properties: {
    form: { type: formPicker, name: 'Form' },
    heading: { type: textstring, name: 'Heading' },
  },
})
`,
  'components/content-types/formBlock.tsx': `import { Form } from '@crombolo/crombolo'

export default ({ content }) => <section><h2>{content.text('heading')}</h2><Form form={content.value('form')} /></section>
`,
})
writeFileSync(
  join(pages, 'contactFormTest.type.ts'),
  `import { formPicker, pageType } from '${SCHEMA}'

export const contactFormTest = pageType({
  name: 'Contact form test',
  allowAtRoot: true,
  tabs: [{ name: 'Form', properties: { enquiryForm: { type: formPicker, name: 'Form' } } }],
})
`,
)
writeFileSync(
  join(pages, 'contactFormTest.tsx'),
  `import { Form } from '@crombolo/crombolo'

export default function ContactFormTest({ model }) {
  const form = model.value('enquiryForm')
  return <main>{form ? <Form form={form} /> : null}</main>
}
`,
)

// Story 741: a form as a component, in three steps, the second only for a business.
writeFileSync(
  join(pages, 'steppedBooking.type.ts'),
  `import { dropdown, formType, textarea, textstring } from '${SCHEMA}'

export const steppedBooking = formType({
  name: 'Stepped booking',
  requiresApproval: true,
  properties: {
    guest: { type: textstring, name: 'Guest', mandatory: true },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
    company: {
      type: textstring,
      name: 'Company',
      mandatory: true,
      showWhen: { field: 'occasion', equals: 'Business' },
    },
    notes: { type: textarea, name: 'Notes' },
  },
})
`,
)
writeFileSync(
  join(root, 'components', 'forms', 'steppedBookings.tsx'),
  `import { defineForm, FormStep } from '@crombolo/crombolo'
import { steppedBooking } from '../content-types/steppedBooking.type.ts'

export const SteppedBookings = defineForm(
  { name: 'Stepped bookings', type: steppedBooking },
  ({ fields, submit }) => (
    <>
      <FormStep title="Who is coming">{fields.guest}{fields.occasion}</FormStep>
      <FormStep title="Your business">{fields.company}</FormStep>
      <FormStep title="Anything else">{fields.notes}</FormStep>
      {submit('Book')}
    </>
  ),
)
`,
)

// A content type with a property for every built-in data type, for the
// editor-coverage tests, and a view that renders a crop of its image picker.
const editors = DEFAULT_DATA_TYPES.filter((d) => d.editorAlias !== 'Umbraco.ListView')
writeFileSync(
  join(pages, 'everyEditor.type.ts'),
  `import { pageType, ${editors.map((d) => d.alias).join(', ')} } from '${SCHEMA}'

export const everyEditor = pageType({
  name: 'Every editor',
  allowAtRoot: true,
  properties: {
${editors.map((d) => `    ${d.alias}: { type: ${d.alias}, name: ${JSON.stringify(d.name)} },\n`).join('')}  },
})
`,
)
writeFileSync(
  join(pages, 'everyEditor.tsx'),
  `export default async function EveryEditor({ model }) {
  const hero = await model.value('imageMediaPicker')
  return <main><h1>{model.name}</h1><img class="hero" src={hero?.cropUrl({ width: 40, height: 40 })} /></main>
}
`,
)

// A page that varies by culture, for the two-language tests
writeFileSync(
  join(pages, 'variantPage.type.ts'),
  `import { pageType, textstring } from '${SCHEMA}'

export const variantPage = pageType({
  name: 'Variant page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
)
writeFileSync(
  join(pages, 'variantPage.tsx'),
  `export default function VariantPage({ model, culture }) {
  return <main><h1>{model.name}</h1><p class="title">{model.text('title', { fallback: 'language' })}</p><i>{culture}</i></main>
}
`,
)

// An e-mail template
mkdirSync(join(root, 'components', 'emails'), { recursive: true })
writeFileSync(
  join(root, 'components', 'emails', 'receipt.tsx'),
  `import type { EmailProps } from '@crombolo/crombolo'
export default function Receipt({ form }: EmailProps) {
  return <p>{form.name}</p>
}
`,
)

// An element type that is not allowed in the Library, for the workspace hint.
// Written here rather than borrowed from the site: the backoffice rewrites the
// site's own schema whenever someone flips that toggle, and did — the type this
// test used to lean on has carried `allowInLibrary` since it was committed.
writeFileSync(
  join(blocks, 'blockOnly.type.ts'),
  `import { blockType, textstring } from '${SCHEMA}'

export const blockOnly = blockType({
  key: '${BLOCK_ONLY_ELEMENT_TYPE}',
  name: 'Block only',
  properties: { text: { type: textstring, name: 'Text' } },
})
`,
)

// A page with a block list of that element type, for the block alias test (story 253)
writeFileSync(
  join(root, 'components', 'data-types', 'aliasedBlocks.type.ts'),
  `import { dataType } from '${SCHEMA}'
import { blockOnly } from '../../components/content-types/blockOnly.type.ts'

export const aliasedBlocks = dataType({
  name: 'Aliased blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: blockOnly }],
})
`,
)
writeFileSync(
  join(pages, 'aliasedBlocksPage.type.ts'),
  `import { pageType } from '${SCHEMA}'
import { aliasedBlocks } from '../../components/data-types/aliasedBlocks.type.ts'

export const aliasedBlocksPage = pageType({
  name: 'Aliased blocks page',
  allowAtRoot: true,
  properties: { blocks: { type: aliasedBlocks, name: 'Blocks' } },
})
`,
)

// The block editors' site (story 456): a list, a grid with areas, a Single Block, rich text
// with blocks and a block that varies by culture.
writeBlockSite(root)

// A bundle with a side panel and its header toggle, for the side-panel test
// (story 182). The panel counts clicks, so a test can tell its state survived.
// Each fixture extension in a root of its own, recorded, as an install puts it (story 326).
prepareRoot(root, 'test-side-panel')
recordExtension(root, 'test-side-panel', { name: 'test-side-panel', version: '1.0.0' })
const sidePanel = packageInRoot(root, 'test-side-panel', 'test-side-panel')
mkdirSync(sidePanel, { recursive: true })
writeFileSync(
  join(root, 'package.json'),
  JSON.stringify({
    name: 'browser-site',
    private: true,
    dependencies: {
      // The shipped Redirects, linked from the workspace as a developer's is (stories 326, 329).
      '@crombolo/simple-redirects': 'workspace:*',
    },
  }),
)
mkdirSync(join(sidePanel, 'src', 'server'), { recursive: true })
writeFileSync(
  join(sidePanel, 'package.json'),
  JSON.stringify({
    name: 'test-side-panel',
    version: '1.0.0',
    type: 'module',
    exports: './src/server/index.js',
    peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
    crombolo: {
      bundleType: 'extension',
      id: 'test-side-panel',
      server: 'testSidePanel',
      schemaVersion: 6,
      // Its server half may reach this origin; the back office may not (stories 313, 431).
      permissions: {
        'http.outbound': { reason: 'Reads its notes', origins: ['https://notes.crombolo.test'] },
      },
      extensions: [
        {
          type: 'sidePanel',
          alias: 'Test.SidePanel.Notes',
          name: 'Notes',
          screen: 'notes',
          meta: { label: 'Notes', icon: 'icon-notepad', defaultWidth: 360, toggle: true },
        },
      ],
    },
  }),
)
// A screen it describes (story 431): a button that counts its clicks in the screen's state.
writeFileSync(
  join(sidePanel, 'src', 'server', 'index.js'),
  `import { button, screen } from '@crombolo/extension'

const draw = (count) => screen('Notes', [button('Clicked ' + count, 'count', { input: { count } })])

export function testSidePanel() {
  return {
    id: 'test-side-panel',
    section: 'site',
    capabilities: [],
    screens: {
      notes: {
        view: ({ state }) => ({ screen: draw(state.count ?? 0), state: { count: state.count ?? 0 } }),
        actions: {
          count: ({ state }) => ({ screen: draw(state.count + 1), state: { count: state.count + 1 } }),
        },
      },
    },
  }
}
`,
)

// Story 750: an extension with fields for a form's type, for the type designer.
for (const [name, fixture] of Object.entries(formsExtension())) addFixture(root, name, fixture)

// An extension whose Settings dashboard is a screen it describes (story 323): a
// table of rules with a confirmed Delete, and a form whose fields depend on a choice.
prepareRoot(root, 'test-screens')
recordExtension(root, 'test-screens', { name: 'test-screens', version: '1.0.0' })
const screens = packageInRoot(root, 'test-screens', 'test-screens')
mkdirSync(join(screens, 'src', 'server'), { recursive: true })
writeFileSync(
  join(screens, 'package.json'),
  JSON.stringify({
    name: 'test-screens',
    version: '1.0.0',
    type: 'module',
    exports: './src/server/index.js',
    peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
    crombolo: {
      bundleType: 'extension',
      id: 'test-screens',
      server: 'testScreens',
      schemaVersion: 6,
      permissions: {},
      extensions: [
        {
          type: 'dashboard',
          alias: 'Test.Dashboard.Screens',
          name: 'Test screens',
          screen: 'main',
          meta: { label: 'Test screens', pathname: 'test-screens' },
          conditions: [{ alias: 'Umb.Condition.SectionAlias', match: 'Umb.Section.Settings' }],
        },
      ],
    },
  }),
)
writeFileSync(
  join(screens, 'src', 'server', 'index.js'),
  `import { button, cell, field, form, row, screen, table } from '@crombolo/extension'

const draw = (rules) =>
  screen('Test screens', [
    table(['Rule'], rules.map((rule) => row(rule, [cell.code(rule)], [button('Delete', 'remove', { input: { rule }, confirm: 'Delete ' + rule + '?', look: 'danger' })]))),
    form(
      [
        field.choice('kind', 'Kind', [{ value: 'path', label: 'A path' }, { value: 'url', label: 'Another site' }]),
        field.text('rule', 'Rule', { required: true, visibleWhen: { field: 'kind', equals: 'path' } }),
        field.text('url', 'Address', { visibleWhen: { field: 'kind', equals: 'url' } }),
      ],
      { kind: 'path' },
      [button('Add', 'add', { submit: true, look: 'primary' })],
    ),
  ])

export function testScreens() {
  return {
    id: 'test-screens',
    section: 'settings',
    capabilities: [],
    screens: {
      main: {
        view: ({ state }) => ({ screen: draw(state.rules ?? ['/first']), state: { rules: state.rules ?? ['/first'] } }),
        actions: {
          add: ({ input, state }) => {
            const rules = [...state.rules, input.values.rule]
            return { screen: draw(rules), state: { rules }, notice: 'Added ' + input.values.rule }
          },
          remove: ({ input, state }) => {
            const rules = state.rules.filter((rule) => rule !== input.rule)
            return { screen: draw(rules), state: { rules }, notice: 'Deleted ' + input.rule }
          },
        },
      },
    },
  }
}
`,
)

// A section of the site's own (story 431): two places, the first with two screens its
// back-office code draws, one counting clicks so a test can tell its state is kept.
mkdirSync(join(root, 'backoffice'), { recursive: true })
writeFileSync(
  join(root, 'backoffice', 'review.ts'),
  `const words: string = 'Awaiting review'
class Review extends HTMLElement {
  count = 0
  connectedCallback() {
    if (this.button) return
    const heading = document.createElement('h1')
    heading.textContent = words
    this.button = document.createElement('button')
    this.button.textContent = 'Reviewed 0'
    this.button.addEventListener('click', () => {
      this.count += 1
      this.button.textContent = 'Reviewed ' + this.count
    })
    this.append(heading, this.button)
  }
  button?: HTMLButtonElement
}
customElements.define('site-review', Review)
export default Review
`,
)
// Code of the site's own as the back office starts (story 438): it says it ran.
writeFileSync(
  join(root, 'backoffice', 'start.ts'),
  "export const onInit = () => {\n  document.documentElement.dataset.siteStarted = 'yes'\n}\n",
)
// A panel of the site's own (story 437), beside every section for whoever holds its grant.
writeFileSync(
  join(root, 'backoffice', 'help.ts'),
  `class Help extends HTMLElement {
  connectedCallback() {
    this.innerHTML = '<h2>Help for staff</h2>'
  }
}
customElements.define('site-help', Help)
export default Help
`,
)
writeFileSync(
  join(root, 'backoffice', 'list.ts'),
  `class List extends HTMLElement {
  connectedCallback() {
    this.innerHTML = '<h1>Every record</h1>'
  }
}
customElements.define('site-list', List)
export default List
`,
)

// A section that follows the person's workspace itself (story 553): it reads the workspace
// through `@crombolo/crombolo/workspace`, chooses one by key, and counts the switches it hears.
writeFileSync(
  join(root, 'backoffice', 'tasks.ts'),
  `import { chooseWorkspace, currentWorkspace, WORKSPACE_CHOSEN } from '@crombolo/crombolo/workspace'
class Tasks extends HTMLElement {
  heard = 0
  connectedCallback() {
    if (this.childElementCount > 0) return
    const shown = document.createElement('p')
    shown.dataset.mark = 'in'
    const followed = document.createElement('p')
    followed.dataset.mark = 'followed'
    const said = document.createElement('p')
    said.dataset.mark = 'said'
    const key = document.createElement('input')
    key.setAttribute('aria-label', 'Workspace key')
    const choose = document.createElement('button')
    choose.textContent = 'Choose'
    const draw = () => {
      shown.textContent = 'In ' + (currentWorkspace()?.name ?? 'no workspace')
      followed.textContent = 'Followed ' + this.heard
    }
    window.addEventListener(WORKSPACE_CHOSEN, () => {
      this.heard += 1
      draw()
    })
    choose.addEventListener('click', () =>
      chooseWorkspace(key.value).then(
        (chosen) => {
          said.textContent = 'Chose ' + chosen.name
        },
        (error) => {
          said.textContent = error.message
        },
      ),
    )
    this.append(shown, followed, key, choose, said)
    draw()
  }
}
customElements.define('site-tasks', Tasks)
export default Tasks
`,
)

// Story 785: a panel of the site's own that publishes through `@crombolo/crombolo/publishing`,
// on this site and the one whose Main takes changes only from a workspace; publishing.browser.ts.
const PUBLISHING_PANEL = `import {
  publishWorkspace,
  publish,
  saveDraft,
  schedule,
  unpublish,
} from '@crombolo/crombolo/publishing'
class Publishing extends HTMLElement {
  connectedCallback() {
    if (this.childElementCount > 0) return
    const field = (label: string) => {
      const input = document.createElement('input')
      input.setAttribute('aria-label', label)
      return input
    }
    const page = field('Page key')
    const title = field('Title')
    const at = field('At')
    const workspace = field('Workspace key')
    const said = document.createElement('output')
    said.dataset.mark = 'answer'
    const button = (label: string, run: () => Promise<unknown>) => {
      const it = document.createElement('button')
      it.textContent = label
      it.addEventListener('click', () => {
        said.textContent = ''
        run().then(
          (answer) => {
            said.textContent = JSON.stringify(answer)
          },
          (error) => {
            said.textContent = 'Threw ' + error.message
          },
        )
      })
      return it
    }
    const typed = () => ({
      values: [{ alias: 'title', culture: null, segment: null, value: title.value }],
      variants: [{ culture: null, segment: null, name: title.value }],
    })
    this.append(
      page,
      title,
      at,
      workspace,
      button('Save draft', () => saveDraft(page.value, title.value ? { values: typed() } : {})),
      button('Save aside', () =>
        saveDraft(page.value, { values: typed(), into: { name: workspace.value } }),
      ),
      button('Publish', () => publish(page.value)),
      button('Try publish', () => publish(page.value, { dryRun: true })),
      button('Schedule', () => schedule(page.value, { publishAt: at.value })),
      button('Unpublish', () => unpublish(page.value)),
      button('Publish workspace', () => publishWorkspace(workspace.value)),
      said,
    )
  }
}
customElements.define('site-publishing', Publishing)
export default Publishing
`
writeFileSync(join(root, 'backoffice', 'publishing.ts'), PUBLISHING_PANEL)
const PUBLISHING_PANEL_CONFIG = {
  alias: 'publishing',
  label: 'Publishing',
  icon: 'icon-globe',
  module: './backoffice/publishing.ts',
}

// Links the site "e-mails", for the invitation and password-reset tests to follow
const LINKS = join(repo, 'output', 'browser-links.jsonl')
writeFileSync(LINKS, '')

const port = Number(Bun.env.CROMBOLO_BROWSER_PORT ?? 3210)
servePlausible(port + 7)
const googleAccount = serviceAccount()
serveGoogle(googleAccount.publicKey, port + 9)
const server = await createServer(
  loadConfig(
    {
      port,
      sqliteFile: join(root, 'site.sqlite'),
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      adminLogin: BROWSER_ADMIN.login,
      adminPassword: BROWSER_ADMIN.password,
      development: true,
      // Development would otherwise send `no-cache` for every vendored asset, so
      // the browser would re-fetch all ~6,500 modules of the client on each of the
      // forty-odd sign-ins this suite performs. That is enough to exhaust Chromium
      // on a CI runner: it starts refusing requests with ERR_INSUFFICIENT_RESOURCES,
      // the module graph fails to link, and every test after it fails for a reason
      // that has nothing to do with the test. This process vendors once and never
      // re-vendors, so the hashed path is safe to cache.
      immutableAssets: true,
      allowPasswordReset: true,
      // Story 384: the workspace switch, at the head of Content; Main is as before until one is chosen.
      workspaces: true,
      // Story 770: middleware.browser.ts makes some.
      middleware: { request: [componentMiddleware()] },
      // Story 445: members this client creates are kept by it; members-managed.browser.ts makes it.
      // Story 444: the second site below says who acted; members-elsewhere.browser.ts makes its account.
      // Story 733: the page a reset's link opens; scratch-journey.browser.ts makes it.
      members: {
        managedBy: [MEMBER_DIRECTORY.id],
        actorsFrom: [MEMBERS_CONTENT_SITE.id],
        resetPasswordPage: '/tester-account',
      },
      // Story 542: the content site below reads these members through this site's remote.
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'content',
      },
      // Stories 602 and 625: Plausible and Google Analytics, stand-ins on this machine; set up only
      // by the tests that use them.
      analytics: {
        tools: [
          plausible({ address: PLAUSIBLE_URL, key: 'stand-in-key' }),
          googleAnalytics({ address: GOOGLE_URL, key: googleAccount.json }),
        ],
      },
      allowPrivateAddresses: true,
      // Seals the site's own signing key, which Trusted signers lists (story 316).
      secretKey: 'browser-suite-secret-key-that-is-long-enough-0123',
      // Story 726: the site's code writes pages as this API user; interceptable-scratch.browser.ts.
      apiClient: { id: 'crombolo-back-office-site-code', secret: 'browser-suite-site-code-secret' },
      content: { actAs: 'crombolo-back-office-site-code' },
      backoffice: {
        panels: [
          { alias: 'help', label: 'Help', icon: 'icon-help', module: './backoffice/help.ts' },
          PUBLISHING_PANEL_CONFIG,
        ],
        entryPoints: ['./backoffice/start.ts'],
        sections: [
          {
            alias: 'observations',
            label: 'Observations',
            places: [
              {
                alias: 'records',
                label: 'Records',
                menu: [
                  { alias: 'review', label: 'Awaiting review', module: './backoffice/review.ts' },
                  { alias: 'all', label: 'All records', module: './backoffice/list.ts' },
                ],
              },
              {
                alias: 'species',
                label: 'Species',
                menu: [{ alias: 'list', label: 'Species', module: './backoffice/list.ts' }],
              },
            ],
          },
          {
            alias: 'tasks',
            label: 'Tasks',
            followsWorkspace: true,
            places: [
              {
                alias: 'board',
                label: 'Board',
                menu: [{ alias: 'mine', label: 'My tasks', module: './backoffice/tasks.ts' }],
              },
            ],
          },
        ],
      },
      // The site's code grants what each asks for, so it runs (story 310).
      extensions: {
        'test-side-panel': {
          grant: ['http.outbound'],
          origins: ['https://notes.crombolo.test'],
        },
        'test-screens': { grant: [] },
        ...formsGrant(),
        redirects: { grant: ['redirects.read', 'redirects.write', 'content.read'] },
      },
      sendUserLink: async (message) => {
        appendFileSync(
          LINKS,
          `${JSON.stringify({ email: message.to.email, kind: message.kind, link: message.link })}\n`,
        )
      },
    },
    root,
  ),
)
// Story 745: bookings approved whose next step has used up its tries; entries.browser.ts tries
// one again, another at each of its own tries.
{
  const entries = new FormEntryRepository(server.db)
  const jobs = new JobRepository(server.db)
  for (const guest of FAILED_BOOKINGS) {
    const { id } = await entries.create({
      formKey: 'steppedBookings',
      formAlias: 'steppedBookings',
      culture: 'en-US',
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'guest', values: [guest], sensitive: false }],
    })
    const decided = await entries.decide(id, 'approved')
    if (!decided) throw new Error('A booking could not be approved.')
    const job = await jobs.enqueue({
      owner: 'site',
      name: ENTRY_DECIDED_JOB,
      payload: decisionCarried(decided.entry),
      maxAttempts: 5,
      queuedBy: 'the browser suite',
      runAt: new Date('2100-01-01'),
    })
    await jobs.fail({ id: job, claimedBy: null }, 'Refused: The table was taken.', undefined)
  }
}
// Administrators are given the site's section, as a group is in Users (story 431).
{
  const groups = new UserGroupRepository(server.db)
  const admin = await groups.byAlias('admin')
  if (admin)
    await groups.save({
      ...admin,
      sections: [
        ...new Set([
          ...admin.sections,
          'Site.Section.observations',
          'Site.Section.tasks',
          'Site.Panel.help',
          'Site.Panel.publishing',
        ]),
      ],
    })
}
await seedBlockProblem(server.db, server.schema.nodeState)
// Story 470: a second language from the start, so every spec sees the same two-language site.
{
  const admin = await signIn(server, {
    username: BROWSER_ADMIN.login,
    password: BROWSER_ADMIN.password,
  })
  const danish = await admin.post(`${V1}/language`, {
    isoCode: 'da-DK',
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: 'en-US',
  })
  if (danish.status !== 201) throw new Error(`Danish was not added: ${danish.status}`)
}
Bun.serve(server.serveOptions)
console.log(`browser suite server on http://localhost:${port} (site ${root})`)

// Story 461: the content site reaches the suite's server through this, which
// members-elsewhere.browser.ts makes fail and answer again (`MEMBERS_SOURCE_SWITCH`).
const membersFront = { down: false }

/** Story 1149: a page's title changed in one step, as `CHANGE_SWITCH` is asked. */
async function changeInOneStep(asked: {
  name: string
  page: string
  title: string
  from?: string
}) {
  const admin = await signIn(server, {
    username: BROWSER_ADMIN.login,
    password: BROWSER_ADMIN.password,
  })
  const { id, name } = await admin.json<{ id: string; name: string }>(`${V1}/user/current`)
  const { change } = await server.inOneStep(
    { name: asked.name, owner: { key: id, name } },
    async (workspace) => {
      const headers = { 'crombolo-workspace': workspace.key }
      const read = await admin.call(`${V1}/document/${asked.page}`, { headers })
      const { template, values, variants } = (await read.json()) as {
        template: unknown
        values: Array<{ alias: string; value: unknown }>
        variants: Array<{ culture: string | null; segment: string | null; name: string }>
      }
      const saved = await admin.call(`${V1}/document/${asked.page}`, {
        method: 'PUT',
        headers: {
          ...headers,
          'content-type': 'application/json',
          'if-match': read.headers.get('etag') ?? '*',
        },
        body: JSON.stringify({
          template,
          values: [
            ...values.filter((v) => v.alias !== 'title'),
            { alias: 'title', culture: null, segment: null, value: asked.title },
          ],
          variants: variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
        }),
      })
      if (!saved.ok) throw new Error(await saved.text())
    },
  )
  if (!change) throw new Error('Nothing was changed.')
  if (asked.from) {
    await new WorkspaceRepository(server.db).setStaged(change.id, [
      { key: crypto.randomUUID(), name: asked.name },
    ])
    await new ChangeSourceRepository(server.db).staged(change.id, asked.from, '{}')
  }
  return change.key
}
Bun.serve({
  port: port + 5,
  hostname: 'localhost',
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === MEMBERS_SOURCE_SWITCH && request.method === 'POST') {
      membersFront.down = (await request.text()) === 'down'
      return new Response(null, { status: 204 })
    }
    if (url.pathname === CHANGE_SWITCH && request.method === 'POST')
      return Response.json({ key: await changeInOneStep(await request.json()) })
    if (membersFront.down) return new Response('Service Unavailable', { status: 503 })
    return fetch(new Request(`http://localhost:${port}${url.pathname}${url.search}`, request))
  },
})

// Story 444: a second site, content made here and members held by the suite's server.
const contentRoot = mkdtempSync(join(repo, 'output', 'browser-site-'))
cpSync(join(repo, 'apps/site/schema'), join(contentRoot, 'schema'), { recursive: true })
cpSync(join(repo, 'apps/site/components'), join(contentRoot, 'components'), { recursive: true })
const contentSite = await createServer(
  loadConfig(
    {
      port: port + 1,
      sqliteFile: join(contentRoot, 'site.sqlite'),
      schemaDir: join(contentRoot, 'schema'),
      componentsDir: join(contentRoot, 'components'),
      mediaDir: join(contentRoot, 'media'),
      adminLogin: BROWSER_ADMIN.login,
      adminPassword: BROWSER_ADMIN.password,
      development: true,
      immutableAssets: true,
      liveSite: { address: `http://localhost:${port + 5}`, client: MEMBERS_CONTENT_SITE },
      backoffice: { liveSite: { attention: () => SITE_ATTENTION } },
    },
    contentRoot,
  ),
)
Bun.serve(contentSite.serveOptions)
console.log(`its content site on http://127.0.0.1:${port + 1} (site ${contentRoot})`)

// Story 446: a third, open only to its back-office users; site-access.browser.ts signs in to it.
const closedRoot = mkdtempSync(join(repo, 'output', 'browser-site-'))
cpSync(join(repo, 'apps/site/schema'), join(closedRoot, 'schema'), { recursive: true })
cpSync(join(repo, 'apps/site/components'), join(closedRoot, 'components'), { recursive: true })
const closedSite = await createServer(
  loadConfig(
    {
      port: port + 2,
      siteName: 'Closed',
      siteAccess: 'users',
      sqliteFile: join(closedRoot, 'site.sqlite'),
      schemaDir: join(closedRoot, 'schema'),
      componentsDir: join(closedRoot, 'components'),
      mediaDir: join(closedRoot, 'media'),
      adminLogin: BROWSER_ADMIN.login,
      adminPassword: BROWSER_ADMIN.password,
      development: true,
      immutableAssets: true,
    },
    closedRoot,
  ),
)
// A published home page, so a visitor signed in is brought back to a page the site shows.
{
  const admin = await signIn(closedSite, {
    username: BROWSER_ADMIN.login,
    password: BROWSER_ADMIN.password,
  })
  const types = await admin.json<{ items: Array<{ id: string; name: string }> }>(
    `${V1}/document-type/allowed-at-root?skip=0&take=10`,
  )
  const home = types.items.find((t) => t.name === 'Home Page') as { id: string }
  const { defaultTemplate } = await admin.json<{ defaultTemplate: { id: string } | null }>(
    `${V1}/document-type/${home.id}`,
  )
  await inMain(admin, async (main) => {
    const created = await main.post(`${V1}/document`, {
      documentType: { id: home.id },
      template: defaultTemplate,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: CLOSED_SITE_HOME }],
      variants: [{ culture: null, segment: null, name: CLOSED_SITE_HOME }],
    })
    if (created.status !== 201)
      throw new Error(`The closed site's home page was not made: ${await created.text()}`)
  })
}
Bun.serve(closedSite.serveOptions)
console.log(`its closed site on http://127.0.0.1:${port + 2} (site ${closedRoot})`)

// Story 459: a fourth site, with an extension that owns /shop and a `web` node beside it;
// extension-root.browser.ts. Installed as the CLI installs one: the Marketplace needs a
// registry, which the suite has not got.
const shopRoot = mkdtempSync(join(repo, 'output', 'browser-site-'))
cpSync(join(repo, 'apps/site/schema'), join(shopRoot, 'schema'), { recursive: true })
cpSync(join(repo, 'apps/site/components'), join(shopRoot, 'components'), { recursive: true })
writeFileSync(join(shopRoot, 'package.json'), JSON.stringify({ name: 'shop-site', private: true }))
writeFileSync(
  join(shopRoot, 'components', 'content-types', 'shopRoot.type.ts'),
  `import { pageType } from '${SCHEMA}'
import { contentPage } from './contentPage.type.ts'
import { homePage } from './homePage.type.ts'

export const shopRoot = pageType({
  name: 'Shop root',
  compositions: [homePage],
  get allowChildren() {
    return [contentPage]
  },
})
`,
)
const shopPackage = join(shopRoot, 'package-test-shop')
mkdirSync(join(shopPackage, 'src', 'server'), { recursive: true })
writeFileSync(
  join(shopPackage, 'package.json'),
  JSON.stringify({
    name: 'test-shop',
    version: '1.0.0',
    type: 'module',
    keywords: ['crombolo-extension'],
    exports: { '.': './src/server/index.js' },
    files: ['src'],
    peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
    crombolo: {
      id: 'test-shop',
      name: 'Shop',
      bundleType: 'extension',
      server: 'testShop',
      schemaVersion: BUNDLE_SCHEMA_VERSION,
      migrations: 'compatible',
      root: { path: '/shop', type: 'shopRoot' },
      permissions: {
        'routes.public': 'Answers under /shop',
        'data.tables': 'Keeps what visitors send',
      },
    },
  }),
)
writeFileSync(
  join(shopPackage, 'src', 'server', 'index.js'),
  `import { defineBundleTables, route } from '@crombolo/extension'

export function testShop() {
  return {
    id: 'test-shop',
    section: 'site',
    capabilities: [],
    tables: defineBundleTables('test-shop', [
      { name: 'entries', release: '1.0.0', up: (s) => s.createTable('entry', { id: s.uuid().primaryKey(), text: s.text() }) },
    ]),
    routes: [
      route('/shop/entries', {
        GET: async (_r, { bundle }) => Response.json((await bundle.database.selectFrom('entry').select('text').execute()).map((row) => row.text)),
        POST: async (request, { bundle }) => {
          await bundle.database.insertInto('entry').values({ id: crypto.randomUUID(), text: await request.text() }).execute()
          return Response.json({ ok: true })
        },
      }),
    ],
  }
}
`,
)
const shopTarball = join(shopRoot, 'test-shop-1.0.0.tgz')
writeFileSync(shopTarball, packDirectory(shopPackage))
const shopConfig = (role?: 'web') =>
  loadConfig(
    {
      port: role ? port + 4 : port + 3,
      ...(role ? { role } : {}),
      siteName: EXTENSION_SITE_NAME,
      sqliteFile: join(shopRoot, 'site.sqlite'),
      schemaDir: join(shopRoot, 'schema'),
      componentsDir: join(shopRoot, 'components'),
      mediaDir: join(shopRoot, 'media'),
      adminLogin: BROWSER_ADMIN.login,
      adminPassword: BROWSER_ADMIN.password,
      development: true,
      immutableAssets: true,
      workspaces: true,
      // Plain http at 127.0.0.1, where a request outside the page won't send a Secure cookie.
      secureCookies: false,
    },
    shopRoot,
  )
{
  // First boot makes the database and a published Home for the root to go under.
  const first = await createServer(shopConfig())
  const admin = await signIn(first, {
    username: BROWSER_ADMIN.login,
    password: BROWSER_ADMIN.password,
  })
  const types = await admin.json<{ items: Array<{ id: string; name: string }> }>(
    `${V1}/document-type/allowed-at-root?skip=0&take=10`,
  )
  const homeType = types.items.find((t) => t.name === 'Home Page') as { id: string }
  await inMain(admin, async (main) => {
    const made = await main.post(`${V1}/document`, {
      documentType: { id: homeType.id },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Home' }],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    })
    if (made.status !== 201)
      throw new Error(`The shop site's home page was not made: ${await made.text()}`)
  })

  // What `bun add` does in the extension's root: the package lands in its node_modules.
  const install: PackageInstaller = async (action, specifier, where) => {
    const json = JSON.parse(await Bun.file(join(where, 'package.json')).text())
    json.dependencies ??= {}
    if (action === 'add') {
      cpSync(shopPackage, join(where, 'node_modules', 'test-shop'), { recursive: true })
      json.dependencies['test-shop'] = specifier
    }
    writeFileSync(join(where, 'package.json'), JSON.stringify(json))
    return { ok: true, output: '' }
  }
  const bundles = await localBundleAdmin(first.db, first.config, { install })
  const installed = await bundles.install(
    { id: null, name: 'browser suite', email: null, isAdmin: true, source: 'cli' },
    { name: shopTarball, file: true, grant: ['routes.public', 'data.tables'] },
  )
  if (!installed.ok) throw new Error(`The shop extension did not install: ${installed.message}`)

  // A page under its root, so removing it says how many go with it.
  const childType = (await new ContentTypeRepository(first.db).byAlias('contentPage'))?.key
  await inMain(admin, async (main) => {
    const child = await main.post(`${V1}/document`, {
      documentType: { id: childType },
      template: null,
      parent: { id: extensionRootKey('test-shop') },
      values: [{ alias: 'title', culture: null, segment: null, value: EXTENSION_ROOT_CHILD }],
      variants: [{ culture: null, segment: null, name: EXTENSION_ROOT_CHILD }],
    })
    if (child.status !== 201)
      throw new Error(`The page under the shop's root was not made: ${await child.text()}`)
  })
  await first.close()
}
// Booted again on the same file, so the extension it granted starts.
const shopSite = await createServer(shopConfig())
Bun.serve(shopSite.serveOptions)
console.log(`its extension site on http://127.0.0.1:${port + 3} (site ${shopRoot})`)
// A node serving the site alone, on the same database, once the first has migrated it.
const shopWeb = await createServer(shopConfig('web'))
Bun.serve(shopWeb.serveOptions)
console.log(`its web node on http://127.0.0.1:${port + 4}`)

// Story 572: a site with the sample shop and the cart's parts; cart.browser.ts.
const cartRoot = mkdtempSync(join(repo, 'output', 'browser-site-'))
writeFileSync(join(cartRoot, 'package.json'), JSON.stringify({ name: 'cart-site', type: 'module' }))
cpSync(join(repo, 'apps/site/schema'), join(cartRoot, 'schema'), { recursive: true })
// The schema's types import their data types from components/, as the other sites copy it.
cpSync(join(repo, 'apps/site/components'), join(cartRoot, 'components'), { recursive: true })
writeKit(cartRoot, 'plain')
mkdirSync(join(cartRoot, 'components', 'content-types'), { recursive: true })
writeFileSync(
  join(cartRoot, 'components', 'content-types', 'shopPage.type.ts'),
  `import { pageType } from '${SCHEMA}'

export const shopPage = pageType({ name: 'Shop page', allowAtRoot: true })
`,
)
writeFileSync(
  join(cartRoot, 'components', 'content-types', 'shopPage.tsx'),
  `import { site } from '@crombolo/crombolo/server'
import AddToCart from '../shared/AddToCart.tsx'
import CartLink from '../shared/CartLink.tsx'

export default async function ShopPage() {
  const [mug] = await site().commerce.products([{ handle: 'ceramic-mug' }])
  return (
    <html>
      <body>
        <CartLink />
        {mug ? <AddToCart product={mug} /> : null}
      </body>
    </html>
  )
}
`,
)
const cartSite = await createServer(
  loadConfig(
    {
      port: port + 6,
      siteName: 'Cart',
      siteDir: cartRoot,
      sqliteFile: join(cartRoot, 'site.sqlite'),
      schemaDir: join(cartRoot, 'schema'),
      componentsDir: join(cartRoot, 'components'),
      componentsCacheDir: join(cartRoot, '.crombolo'),
      mediaDir: join(cartRoot, 'media'),
      adminLogin: BROWSER_ADMIN.login,
      adminPassword: BROWSER_ADMIN.password,
      development: true,
      secureCookies: false,
      // Story 738: a checkout off the live site; temporary-order.browser.ts.
      workspaces: true,
      commerce: sampleCommerce(),
    },
    cartRoot,
  ),
)
{
  const docs = new DocumentRepository(cartSite.db, { nodeState: cartSite.schema.nodeState })
  const shopType = (await new ContentTypeRepository(cartSite.db).byAlias('shopPage'))?.key
  const pages: Array<[string, string]> = [
    [shopType as string, 'Shop'],
    [COMMERCE_CART_TYPE_KEY, 'Cart'],
  ]
  for (const [type, name] of pages) {
    const made = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: type,
      parentKey: null,
      variants: [{ culture: null, segment: null, name }],
      values: [],
    })
    await docs.publish(made.key, null)
  }
  cartSite.cache.invalidate()
}
Bun.serve(cartSite.serveOptions)
console.log(`its cart site on http://127.0.0.1:${port + 6} (site ${cartRoot})`)

// Story 703: a site whose Main takes changes only from a workspace, holding a published page;
// publishing.browser.ts.
const mergeOnlyRoot = mkdtempSync(join(repo, 'output', 'browser-site-'))
cpSync(join(repo, 'apps/site/schema'), join(mergeOnlyRoot, 'schema'), { recursive: true })
cpSync(join(repo, 'apps/site/components'), join(mergeOnlyRoot, 'components'), { recursive: true })
mkdirSync(join(mergeOnlyRoot, 'backoffice'), { recursive: true })
writeFileSync(join(mergeOnlyRoot, 'backoffice', 'publishing.ts'), PUBLISHING_PANEL)
const mergeOnlySite = await createServer(
  loadConfig(
    {
      port: port + 8,
      siteName: 'Merge only',
      siteDir: mergeOnlyRoot,
      sqliteFile: join(mergeOnlyRoot, 'site.sqlite'),
      schemaDir: join(mergeOnlyRoot, 'schema'),
      componentsDir: join(mergeOnlyRoot, 'components'),
      mediaDir: join(mergeOnlyRoot, 'media'),
      adminLogin: BROWSER_ADMIN.login,
      adminPassword: BROWSER_ADMIN.password,
      development: true,
      immutableAssets: true,
      secureCookies: false,
      workspaces: true,
      mainWorkspaceOnly: true,
      backoffice: { panels: [PUBLISHING_PANEL_CONFIG] },
    },
    mergeOnlyRoot,
  ),
)
{
  const docs = new DocumentRepository(mergeOnlySite.db, {
    nodeState: mergeOnlySite.schema.nodeState,
  })
  const home = (await new ContentTypeRepository(mergeOnlySite.db).byAlias('homePage'))
    ?.key as string
  const made = await docs.create({
    key: crypto.randomUUID(),
    contentTypeKey: home,
    parentKey: null,
    variants: [{ culture: null, segment: null, name: MERGE_ONLY_SCREEN_PAGE }],
    values: [{ alias: 'title', culture: null, segment: null, value: MERGE_ONLY_SCREEN_PAGE }],
  })
  await docs.publish(made.key, null)
  const groups = new UserGroupRepository(mergeOnlySite.db)
  const admin = await groups.byAlias('admin')
  if (admin)
    await groups.save({
      ...admin,
      sections: [...new Set([...admin.sections, 'Site.Panel.publishing'])],
    })
  mergeOnlySite.cache.invalidate()
}
Bun.serve(mergeOnlySite.serveOptions)
console.log(`its merge only site on http://127.0.0.1:${port + 8} (site ${mergeOnlyRoot})`)

const hosted = await serveHostSite(port + 10, port + 11)
console.log(`its site with a host on http://127.0.0.1:${port + 10} (site ${hosted.root})`)

// A process signs its forms with one key, which is that of the last site to start here: the suite's own is put back.
const formKey = await formSigningSecret(server.db)
setActionFormSigner((form, place) => signActionForm(formKey, form, place))

const stop = async () => {
  await hosted.close()
  await mergeOnlySite.close()
  await cartSite.close()
  await shopWeb.close()
  await shopSite.close()
  await closedSite.close()
  await contentSite.close()
  await server.close()
  rmSync(contentRoot, { recursive: true, force: true })
  rmSync(closedRoot, { recursive: true, force: true })
  rmSync(shopRoot, { recursive: true, force: true })
  rmSync(cartRoot, { recursive: true, force: true })
  rmSync(mergeOnlyRoot, { recursive: true, force: true })
  rmSync(root, { recursive: true, force: true })
  process.exit(0)
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
