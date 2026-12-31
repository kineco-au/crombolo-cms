/**
 * The framework's backoffice package: the Upgrades and imports dashboard and the read-only
 * banner are served and registered like any installed npm extension, and read a
 * report endpoint that a development boot fills. Proved by its endpoint and
 * its manifest, not by clicking it. docs/10, "The upgrade dashboard ships in the first release".
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, connect, readLedger, writeReport } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, createServer, type Harness, signedInServer, V1 } from './support/harness.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const ARTICLE = (
  extra: string,
) => `import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  key: '0b1c8e3a-4444-4a5b-9c1d-000000000001',
  name: 'Article',
  allowAtRoot: true,
  properties: {
    title: { key: '0b1c8e3a-4444-4a5b-9c1d-000000000002', type: textstring, name: 'Title' },
${extra}  },
})
`

const REQUIRED_SUMMARY = `    summary: {
      key: '0b1c8e3a-4444-4a5b-9c1d-000000000003',
      type: textarea,
      name: 'Summary',
      mandatory: true,
    },
`

function site(version: string, extra: string) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'dashboard-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': schemaTs(version),
    'components/content-types/article.type.ts': ARTICLE(extra),
  })
  return {
    root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    sqliteFile: join(root, 'site.sqlite'),
  }
}

describe(`changes dashboard (${dialectUnderTest})`, () => {
  test('the framework package is in the manifests and its modules are served', async () => {
    const h = await signedInServer({ eachPublished: true })
    open.push(h)
    const manifests = await h.json<
      Array<{
        name: string
        extensions: Array<{
          type: string
          alias: string
          element?: string
          js?: string
          api?: string
          overwrites?: string[]
        }>
      }>
    >(`${V1}/manifest/manifest`)
    const ours = manifests.find((m) => m.name === 'Crombolo')
    expect(ours).toBeDefined()
    const aliases = ours?.extensions.map((e) => `${e.type}:${e.alias}`) ?? []
    expect(aliases).toEqual([
      'theme:Crombolo.Theme.Dark',
      'theme:Crombolo.Theme.System',
      'backofficeEntryPoint:Crombolo.EntryPoint.SessionGuard',
      'backofficeEntryPoint:Crombolo.EntryPoint.ThemeSync',
      'entityUserPermission:Crombolo.UserPermission.Remote.Pull',
      'entityUserPermission:Crombolo.UserPermission.Remote.Push',
      'entityUserPermission:Crombolo.UserPermission.Remote.PushProtected',
      'entityUserPermission:Crombolo.UserPermission.Remote.ApplyTypes',
      'entityUserPermission:Crombolo.UserPermission.Remote.InstallCode',
      'entityUserPermission:Crombolo.UserPermission.Tokens.Create',
      'entityUserPermission:Crombolo.UserPermission.Media.Read',
      'entityUserPermission:Crombolo.UserPermission.Media.Update',
      'backofficeEntryPoint:Crombolo.EntryPoint.MediaPermissions',
      'backofficeEntryPoint:Crombolo.EntryPoint.PageSharing',
      'backofficeEntryPoint:Crombolo.EntryPoint.PreviewMember',
      'backofficeEntryPoint:Crombolo.EntryPoint.DeveloperTools',
      'backofficeEntryPoint:Crombolo.EntryPoint.PageEditor',
      'backofficeEntryPoint:Crombolo.EntryPoint.ViewAs',
      'backofficeEntryPoint:Crombolo.EntryPoint.MediaAccess',
      'backofficeEntryPoint:Crombolo.EntryPoint.SensitiveFields',
      'backofficeEntryPoint:Crombolo.EntryPoint.Workspaces',
      'backofficeEntryPoint:Crombolo.EntryPoint.Publishing',
      'backofficeEntryPoint:Crombolo.EntryPoint.RecycleBin',
      'backofficeEntryPoint:Crombolo.EntryPoint.ContentLocked',
      'backofficeEntryPoint:Crombolo.EntryPoint.Notices',
      'backofficeEntryPoint:Crombolo.EntryPoint.InboxCount',
      'backofficeEntryPoint:Crombolo.EntryPoint.Translation',
      'backofficeEntryPoint:Crombolo.EntryPoint.UsersManaged',
      'backofficeEntryPoint:Crombolo.EntryPoint.UserSignIn',
      'backofficeEntryPoint:Crombolo.EntryPoint.TypeTabs',
      'backofficeEntryPoint:Crombolo.EntryPoint.MembersManaged',
      'backofficeEntryPoint:Crombolo.EntryPoint.MembersSource',
      'backofficeEntryPoint:Crombolo.EntryPoint.LiveSite',
      'backofficeEntryPoint:Crombolo.EntryPoint.EnvironmentValues',
      'backofficeEntryPoint:Crombolo.EntryPoint.EditConflicts',
      'backofficeEntryPoint:Crombolo.EntryPoint.Maintenance',
      // Your profile and the menu that opens it, in place of Umbraco's side panel (story 870).
      'backofficeEntryPoint:Crombolo.EntryPoint.Profile',
      'headerApp:Crombolo.HeaderApp.Profile',
      'userProfileApp:Crombolo.UserProfileApp.Appearance',
      'userProfileApp:Crombolo.UserProfileApp.SigningIn',
      'userProfileApp:Crombolo.UserProfileApp.SignedInDevices',
      'userProfileApp:Crombolo.UserProfileApp.CliTokens',
      'mfaLoginProvider:Crombolo.MfaLoginProvider.Authenticator',
      'menuItem:Crombolo.MenuItem.MemberTypes',
      'dashboard:Crombolo.Dashboard.ServiceAccounts',
      'backofficeEntryPoint:Crombolo.EntryPoint.Comments',
      'workspaceContext:Crombolo.WorkspaceContext.Document.Comments',
      'sidePanel:Crombolo.SidePanel.Comments',
      'userProfileApp:Crombolo.UserProfileApp.Comments',
      'workspaceContext:Crombolo.WorkspaceContext.User.ServiceAccountRedirect',
      'dashboard:Crombolo.Dashboard.CiAccess',
      'dashboard:Crombolo.Dashboard.Workflows',
      'dashboard:Crombolo.Dashboard.Email',
      'dashboard:Crombolo.Dashboard.Analytics',
      // Settings → Schema, in place of Umbraco's Models Builder (story 342).
      'dashboard:Crombolo.Dashboard.Schema',
      'dashboard:Crombolo.Dashboard.TrustedSigners',
      'dashboard:Crombolo.Dashboard.Bundles',
      // The Bundle Editor, in place of Umbraco's package builder (stories 233, 226).
      'workspace:Crombolo.Workspace.BundleEditor',
      'workspaceView:Crombolo.WorkspaceView.BundleEditor.Content',
      'workspaceView:Crombolo.WorkspaceView.BundleEditor.Types',
      'workspaceView:Crombolo.WorkspaceView.BundleEditor.Code',
      'workspaceView:Crombolo.WorkspaceView.BundleEditor.Language',
      'workspaceView:Crombolo.WorkspaceView.BundleEditor.Forms',
      'workspaceView:Crombolo.WorkspaceView.BundleEditor.Workflows',
      'workspaceView:Crombolo.WorkspaceView.BundleEditor.UserGroups',
      'workspaceView:Crombolo.WorkspaceView.Webhook.Workflows',
      'workspaceView:Crombolo.WorkspaceView.UserGroup.Editor',
      'workspaceView:Crombolo.WorkspaceView.User.CliTokens',
      'dashboard:Crombolo.Dashboard.ContentSettings',
      'dashboard:Crombolo.Dashboard.Addresses',
      'dashboard:Crombolo.Dashboard.Changes',
      'dashboard:Crombolo.Dashboard.Commerce',
      'dashboard:Crombolo.Dashboard.BackgroundJobs',
      'dashboard:Crombolo.Dashboard.AuditLog',
      'homeView:Crombolo.HomeView.Overview',
      'dashboard:Crombolo.Dashboard.ContentHome',
      // Settings' own layout, in place of the welcome dashboard (story 234).
      'sectionLayout:Crombolo.SectionLayout.Settings',
      // Structure and Code, places under Content drawn by the same layout (story 385).
      'section:Crombolo.Section.Types',
      'section:Crombolo.Section.Code',
      // Workspaces, a place under Content with a layout of its own.
      'section:Crombolo.Section.Workspaces',
      'sectionLayout:Crombolo.SectionLayout.Workspaces',
      // Story 1149: and Changes beside it.
      'section:Crombolo.Section.Changes',
      'sectionLayout:Crombolo.SectionLayout.Changes',
      'sectionLayout:Crombolo.SectionLayout.Structure',
      'sectionLayout:Crombolo.SectionLayout.Components',
      'sectionSidebarApp:Crombolo.SectionSidebarMenu.Structure',
      'sectionSidebarApp:Crombolo.SectionSidebarMenu.Code',
      'backofficeEntryPoint:Crombolo.EntryPoint.TsxEditors',
      'headerApp:Crombolo.HeaderApp.ReadOnly',
      'backofficeEntryPoint:Crombolo.EntryPoint.SidePanels',
      'globalContext:Crombolo.GlobalContext.SidePanel',
      'headerApp:Crombolo.HeaderApp.BundlesChanged',
      'headerApp:Crombolo.HeaderApp.MediaJobs',
      'headerApp:Crombolo.HeaderApp.Settings',
      'workspaceFooterApp:Crombolo.WorkspaceFooterApp.ElementTypeHint',
      'workspaceFooterApp:Crombolo.WorkspaceFooterApp.ExtensionOwner',
      'backofficeEntryPoint:Crombolo.EntryPoint.HelpMenu',
      'entityAction:Crombolo.EntityAction.Document.EditContentType',
      'entityAction:Crombolo.EntityAction.Document.EditTemplate',
      'backofficeEntryPoint:Crombolo.EntryPoint.ContentStrip',
      'backofficeEntryPoint:Crombolo.EntryPoint.Languages',
      'backofficeEntryPoint:Crombolo.EntryPoint.MediaLanguages',
      'menuItem:Crombolo.MenuItem.Types',
      'menuItem:Crombolo.MenuItem.MediaTypes',
      'menuItem:Crombolo.MenuItem.DataTypes',
      'menuItem:Crombolo.MenuItem.SharedCode',
      'menuItem:Crombolo.MenuItem.Forms',
      'menuItem:Crombolo.MenuItem.Actions',
      'menuItem:Crombolo.MenuItem.Routes',
      'menuItem:Crombolo.MenuItem.Middleware',
      'propertyEditorSchema:Crombolo.FormPicker',
      'propertyEditorUi:Crombolo.PropertyEditorUi.FormPicker',
      // A File's body (story 450).
      'propertyEditorSchema:Crombolo.FileBody',
      'propertyEditorUi:Crombolo.PropertyEditorUi.FileBody',
      // One tree over components/, in place of Templates and Partial Views.
      'backofficeEntryPoint:Crombolo.EntryPoint.ComponentsTree',
      'backofficeEntryPoint:Crombolo.EntryPoint.ContentTypeLabels',
      // Extension insights without Umbraco's header band; a member group's Info, its Id only.
      'workspace:Crombolo.Workspace.ExtensionRoot',
      'workspaceView:Crombolo.WorkspaceView.MemberGroup.Info',
      // Webhooks' list and editor, a create's toast, and the content footer's toned buttons.
      // A File's name typed without its ending, the ending chosen beside it.
      'backofficeEntryPoint:Crombolo.EntryPoint.FileNames',
      // A lost connection: a dialog that waits for the server, reads asked again after.
      'backofficeEntryPoint:Crombolo.EntryPoint.ConnectionGuard',
      'backofficeEntryPoint:Crombolo.EntryPoint.WebhookScreens',
      'backofficeEntryPoint:Crombolo.EntryPoint.CreatedNotifications',
      'backofficeEntryPoint:Crombolo.EntryPoint.ContentActions',
      // The sign-in button, in place of Umbraco's "Sign in with Umbraco".
      'backofficeEntryPoint:Crombolo.EntryPoint.SignIn',
      'backofficeEntryPoint:Crombolo.EntryPoint.TypeKind',
      'backofficeEntryPoint:Crombolo.EntryPoint.DictionaryWords',
      'backofficeEntryPoint:Crombolo.EntryPoint.NotificationsDialog',
      'backofficeEntryPoint:Crombolo.EntryPoint.TrashNote',
      // Keeps the Umbraco mark out of the icon picker.
      'globalContext:Crombolo.GlobalContext.Icons',
      // Approval workflows: Umbraco Workflow's section, in core here (story 028).
      'condition:Crombolo.Condition.Analytics',
      'condition:Crombolo.Condition.Side',
      'section:Crombolo.Section.Approvals',
      // One list since story 632, at each address its views had.
      'sectionView:Crombolo.SectionView.Inbox',
      'sectionView:Crombolo.SectionView.Inbox.Approvals',
      'sectionView:Crombolo.SectionView.Inbox.Entries',
      'sectionView:Crombolo.SectionView.Inbox.Received',
      'section:Crombolo.Section.Insights',
      'sectionSidebarApp:Crombolo.SectionSidebarApp.Insights',
      'sectionView:Crombolo.SectionView.Insights.TopPages',
      'sectionView:Crombolo.SectionView.Insights.Searches',
      // The site's own tables, read only (story 549).
      'section:Crombolo.Section.Tables',
      'sectionLayout:Crombolo.SectionLayout.Tables',
      // Workspaces that go live together (story 790).
      'section:Crombolo.Section.Releases',
      'sectionLayout:Crombolo.SectionLayout.Releases',
      // The History tab, in place of Umbraco's box on the Info view (story 592).
      'workspaceInfoApp:Crombolo.WorkspaceInfoApp.Member.SignIns',
      'backofficeEntryPoint:Crombolo.EntryPoint.HistoryViews',
      'workspaceView:Crombolo.WorkspaceView.Document.Analytics',
      'workspaceView:Crombolo.WorkspaceView.Document.History',
      'workspaceView:Crombolo.WorkspaceView.Element.History',
      'workspaceView:Crombolo.WorkspaceView.Media.History',
      // Story 692: the workflows covering a page, on its Info tab.
      'workspaceInfoApp:Crombolo.WorkspaceInfoApp.Document.Workflow',
      // A new content type's kind, asked first (story 523).
      'entityCreateOptionAction:Crombolo.EntityCreateOptionAction.ContentType.Page',
      'entityCreateOptionAction:Crombolo.EntityCreateOptionAction.ContentType.Block',
      'entityCreateOptionAction:Crombolo.EntityCreateOptionAction.ContentType.Composition',
      'entityCreateOptionAction:Crombolo.EntityCreateOptionAction.ContentType.Form',
    ])
    // Content's home takes the place of Umbraco's news dashboard through the
    // registry's own `overwrites`, rather than mutating it while rendering.
    const home = ours?.extensions.find((e) => e.alias === 'Crombolo.Dashboard.ContentHome')
    expect(home?.overwrites).toEqual(['Umb.Dashboard.UmbracoNews'])
    // Bundles is a Settings tool (story 238), not Umbraco's Packages section:
    // its views are the tool's tabs, so none is a section view any more.
    const bundles = ours?.extensions.find((e) => e.alias === 'Crombolo.Dashboard.Bundles')
    expect(bundles?.type).toBe('dashboard')
    expect(
      ours?.extensions.filter((e) => e.type === 'sectionView' && /Bundles/.test(e.alias)),
    ).toEqual([])
    // Six kinds of extension have no module of their own: a `theme`, which is a
    // stylesheet (story 049); a sidebar app of `kind: 'menu'`, which draws one of
    // Umbraco's menus (story 385); a `section`, which is
    // a route and a label, a `propertyEditorSchema`, which declares a
    // server-side editor alias and its default UI; a header app of `kind:
    // 'button'`, whose element the client supplies; and an
    // `entityUserPermission`, which declares a verb a user group can grant.
    // Everything else loads one, under `element`, `js`, or — for a context
    // class — `api`.
    const moduleless = ours?.extensions.filter((e) => !e.element && !e.js && !e.api) ?? []
    expect(moduleless.map((e) => e.alias)).toEqual([
      'Crombolo.Theme.Dark',
      'Crombolo.Theme.System',
      'Crombolo.UserPermission.Remote.Pull',
      'Crombolo.UserPermission.Remote.Push',
      'Crombolo.UserPermission.Remote.PushProtected',
      'Crombolo.UserPermission.Remote.ApplyTypes',
      'Crombolo.UserPermission.Remote.InstallCode',
      'Crombolo.UserPermission.Tokens.Create',
      'Crombolo.UserPermission.Media.Read',
      'Crombolo.UserPermission.Media.Update',
      'Crombolo.Section.Types',
      'Crombolo.Section.Code',
      'Crombolo.Section.Workspaces',
      'Crombolo.Section.Changes',
      'Crombolo.SectionSidebarMenu.Structure',
      'Crombolo.SectionSidebarMenu.Code',
      'Crombolo.HeaderApp.Settings',
      'Crombolo.FormPicker',
      'Crombolo.FileBody',
      'Crombolo.Section.Approvals',
      'Crombolo.Section.Insights',
      'Crombolo.Section.Tables',
      'Crombolo.Section.Releases',
    ])
    expect(moduleless.map((e) => e.type)).toEqual([
      'theme',
      'theme',
      'entityUserPermission',
      'entityUserPermission',
      'entityUserPermission',
      'entityUserPermission',
      'entityUserPermission',
      'entityUserPermission',
      'entityUserPermission',
      'entityUserPermission',
      'section',
      'section',
      'section',
      'section',
      'sectionSidebarApp',
      'sectionSidebarApp',
      'headerApp',
      'propertyEditorSchema',
      'propertyEditorSchema',
      'section',
      'section',
      'section',
      'section',
    ])

    // Module paths follow the backoffice mount and resolve to real modules
    for (const extension of ours?.extensions ?? []) {
      const path = (extension.element ?? extension.js ?? extension.api) as string | undefined
      if (!path) continue
      expect(path.startsWith(`${BACKOFFICE}/crombolo/`)).toBe(true)
      const response = await h.call(path)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('javascript')
      // What a module must export follows what kind of extension it is: an element
      // defines one, a context exports the class as `api`, an entry point runs
      // `onInit`, and a localization is a dictionary.
      const expected = extension.element
        ? 'customElements.define'
        : extension.api
          ? ' as api }'
          : extension.type === 'localization'
            ? 'export default'
            : 'export const onInit'
      const text = await response.text()
      // A tab re-exported from the module that defines it defines it on import.
      const reexported = extension.element && /as default \} from '\.\//.test(text)
      if (!reexported) expect(text, `${extension.alias} exports ${expected}`).toContain(expected)
    }
    expect((await h.call(`${BACKOFFICE}/crombolo/report-client.js`)).status).toBe(200)
    expect((await h.call(`${BACKOFFICE}/crombolo/../package.json`)).status).not.toBe(200)
  })

  test('the report endpoint needs a session, and a development boot fills it with what the schema needs', async () => {
    const s = site('1.0.0', '')
    const first = await signedInServer({
      eachPublished: true,
      config: {
        schemaDir: s.schemaDir,
        componentsDir: s.componentsDir,
        sqliteFile: s.sqliteFile,
        development: true,
        nodeId: 'dev',
      },
    })
    open.push(first)
    const typeKey = (await new ContentTypeRepository(first.server.db).byAlias('article'))
      ?.key as string
    for (const name of ['One', 'Two']) {
      const created = await first.post(`${V1}/document`, {
        documentType: { id: typeKey },
        template: null,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      })
      expect(created.status).toBe(201)
      const key = created.headers.get('umb-generated-resource') as string
      expect(
        (await first.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status,
      ).toBe(200)
    }
    const anonymous = await first.server.fetch(
      new Request(`http://localhost${BACKOFFICE}/crombolo/api/change-report`),
    )
    expect(anonymous.status).toBe(401)
    const empty = await first.json<{ counts: Record<string, number>; findings: unknown[] }>(
      `${BACKOFFICE}/crombolo/api/change-report`,
    )
    expect(empty.findings).toEqual([])
    await first.db.close()
    open.pop()

    // A bundle was checked against this site before the restart. The boot below
    // writes its own findings, and a run resolves whatever it does not report —
    // so without the source scoping this would silently clear the bundle's
    // report on every dev server restart, which is the failure nobody would see.
    const between = await connect({ file: s.sqliteFile })
    await writeReport(
      between,
      [
        {
          kind: 'person',
          code: 'local-edit',
          subjectType: 'document',
          subjectKey: 'doc-b',
          subjectName: 'Landing',
          propertyAlias: null,
          culture: null,
          message: 'edited here since the bundle was exported',
          link: null,
        },
      ],
      { source: 'transfer', scope: 'campaign-x' },
    )
    await between.close()

    // The developer adds a required property and restarts: pending-allowed, so boot proceeds and reports
    writeFiles(s.root, {
      'components/content-types/article.type.ts': ARTICLE(REQUIRED_SUMMARY),
      'schema/schema.ts': schemaTs('1.1.0'),
    })
    const second = await signedInServer({
      eachPublished: true,
      keepDatabase: true,
      config: {
        schemaDir: s.schemaDir,
        componentsDir: s.componentsDir,
        sqliteFile: s.sqliteFile,
        development: true,
        nodeId: 'dev',
      },
    })
    open.push(second)
    expect(second.server.schema.report?.action).toBe('applied')
    // The boot already applied the change, so the diff is empty; the unfilled pages remain
    expect(second.server.schema.check?.classification).toBe('none')
    const report = await second.json<{
      health: { ok: boolean; readOnly: boolean; version: string }
      counts: Record<string, number>
      bySource: Record<string, Record<string, number>>
      findings: Array<{
        kind: string
        code: string
        source: string
        scope: string | null
        subjectName: string
        link: string | null
        status: string
      }>
    }>(`${BACKOFFICE}/crombolo/api/change-report`)
    expect(report.health).toMatchObject({ ok: true, readOnly: false, version: '1.1.0' })
    // The boot's two findings, plus the bundle's — which it neither reported nor
    // resolved. The dashboard separates them by source rather than pooling them.
    expect(report.counts).toEqual({ person: 3 })
    expect(report.bySource).toEqual({ upgrade: { person: 2 }, transfer: { person: 1 } })
    expect(report.findings.map((f) => [f.source, f.code, f.subjectName, f.status])).toEqual([
      ['transfer', 'local-edit', 'Landing', 'open'],
      ['upgrade', 'mandatory-unfilled', 'One', 'open'],
      ['upgrade', 'mandatory-unfilled', 'Two', 'open'],
    ])
    expect(report.findings.find((f) => f.code === 'local-edit')?.scope).toBe('campaign-x')
    expect(report.findings.find((f) => f.code === 'mandatory-unfilled')?.link).toMatch(
      new RegExp(`^${BACKOFFICE}/section/content/workspace/document/edit/`),
    )
  }, 10_000)

  test(`production boot refuses a schema change that needs data work, naming the command (${dialectUnderTest})`, async () => {
    const s = site('1.0.0', '')
    // Story 085: on both databases. Postgres's own, kept between boots; its backup is a command.
    const config = {
      schemaDir: s.schemaDir,
      componentsDir: s.componentsDir,
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: s.sqliteFile } : { pgDump: 'true' }),
      development: false,
      schemaWritable: false,
      nodeId: 'prod',
    }
    const live = await signedInServer({ eachPublished: true, config })
    open.push(live)
    const typeKey = (await new ContentTypeRepository(live.server.db).byAlias('article'))
      ?.key as string
    await live.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Page' }],
      variants: [{ culture: null, segment: null, name: 'Page' }],
    })
    // Postgres's harness keeps the ledger across a file's tests: count what is there now.
    const upgradesBefore = (await readLedger(live.server.db)).filter(
      (r) => r.kind === 'upgrade',
    ).length
    await live.db.close()
    open.pop()

    writeFiles(s.root, {
      'components/content-types/article.type.ts': ARTICLE(REQUIRED_SUMMARY),
      'schema/schema.ts': schemaTs('1.1.0'),
    })
    const { loadConfig, UpgradeRequiredError } = await import('@crombolo/server')
    let failure: unknown
    try {
      const server = await createServer(loadConfig(config))
      await server.close()
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(UpgradeRequiredError)
    expect((failure as Error).message).toContain('crombolo upgrade check')
    // An additive change (an optional property) rolls out at boot as before
    writeFiles(s.root, {
      'components/content-types/article.type.ts': ARTICLE(
        REQUIRED_SUMMARY.replace('      mandatory: true,\n', ''),
      ),
    })
    const rolled = await signedInServer({ eachPublished: true, keepDatabase: true, config })
    open.push(rolled)
    expect(rolled.server.schema.report?.action).toBe('applied')
    // Rolled out at boot: no upgrade step of its own.
    expect((await readLedger(rolled.server.db)).filter((r) => r.kind === 'upgrade').length).toBe(
      upgradesBefore,
    )
  }, 10_000)
})

describe('the plugin views', () => {
  test('a dashboard, section view or workspace view is an Umbraco element, which the router provides context on', () => {
    const dir = join(import.meta.dir, '..', 'packages', 'backoffice-host', 'plugin')
    const manifest = JSON.parse(readFileSync(join(dir, 'umbraco-package.json'), 'utf8')) as {
      extensions: Array<{ type: string; alias: string; element?: string }>
    }
    const plain = manifest.extensions
      .filter(
        (e) =>
          (e.type === 'dashboard' || e.type === 'sectionView' || e.type === 'workspaceView') &&
          e.element,
      )
      .filter((e) => {
        const read = (file: string) => readFileSync(join(dir, file), 'utf8')
        let source = read((e.element as string).replace('/crombolo-plugin/', ''))
        // A view re-exported from the module that defines it.
        const from = /export \{[^}]*\bdefault\b[^}]*\} from '\.\/([^']+)'/.exec(source)?.[1]
        if (from) source = read(from)
        return !source.includes('UmbLitElement') && !source.includes('UmbElementMixin')
      })
      .map((e) => e.alias)
    // A plain LitElement fails as `provideContext is not a function` when the view opens.
    expect(plain).toEqual([])
  })

  test('the Inbox holds the requests and the form entries, and is always there', () => {
    const dir = join(import.meta.dir, '..', 'packages', 'backoffice-host', 'plugin')
    const manifest = JSON.parse(readFileSync(join(dir, 'umbraco-package.json'), 'utf8')) as {
      extensions: Array<{
        type: string
        alias: string
        weight?: number
        conditions?: { alias: string; match?: string }[]
      }>
    }
    const views = manifest.extensions
      .filter(
        (e) =>
          e.type === 'sectionView' &&
          e.conditions?.some((c) => c.match === 'Crombolo.Section.Approvals'),
      )
      .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
    expect(views.map((v) => v.alias)).toEqual([
      'Crombolo.SectionView.Inbox',
      'Crombolo.SectionView.Inbox.Approvals',
      'Crombolo.SectionView.Inbox.Entries',
      'Crombolo.SectionView.Inbox.Received',
    ])
    // Workflows are designed under Components, so the Forms section's view of them is gone.
    expect(
      manifest.extensions.find((e) => e.alias === 'Crombolo.SectionView.Workflows'),
    ).toBeUndefined()
    const approvals = manifest.extensions.find((e) => e.alias === 'Crombolo.Section.Approvals')
    expect(approvals?.conditions).toBeUndefined()
  })

  test('no view uses a link to nowhere for an action', () => {
    // The backoffice router follows any href, a cancelled click included, so
    // `href="#"` sends the editor to the home page.
    const dir = join(import.meta.dir, '..', 'packages', 'backoffice-host', 'plugin')
    const offenders = [...new Bun.Glob('**/*.js').scanSync({ cwd: dir })].filter((file) =>
      readFileSync(join(dir, file), 'utf8').includes('href="#"'),
    )
    expect(offenders).toEqual([])
  })
})
