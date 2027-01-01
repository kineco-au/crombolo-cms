/**
 * Story 107: this server as a remote — discovery, its environment, pulls and
 * pushes as jobs, the permissions each needs, approval of protected pushes, and
 * media by reference. Driven with a bearer token, as the CLI drives it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { DbDate, pauseWrites, RemoteJobRepository } from '@crombolo/data'
import {
  type CromboloConfig,
  exportSite,
  extractTarball,
  fileSystemMediaStore,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
  type RemoteSettings,
} from '@crombolo/server'
import { loadBundle, openBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { meanwhile } from './support/stopped-at.ts'

const PASSPHRASE = 'a passphrase long enough to use'
const SECRET_KEY = 'a-test-secret-key-that-is-long-enough-to-use'
const SECURITY = `${V1}/security/back-office`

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

const temp = (name: string) => {
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

const REMOTE: RemoteSettings = {
  enabled: true,
  environment: 'production',
  protected: false,
  approvals: false,
  maxUploadBytes: 1024 ** 3,
}

/** A site with one published page and one photo, answering as a remote. */
async function remoteSite(
  remote: Partial<RemoteSettings> = {},
  extra: Partial<CromboloConfig> = {},
) {
  const root = temp('remote')
  for (const dir of ['css', 'scripts', 'media']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      mediaDir: join(root, 'media'),
      remote: { ...REMOTE, ...remote },
      ...extra,
    },
  })
  open.push(h)
  await giveAdminsInstallCode(h)
  const types = await h.json<{ items: { id: string; name: string }[] }>(
    `${V1}/tree/document-type/root?take=100`,
  )
  const created = await h.post(`${V1}/document`, {
    documentType: { id: types.items.find((t) => t.name === 'Page')?.id },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  const home = created.headers.get('umb-generated-resource') as string
  await h.put(`${V1}/document/${home}/publish`, { publishSchedules: [] })
  const upload = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', upload)
  form.set('File', new File([new Uint8Array([7, 7, 7])], 'photo.png'))
  await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  await h.post(`${V1}/media`, {
    mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
    parent: null,
    values: [
      {
        alias: 'umbracoFile',
        culture: null,
        segment: null,
        value: { src: '', temporaryFileId: upload, crops: [], focalPoint: null },
      },
    ],
    variants: [{ culture: null, segment: null, name: 'Photo' }],
  })
  return { h, root, home }
}

/** A device sign-in for whoever `approver` is signed in as: the CLI's bearer token. */
async function tokenFor(approver: Harness): Promise<string> {
  const form = (fields: Record<string, string>) =>
    approver.server.fetch(
      new Request(`${ORIGIN}${SECURITY}/${fields.grant_type ? 'token' : 'device'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
      }),
    )
  const codes = (await (await form({ client_id: REMOTE_CLIENT_ID })).json()) as {
    device_code: string
    user_code: string
  }
  await approver.post(`${SECURITY}/device/decide`, { userCode: codes.user_code, approve: true })
  const tokens = (await (
    await form({
      grant_type: DEVICE_CODE_GRANT,
      device_code: codes.device_code,
      client_id: REMOTE_CLIENT_ID,
    })
  ).json()) as { access_token: string }
  return tokens.access_token
}

/** The remote API, as the CLI calls it. */
function client(h: Harness, token: string) {
  const call = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    return h.server.fetch(new Request(`${ORIGIN}${path}`, { ...init, headers }))
  }
  const api = (path: string, init: RequestInit = {}) => call(`${REMOTE_API_PATH}/${path}`, init)
  const json = (path: string, body: unknown) =>
    api(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  /** Polls a job until it stops moving. */
  const settle = async (id: string) => {
    for (let i = 0; i < 300; i++) {
      const job = (await (await api(`jobs/${id}`)).json()) as Record<string, unknown>
      if (job.state !== 'queued' && job.state !== 'running') return job
      await Bun.sleep(50)
    }
    throw new Error('the job never finished')
  }
  return { call, api, json, settle }
}

type Job = {
  id: string
  state: string
  stage?: string
  approvalUrl?: string
  download?: { url: string; sha256: string; size: number }
  problem?: { code: string; title: string; items?: string[] }
  runId?: string
}

describe(`discovery (${dialectUnderTest})`, () => {
  test('is not there unless the remote is enabled', async () => {
    const h = await signedInServer({ eachPublished: true })
    open.push(h)
    const response = await h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    expect(response.status).toBe(404)
    const api = await h.server.fetch(new Request(`${ORIGIN}${REMOTE_API_PATH}/environments`))
    expect(api.status).toBe(404)
  })

  test('names the versions, sign-in and environments', async () => {
    const { h } = await remoteSite({ protected: true })
    const discovery = (await (
      await h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as Record<string, unknown>
    expect(discovery).toMatchObject({
      protocol: 'crombolo-remote',
      versions: ['1'],
      bundleFormats: [10, 10],
      api: `${ORIGIN}${REMOTE_API_PATH}`,
      auth: {
        deviceAuthorization: `${ORIGIN}${SECURITY}/device`,
        token: `${ORIGIN}${SECURITY}/token`,
        clientId: REMOTE_CLIENT_ID,
      },
      // Signing in from CI (story 160) is offered by every remote of this server.
      capabilities: [
        'bundle-apply',
        'ci-sign-in',
        // Story 545: whether this site answers, for a working copy's live side.
        'live-site',
        'media-fetch',
        // Story 581: a bundle with media in languages is read here.
        'media-languages',
        // Story 1256: member types and languages set by the code that runs the site.
        'host-definitions',
        'push-check',
        'audit',
        'content-query',
        // Story 588: the published site, searched as a visitor.
        'site-search',
        'holding-pages',
        'site-searches',
        // Story 770: a middleware turned off and on.
        'component-middleware',
        'component-middleware-workspaces',
        // Story 602: the analytics setup, a page's figures and the top pages.
        'analytics',
        // Story 596: the words that mean the same, and the search indexes.
        'synonyms',
        // Story 839: a language deleted with all it holds.
        'language-deletion',
        'webhooks',
        // Story 852: the search and sharing values.
        'seo-settings',
        // Story 831: the commands that change content.
        'content-changes',
        'content-publish',
        'content-blocks',
        'content-one-language',
        'content-menus',
        'content-blueprints',
        'content-check',
        // Story 940: its repairs.
        'content-repair',
        'media-changes',
        'dictionary',
        'recycle-bin-empty',
        // Story 944: the Library's items too.
        'recycle-bin-empty-library',
        // Story 1120: a workspace opened only where the request says to.
        'workspace-new',
        // Story 1273: a Library folder deleted with no workspace.
        'library-folder-delete',
        // Story 943: deleted media files gone at once.
        'recycle-bin-permanently',
        'content-inspect',
        'search-indexes',
        'content-history',
        'recycle-bin',
        // Story 930: the Library's recycle bin too.
        'library-recycle-bin',
        // Story 240: page approvals, listed and decided.
        'approval-requests',
        // Story 664: a workspace sent for approval, where workspaces are on.
        'workspace-approvals',
        // Story 666: a workspace's request with its items, each marked.
        'workspace-marks',
        'workspace-holds',
        // Story 842: what a workspace takes away, accepted as it is approved.
        'workspace-losses',
        // Story 693: a workflow's route lists the workspaces in it.
        'workflow-workspaces',
        'workflows-switch',
        // Story 243: form entries, read and deleted on request; story 542: decided too, and
        // read by a site whose entries this one holds.
        'form-entries',
        // Story 744: listed whichever form they are of, and one read in full.
        'form-entry-reads',
        'form-entry-decisions',
        // Story 743: an entry added.
        'form-entry-add',
        'form-entry-retries',
        'form-entries-held',
        // Story 744: in their form's own words, one form's with its columns.
        'form-entries-worded',
        // Stories 595, 583: what waits on a person, and comments on pages.
        'inbox',
        // Story 632: its kinds, what it shows, and one form's entries.
        'inbox-filters',
        // Story 600: translation jobs back for review in the Inbox.
        'inbox-translations',
        'comments',
        // Story 869: people mentioned by their handle.
        'comment-handles',
        // Story 849: a workspace's threads, its rejections' too.
        'workspace-comments',
        // Story 585: pages sent for translation.
        'translation',
        // Story 640: a job named by its page and language, and a file by the job it names.
        'translation-named',
        // Story 600: jobs sent to a translation service, and collected.
        'translation-service',
        // Story 354: members, and who may see a page.
        'members',
        // Story 166: a member group renamed.
        'member-groups-rename',
        'public-access',
        // Story 683: who may see a page, in a workspace the header names.
        'public-access-workspaces',
        // Story 542: members, for a site whose members this one holds.
        'members-held',
        // Story 850: a group renamed there keeps what that site's rules open.
        'member-groups-followed',
        // Story 1282: which member types this site has.
        'member-types-held',
        // Stories 477, 479: a members file and a users file to and from it.
        'members-file',
        'users-file',
        // Story 356: users, their sign-ins, and where a group starts.
        'users',
        // Story 577: the Users section's list.
        'users-list',
        // Story 166: users made, groups on a page, and API clients.
        'users-new',
        // Story 868: a person's picture set and removed.
        'users-picture',
        // Story 869: the handle a person is mentioned by.
        'users-handle',
        'user-groups-access',
        'api-clients',
        // Story 1255: a group's definition, with its file.
        'user-group-edits',
        // Story 359: background jobs, listed and a failed one run again.
        'background-jobs',
        'background-job-drops',
        // Story 362: what an extension did, as Installed's Activity view reads it.
        'extension-activity',
        // Story 355: the media library, who may see media, and a page shown.
        'media-library',
        'media-access',
        'media-history',
        // Story 845: files imported into the media library, and exported from it.
        'media-transfer',
        'content-show',
        // Story 546: what this site has published, for a working copy that names it its live site.
        'published-items',
        // Story 548: what the live site received, listed for its working copy.
        'received-files',
        // Story 549: the site's own tables, read in its working copy's Data.
        'site-tables',
        // Story 374: the schema files, read and changed by the definition.
        'schema-files',
        'schema-edit',
        // Story 1256: member types and workflows set by an administrator.
        'member-type-edits',
        'workflow-edits',
        // Stories 386 and 420: workspaces, on unless turned off, and changes.
        // Story 790: workspaces that go live together.
        // Story 1138: a workspace asked to be published by someone who may not.
        'publish-requests',
        'releases',
        'workspace-publish',
        // Story 788: a workspace given a time.
        'workspace-schedules',
        'workspace-until',
        'workspaces',
        'changes',
        // Story 729: a change staged under its own name.
        'changes-named',
        // Story 1147: changes not published yet, by their state.
        'change-states',
        'change-actions',
        // Story 834: staged again, a source keeps the edits made in its workspace.
        'staging-keeps-edits',
        'import-deletes-files',
        // Story 1120: an import made a change of its own.
        'import-into-change',
        'import-keeps-edits',
        // Story 1221: a change that holds public files.
        'change-public-files',
        // Story 1119: a change taken is published where the request says so.
        'changes-published',
        'workspace-links',
        // Story 1257: a change made, published or undone as a job.
        'change-jobs',
        // Story 241: installed bundles, managed as Settings → Bundles does.
        'bundle-manage',
        // Story 824: extensions installed through the host.
        'extension-jobs',
        // Story 871: the version of an extension it would install.
        'extension-offer',
      ],
      environments: [{ id: 'production', name: 'production', protected: true, access: 'all' }],
    })
    const anonymous = await h.server.fetch(new Request(`${ORIGIN}${REMOTE_API_PATH}/environments`))
    expect(anonymous.status).toBe(401)
    const { api } = client(h, await tokenFor(h))
    expect(await (await api('environments')).json()).toEqual([
      {
        id: 'production',
        name: 'production',
        protected: true,
        access: 'all',
        may: {
          pull: true,
          push: true,
          apply: true,
          applyStructure: true,
          audit: true,
          backgroundJobs: true,
          extensionActivity: true,
          mediaLibrary: true,
          contentShow: true,
          schemaEdit: true,
          // Applying a change needs workspaces, which are on unless turned off (story 420).
          applyChanges: true,
        },
      },
    ])
  })
})

describe(`pulling (${dialectUnderTest})`, () => {
  test('exports the site sealed, as it is, then hands it out once ready', async () => {
    const { h } = await remoteSite()
    const { api, json, call, settle } = client(h, await tokenFor(h))
    expect((await json('environments/production/pulls', {})).status).toBe(400)
    const started = await json('environments/production/pulls', { passphrase: PASSPHRASE })
    expect(started.status).toBe(202)
    const job = (await settle(((await started.json()) as Job).id)) as Job
    expect(job.state).toBe('done')
    expect(job.download?.url).toBe(`${ORIGIN}${REMOTE_API_PATH}/jobs/${job.id}/download`)

    const file = await call(new URL(job.download?.url as string).pathname)
    expect(file.status).toBe(200)
    const bytes = new Uint8Array(await file.arrayBuffer())
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(job.download?.sha256 as string)
    const dir = temp('pulled')
    writeFileSync(join(dir, 'site.tgz'), bytes)
    await extractTarball(join(dir, 'site.tgz'), join(dir, 'out'))
    const loaded = loadBundle(join(dir, 'out'))
    expect(loaded.problems).toEqual([])
    expect(loaded.set?.manifest).toMatchObject({ scope: 'site', content: 'sealed' })
    expect(loaded.set?.manifest.people).toBeUndefined()
    expect(openBundle(loaded, PASSPHRASE).set.nodes.length).toBeGreaterThan(0)
    // Another person's job is not theirs to see.
    const writer = await signInAsGroup(h, 'writer', 'writer@example.test')
    open.push(writer)
    expect((await api(`jobs/${crypto.randomUUID()}`)).status).toBe(404)
  })

  test('needs the pull permission, which covers a copy as it is and an anonymised one (story 478)', async () => {
    const { h } = await remoteSite()
    const writer = await signInAsGroup(h, 'writer', 'writer@example.test')
    open.push(writer)
    const asWriter = client(h, await tokenFor(writer))
    expect(
      (await asWriter.json('environments/production/pulls', { passphrase: PASSPHRASE })).status,
    ).toBe(403)

    // Pull granted to writers: enough for either copy.
    const groups = await h.json<{ items: { id: string; alias: string }[] }>(
      `${V1}/user-group?take=100`,
    )
    const writers = groups.items.find((g) => g.alias === 'writer')?.id as string
    const group = await h.json<Record<string, unknown>>(`${V1}/user-group/${writers}`)
    const granted = await h.put(`${V1}/user-group/${writers}`, {
      ...group,
      fallbackPermissions: [...(group.fallbackPermissions as string[]), 'Crombolo.Remote.Pull'],
    })
    expect(granted.status).toBe(200)
    const again = client(h, await tokenFor(writer))
    expect(
      (await again.json('environments/production/pulls', { passphrase: PASSPHRASE })).status,
    ).toBe(202)
    const anonymised = await again.json('environments/production/pulls', {
      passphrase: PASSPHRASE,
      anonymised: true,
    })
    expect(anonymised.status).toBe(202)
    // An older client asked with `full`; its `false` was the anonymised copy, and still is.
    const legacy = await again.json('environments/production/pulls', {
      passphrase: PASSPHRASE,
      full: false,
    })
    expect(legacy.status).toBe(202)
    const asked = await h.server.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('action', '=', 'RemotePull')
      .orderBy('id')
      .execute()
    expect(asked.map((row) => String(row.detail).split(',')[0])).toEqual([
      'as it is',
      'anonymised',
      'anonymised',
    ])
  })
})

/** The site's own whole-site file, sealed as the CLI seals a push. */
async function pushFile(h: Harness): Promise<{ bytes: Uint8Array; sha256: string }> {
  const out = join(temp('push'), 'site.tgz')
  await exportSite(h.server.db, h.server.config, { out, sealContent: true, passphrase: PASSPHRASE })
  const bytes = new Uint8Array(readFileSync(out))
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
}

const push = (
  api: ReturnType<typeof client>['api'],
  file: { bytes: Uint8Array; sha256: string },
  sha256 = file.sha256,
) =>
  api('environments/production/pushes', {
    method: 'PUT',
    headers: {
      'content-type': 'application/gzip',
      'crombolo-sha256': sha256,
      'crombolo-passphrase': PASSPHRASE,
    },
    body: file.bytes as BodyInit,
  })

describe(`pushing (${dialectUnderTest})`, () => {
  test('replaces the environment with the file, and refuses one that changed on the way', async () => {
    const { h, home } = await remoteSite()
    const file = await pushFile(h)
    // Changed since the file was made: the push puts it back.
    const page = await h.json<Record<string, unknown>>(`${V1}/document/${home}`)
    await h.put(`${V1}/document/${home}`, {
      ...page,
      variants: [{ culture: null, segment: null, name: 'Renamed' }],
    })
    const { api, settle } = client(h, await tokenFor(h))
    const tampered = await push(api, file, '0'.repeat(64))
    expect(tampered.status).toBe(400)
    expect(((await tampered.json()) as Job['problem'])?.code).toBe('hash-mismatch')

    const started = await push(api, file)
    expect(started.status).toBe(202)
    const job = (await settle(((await started.json()) as Job).id)) as Job
    expect(job.problem).toBeUndefined()
    expect(job.state).toBe('done')
    expect(job.runId).toBeDefined()
    const after = await h.json<{ variants: { name: string }[] }>(`${V1}/document/${home}`)
    expect(after.variants[0]?.name).toBe('Home')
  })

  test('one whose step takes longer than a job may be silent is never shown as failed', async () => {
    const { h } = await remoteSite()
    const file = await pushFile(h)
    const { api, settle } = client(h, await tokenFor(h))
    let id = ''
    const shown: string[] = []
    const job = await meanwhile(
      'import:staged',
      async () => {
        while (!id) await Bun.sleep(5)
        await h.server.db.exec('UPDATE remote_job SET heartbeat_at = ? WHERE id = ?', [
          DbDate.toDb(new Date(Date.now() - 11 * 60 * 1000)),
          id,
        ])
        shown.push(((await (await api(`jobs/${id}`)).json()) as Job).state)
      },
      async () => {
        id = ((await (await push(api, file)).json()) as Job).id
        return (await settle(id)) as Job
      },
    )
    expect(shown).toEqual(['running'])
    expect(job.state).toBe('done')
  })

  test('visitors see what was pushed at once, not what this node had cached', async () => {
    const { h, home } = await remoteSite()
    const file = await pushFile(h)
    const page = await h.json<Record<string, unknown>>(`${V1}/document/${home}`)
    await h.put(`${V1}/document/${home}`, {
      ...page,
      variants: [{ culture: null, segment: null, name: 'Renamed' }],
    })
    expect(
      (await h.put(`${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] }))
        .status,
    ).toBe(200)
    expect((await h.server.cache.byKey(home))?.name).toBe('Renamed')
    const { api, settle } = client(h, await tokenFor(h))
    const job = (await settle(((await (await push(api, file)).json()) as Job).id)) as Job
    expect(job.state).toBe('done')
    // The import's cache instruction carries this node's id, which it skips: the push itself must say.
    expect((await h.server.cache.byKey(home))?.name).toBe('Home')
  })

  test('a push in the way of a scheduled workspace is refused, naming none, then made (story 789)', async () => {
    const { h, home } = await remoteSite()
    const file = await pushFile(h)
    const page = await h.json<{ variants: Array<{ name: string }> }>(`${V1}/document/${home}`)
    const named = (name: string) => ({
      ...page,
      variants: [{ culture: null, segment: null, name }],
    })
    const live = async () => {
      const answer = await h.put(`${V1}/document/${home}/publish`, {
        publishSchedules: [{ culture: null }],
      })
      expect(answer.status, await answer.clone().text()).toBe(200)
    }
    await h.put(`${V1}/document/${home}`, named('Renamed'))
    await live()
    const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
    const { key } = (await (await h.post(workspaces, { name: 'Sale' })).json()) as { key: string }
    const saved = await h.call(`${V1}/document/${home}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify(named('Sale home')),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const at = new Date(Date.now() + 40 * 3600_000).toISOString()
    const timed = await h.post(`${workspaces}/${key}/publish`, { at })
    expect(timed.status, await timed.clone().text()).toBe(200)

    const groups = await h.json<{ items: { id: string; alias: string }[] }>(
      `${V1}/user-group?take=100`,
    )
    const accounts = `${BACKOFFICE}/crombolo/api/service-accounts`
    const admins = groups.items.find((g) => g.alias === 'admin')?.id
    const account = (await (
      await h.post(accounts, { name: 'Deploys', groupKeys: [admins] })
    ).json()) as { key: string }
    const issued = (await (await h.post(`${accounts}/${account.key}/clients`, {})).json()) as {
      clientId: string
      secret: string
    }
    const signed = await h.server.fetch(
      new Request(`${ORIGIN}${V1}/security/back-office/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: issued.clientId,
          client_secret: issued.secret,
        }).toString(),
      }),
    )
    const { access_token } = (await signed.json()) as { access_token: string }

    const { api, settle } = client(h, await tokenFor(h))
    for (const who of [api, client(h, access_token).api]) {
      const sent = (await (await push(who, file)).json()) as Job
      const job = (await settle(sent.id)) as Job
      expect(job).toMatchObject({
        state: 'refused',
        problem: { status: 409, code: 'ScheduledChange', scheduled: [{ at }] },
      })
      expect(JSON.stringify(job)).not.toContain('Sale')
    }
    const now = async () => (await h.json<typeof page>(`${V1}/document/${home}`)).variants[0]?.name
    expect(await now()).toBe('Renamed')

    const going: typeof api = (path, init) =>
      api(path, { ...init, headers: { ...init?.headers, 'crombolo-accept': 'scheduled' } })
    const made = (await (await push(going, file)).json()) as Job
    expect(await settle(made.id)).toMatchObject({ state: 'done' })
    expect(await now()).toBe('Home')
  })

  test('a push while editing is paused is refused before a job is made, and one under way ends so (story 860)', async () => {
    const { h } = await remoteSite({ protected: true, approvals: true }, { secretKey: SECRET_KEY })
    const file = await pushFile(h)
    const mine = client(h, await tokenFor(h))
    const colleague = await signInAsGroup(h, 'admin', 'colleague@example.test')
    open.push(colleague)
    const waiting = (await (await push(mine.api, file)).json()) as Job
    const jobs = async () =>
      (await h.server.db.q.selectFrom('remote_job').select('id').execute()).length
    expect(await jobs()).toBe(1)

    await pauseWrites(h.server.db, { reason: 'a restore' })
    const said = {
      status: 503,
      code: 'editing-paused',
      title: 'Editing is paused, so nothing was changed',
      detail: 'a restore',
    }
    const refused = await push(mine.api, file)
    expect(refused.status).toBe(503)
    expect(await refused.json()).toMatchObject(said)
    expect(await jobs()).toBe(1)

    await colleague.call(`${REMOTE_API_PATH}/jobs/${waiting.id}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    const { status: _status, ...problem } = said
    expect(await mine.settle(waiting.id)).toMatchObject({ state: 'refused', problem })
  })

  test('a push can be checked first: what it would recycle and remove, nothing written', async () => {
    const { h, root } = await remoteSite()
    writeFileSync(join(root, 'css', 'old.css'), 'body {}\n')
    const { json } = client(h, await tokenFor(h))
    const checked = await json('environments/production/pushes/check', {
      nodes: [],
      files: [
        'schema/schema.ts',
        'components/content-types/contentPage.type.ts',
        'components/content-types/contentPage.tsx',
      ],
    })
    expect(checked.status).toBe(200)
    expect(await checked.json()).toEqual({
      environment: 'production',
      recycles: { document: 1, media: 1 },
      removesFiles: ['styles/old.css'],
      keepsPeople: true,
    })
    const pages = await h.server.db.query(
      "SELECT id FROM node WHERE text = 'Home' AND trashed = ?",
      [h.server.db.dialect.boolValue(false)],
    )
    expect(pages).toHaveLength(1)
  })

  test('a protected environment needs its own permission', async () => {
    const { h } = await remoteSite({ protected: true })
    const writer = await signInAsGroup(h, 'writer', 'writer@example.test')
    open.push(writer)
    const groups = await h.json<{ items: { id: string; alias: string }[] }>(
      `${V1}/user-group?take=100`,
    )
    const writers = groups.items.find((g) => g.alias === 'writer')?.id as string
    const group = await h.json<Record<string, unknown>>(`${V1}/user-group/${writers}`)
    await h.put(`${V1}/user-group/${writers}`, {
      ...group,
      fallbackPermissions: [...(group.fallbackPermissions as string[]), 'Crombolo.Remote.Push'],
    })
    const asWriter = client(h, await tokenFor(writer))
    const refused = await push(asWriter.api, await pushFile(h))
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as Job['problem'])?.code).toBe('forbidden-protected')
  })

  test('with approvals on, a protected push waits for someone else to approve it', async () => {
    const { h, home } = await remoteSite(
      { protected: true, approvals: true },
      { secretKey: SECRET_KEY },
    )
    const file = await pushFile(h)
    const page = await h.json<Record<string, unknown>>(`${V1}/document/${home}`)
    await h.put(`${V1}/document/${home}`, {
      ...page,
      variants: [{ culture: null, segment: null, name: 'Renamed' }],
    })
    const mine = client(h, await tokenFor(h))
    const started = await push(mine.api, file)
    const waiting = (await started.json()) as Job
    expect(waiting.state).toBe('approval-required')
    expect(waiting.approvalUrl).toBe(`${ORIGIN}/crombolo/remote-approval?job=${waiting.id}`)
    const own = await mine.api(`jobs/${waiting.id}/approve`, { method: 'POST' })
    expect(own.status).toBe(403)
    expect(((await own.json()) as Job['problem'])?.code).toBe('own-push')

    const colleague = await signInAsGroup(h, 'admin', 'colleague@example.test')
    open.push(colleague)
    // The approval page, as the colleague opens it from the link.
    expect((await colleague.call(`/crombolo/remote-approval?job=${waiting.id}`)).status).toBe(200)
    const approved = await colleague.call(`${REMOTE_API_PATH}/jobs/${waiting.id}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ comment: 'Checked the release notes' }),
    })
    expect(approved.status).toBe(200)
    const job = (await mine.settle(waiting.id)) as Job & { decisionComment?: string }
    expect(job.state).toBe('done')
    // Story 240: the decision's comment is kept with the push.
    expect(job.decisionComment).toBe('Checked the release notes')
    const after = await h.json<{ variants: { name: string }[] }>(`${V1}/document/${home}`)
    expect(after.variants[0]?.name).toBe('Home')
    const twice = await colleague.call(`${REMOTE_API_PATH}/jobs/${waiting.id}/decline`, {
      method: 'POST',
    })
    expect(twice.status).toBe(409)
  })

  test('a declined push changes nothing', async () => {
    const { h } = await remoteSite({ protected: true, approvals: true }, { secretKey: SECRET_KEY })
    const mine = client(h, await tokenFor(h))
    const waiting = (await (await push(mine.api, await pushFile(h))).json()) as Job
    const colleague = await signInAsGroup(h, 'admin', 'colleague@example.test')
    open.push(colleague)
    const declined = await colleague.call(`${REMOTE_API_PATH}/jobs/${waiting.id}/decline`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ comment: 'Not before Monday' }),
    })
    const job = (await declined.json()) as Job & { decisionComment?: string }
    expect(job.state).toBe('refused')
    // Story 240: why, for the person who pushed it, and in the audit.
    expect(job.decisionComment).toBe('Not before Monday')
    expect((job.problem as { detail?: string } | undefined)?.detail).toBe('Not before Monday')
    const audited = await h.server.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('action', '=', 'RemotePushDeclined')
      .execute()
    expect(audited.map((a) => a.detail).join(' ')).toContain('Not before Monday')
  })
})

describe(`jobs over time (${dialectUnderTest})`, () => {
  test('a job whose server stopped is reported as stopped, and an approval expires', async () => {
    const { h } = await remoteSite({ protected: true, approvals: true }, { secretKey: SECRET_KEY })
    const db = h.server.db
    const mine = client(h, await tokenFor(h))
    const waiting = (await (await push(mine.api, await pushFile(h))).json()) as Job
    await db.exec('UPDATE remote_job SET expires_at = ? WHERE id = ?', [
      DbDate.toDb(new Date(Date.now() - 1000)),
      waiting.id,
    ])
    const colleague = await signInAsGroup(h, 'admin', 'colleague@example.test')
    open.push(colleague)
    const late = await colleague.call(`${REMOTE_API_PATH}/jobs/${waiting.id}/approve`, {
      method: 'POST',
    })
    expect(late.status).toBe(409)
    expect(((await late.json()) as Job['problem'])?.code).toBe('approval-expired')

    await new RemoteJobRepository(db).create({
      id: crypto.randomUUID(),
      kind: 'pull',
      environment: 'production',
      requestedBy: (await h.json<{ id: string }>(`${V1}/user/current`)).id,
      requestedByName: 'Administrator',
      options: {},
      state: 'running',
      expiresAt: new Date(Date.now() + 60_000),
    })
    const [row] = await db.query<{ id: string }>(
      "SELECT id FROM remote_job WHERE state = 'running'",
    )
    await db.exec('UPDATE remote_job SET heartbeat_at = ? WHERE id = ?', [
      DbDate.toDb(new Date(Date.now() - 60 * 60 * 1000)),
      row?.id,
    ])
    const stopped = (await (await mine.api(`jobs/${row?.id}`)).json()) as Job
    expect(stopped.state).toBe('failed')
    expect(stopped.problem?.code).toBe('interrupted')
  })
})

describe(`media by reference (${dialectUnderTest})`, () => {
  test('a pull names the media files, and each is fetched on its own', async () => {
    const { h } = await remoteSite()
    const { api, json, call, settle } = client(h, await tokenFor(h))
    const started = await json('environments/production/pulls', {
      passphrase: PASSPHRASE,
      media: 'referenced',
    })
    const job = (await settle(((await started.json()) as Job).id)) as Job
    const dir = temp('pulled')
    writeFileSync(
      join(dir, 'site.tgz'),
      new Uint8Array(
        await (await call(new URL(job.download?.url as string).pathname)).arrayBuffer(),
      ),
    )
    await extractTarball(join(dir, 'site.tgz'), join(dir, 'out'))
    const manifest = loadBundle(join(dir, 'out')).set?.manifest
    expect(manifest?.media).toBe('referenced')
    const [blob] = manifest?.blobs ?? []
    expect(blob?.etag).toBeTruthy()
    expect(blob?.size).toBe(3)

    const links = (await (
      await json('environments/production/media/links', { keys: [blob?.key, 'nope/missing.png'] })
    ).json()) as {
      links: Record<string, { url: string; etag: string } | null>
    }
    expect(links.links['nope/missing.png']).toBeNull()
    const link = links.links[blob?.key as string]
    const fetched = await call(new URL(link?.url as string).pathname)
    expect([...new Uint8Array(await fetched.arrayBuffer())]).toEqual([7, 7, 7])

    const have = (await (
      await json('environments/production/media/have', {
        blobs: [{ key: blob?.key, etag: blob?.etag }, { key: 'new/file.png' }],
      })
    ).json()) as { have: string[] }
    expect(have.have).toEqual([blob?.key as string])
    const bytes = new Uint8Array([1, 2]) as Uint8Array<ArrayBuffer>
    const put = await api('environments/production/media/new/file.png', {
      method: 'PUT',
      headers: { 'crombolo-sha256': createHash('sha256').update(bytes).digest('hex') },
      body: bytes,
    })
    expect(put.status).toBe(204)
    const hidden = await api('environments/production/media/.remote/anything', { method: 'GET' })
    expect(hidden.status).toBe(400)

    // Story 868: a person's picture is for the back office alone.
    const face = 'people/ada.webp'
    await fileSystemMediaStore(h.server.config.mediaDir).put(face, bytes)
    const asked = (await (
      await json('environments/production/media/links', { keys: [face] })
    ).json()) as { links: Record<string, unknown> }
    expect(asked.links[face]).toBeNull()
    for (const method of ['GET', 'PUT'])
      expect((await api(`environments/production/media/${face}`, { method })).status).toBe(400)
  })
})

describe(`the body limit (${dialectUnderTest})`, () => {
  test('an upload may be large, every other request keeps the usual limit', async () => {
    const { h } = await remoteSite({}, { maxRequestBodyBytes: 1024 })
    const serve = h.server.serveOptions.fetch as unknown as (
      request: Request,
      server: { requestIP(): null },
    ) => Promise<Response>
    const big = new Uint8Array(4096)
    const elsewhere = await serve(
      new Request(`${ORIGIN}${V1}/document`, {
        method: 'POST',
        headers: { 'content-length': String(big.length) },
        body: big,
      }),
      { requestIP: () => null },
    )
    expect(elsewhere.status).toBe(413)
    const upload = await serve(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/pushes`, {
        method: 'PUT',
        headers: { 'content-length': String(big.length) },
        body: big,
      }),
      { requestIP: () => null },
    )
    expect(upload.status).toBe(401)
  })
})
