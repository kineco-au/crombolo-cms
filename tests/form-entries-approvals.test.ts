/**
 * Story 542: form entries in Approvals, from the site that holds them. The back office's
 * `form-entries` routes over this site's own entries (the overview, Entries to review, a
 * decision with its approve handlers and audit, an entry's files, who may read them), the
 * remote protocol's `form-entries-held` routes another site reads them through, and two
 * sites, one the other's source.
 *
 * The holding site in the two-site tests runs on SQLite whatever the suite's dialect, as in
 * members-elsewhere.test.ts: two sites cannot share the suite's one Postgres database.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import {
  AuditLog,
  ContentTypeRepository,
  type FormEntry,
  FormEntryRepository,
  FormHandlerRepository,
  RemoteTrustRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  JWT_TOKEN_TYPE,
  loadConfig,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
  TOKEN_EXCHANGE_GRANT,
} from '@crombolo/server'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const ENTRIES = `${BACKOFFICE}/crombolo/api/form-entries`
const CONTACT_KEY = '9c4a7d1e-0542-4b2a-9f31-6d8e2c5a7b40'
const NEWSLETTER_KEY = '9c4a7d1e-1542-4b2a-9f31-6d8e2c5a7b40'
const CLIENT = { id: 'crombolo-back-office-forms-542', secret: 'a-content-site-secret-542' }

/** Reviewed: its entries wait for someone, and approving one runs its approve handler. */
const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  key: '${CONTACT_KEY}',
  name: 'Contact us',
  requiresApproval: true,
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'Email address' },
            { alias: 'orderNumber', type: 'shortAnswer', caption: 'Order number', sensitive: true },
            { alias: 'cv', type: 'fileUpload', caption: 'CV' },
          ],
        },
      ],
    },
  ],
  get handlers() {
    return [
      {
        type: 'sendEmail',
        name: 'Tell the team',
        on: 'approve',
        settings: { to: 'enquiries@example.com', subject: 'Approved: {email}' },
      },
    ]
  },
})
`

const NEWSLETTER = `import { form } from '@crombolo/crombolo/schema'

export const newsletter = form({
  key: '${NEWSLETTER_KEY}',
  name: 'Newsletter',
  pages: [{ groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email address' }] }] }],
})
`

const TYPE = `import { formPicker, pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    contactForm: { type: formPicker, name: 'Contact form' },
  },
})
`

const VIEW = `import { Form } from '@crombolo/crombolo'
export default function Page({ model, submission }) {
  return <Form form={model.value('contactForm')} submission={submission} />
}
`

const REMOTE = {
  enabled: true,
  environment: 'live',
  protected: false,
  approvals: false,
  maxUploadBytes: 1024 ** 2,
  access: 'content',
} as const

const open: Harness[] = []
const served: Array<ReturnType<typeof Bun.serve>> = []
const dirs: string[] = []
afterEach(async () => {
  while (served.length > 0) served.pop()?.stop(true)
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

/** A site with the two forms, and a page carrying the contact form for visitors to send. */
async function site(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'form-entries-approvals-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/forms/contactUs.form.ts': CONTACT,
    'components/forms/newsletter.form.ts': NEWSLETTER,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      ...config,
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const created = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [{ alias: 'contactForm', culture: null, segment: null, value: CONTACT_KEY }],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  if (created.status !== 201) throw new Error(`create ${created.status}: ${await created.text()}`)
  await h.put(`${V1}/document/${created.headers.get('umb-generated-resource')}/publish`, {
    publishSchedules: [],
  })

  const entries = new FormEntryRepository(h.server.db)
  const add = (formKey: string, email: string, more: FormEntry['values'] = []) =>
    entries.create({
      formKey,
      formAlias: formKey === CONTACT_KEY ? 'contactUs' : 'newsletter',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'email', values: [email] }, ...more],
    })
  /** Sends the contact form as a visitor, a file with it; the entry's id. */
  const send = async (email: string, file: File) => {
    const markup = await (await h.server.fetch(new Request(`${ORIGIN}/`))).text()
    const body = new FormData()
    body.set('email', email)
    body.set('cv', file)
    body.set('_crombolo_token', /name="_crombolo_token" value="([^"]+)"/.exec(markup)?.[1] ?? '')
    body.set('_crombolo_at', /name="_crombolo_at" value="([^"]+)"/.exec(markup)?.[1] ?? '')
    const sent = await h.server.fetch(
      new Request(`${ORIGIN}/crombolo/forms/${CONTACT_KEY}`, {
        method: 'POST',
        body,
        headers: { referer: `${ORIGIN}/`, accept: 'application/json' },
      }),
    )
    expect(sent.status, await sent.clone().text()).toBe(200)
    return ((await sent.json()) as { entryId: string }).entryId
  }
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  return { h, entries, add, send, remote, runs: new FormHandlerRepository(h.server.db) }
}

/** A client in a group holding exactly these verbs, and no section. */
async function asGroup(h: Harness, alias: string, permissions: string[]) {
  const created = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections: [],
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: permissions,
    permissions: [],
  })
  if (created.status !== 201) throw new Error(`group ${created.status}: ${await created.text()}`)
  const signed = await signInAsGroup(h, alias, `${alias}@example.com`)
  open.push(signed)
  return signed
}

interface Overview {
  access: { read: boolean; manage: boolean; sensitive: boolean }
  pageApprovals: boolean
  source: string | null
  forms: Array<{
    key: string
    alias: string
    name: string
    reviewed: boolean
    entries: number
    toReview: number
  }>
  toReview: number
  unavailable?: true
  message?: string
  sentHere?: { forms: Overview['forms']; toReview: number }
}

type Shown = {
  id: string
  formName: string
  state: string
  values: Array<{ fieldAlias: string; values: string[]; redacted: boolean; file?: true }>
}

describe(`form entries in Approvals (${dialectUnderTest}, story 542)`, () => {
  test('the overview counts each form, and only reviewed forms have entries to review', async () => {
    const s = await site()
    const first = await s.add(CONTACT_KEY, 'jo@example.com')
    await s.add(CONTACT_KEY, 'sam@example.com')
    await s.add(NEWSLETTER_KEY, 'ana@example.com')
    await s.add(NEWSLETTER_KEY, 'bo@example.com')
    await s.entries.setState(first.id, 'approved')

    const overview = await s.h.json<Overview>(ENTRIES)
    expect(overview).toMatchObject({
      access: { read: true, manage: true, sensitive: true },
      pageApprovals: true,
      source: null,
      toReview: 1,
    })
    expect(overview.sentHere).toBeUndefined()
    expect(overview.unavailable).toBeUndefined()
    const byAlias = Object.fromEntries(overview.forms.map((form) => [form.alias, form]))
    expect(byAlias.contactUs).toEqual({
      key: CONTACT_KEY,
      alias: 'contactUs',
      name: 'Contact us',
      reviewed: true,
      entries: 2,
      toReview: 1,
    })
    expect(byAlias.newsletter).toMatchObject({ reviewed: false, entries: 2, toReview: 0 })
  })

  test('Entries to review lists only the submitted entries of reviewed forms, newest first', async () => {
    const s = await site()
    const older = await s.add(CONTACT_KEY, 'jo@example.com')
    const decided = await s.add(CONTACT_KEY, 'sam@example.com')
    await s.add(NEWSLETTER_KEY, 'ana@example.com')
    await new Promise((resolve) => setTimeout(resolve, 5))
    const newer = await s.add(CONTACT_KEY, 'bo@example.com')
    await s.entries.setState(decided.id, 'rejected')

    const review = await s.h.json<{ total: number; items: Shown[] }>(`${ENTRIES}/review`)
    expect(review.total).toBe(2)
    expect(review.items.map((entry) => entry.id)).toEqual([newer.id, older.id])
    expect(review.items.every((entry) => entry.formName === 'Contact us')).toBe(true)
    expect((await s.h.post(`${ENTRIES}/review`, {})).status).toBe(405)
  })

  test('approving queues the approve handlers and is audited; rejecting and reopening are too', async () => {
    const s = await site()
    const entry = await s.add(CONTACT_KEY, 'jo@example.com')
    const approved = await s.h.post(`${ENTRIES}/entries/${entry.id}/state`, { state: 'approved' })
    expect(approved.status).toBe(200)
    expect(await approved.json()).toEqual({ id: entry.id, state: 'approved' })
    const due = await s.runs.due()
    expect(due.map((run) => [run.entryId, run.handlerName, run.runOn])).toEqual([
      [entry.id, 'Tell the team', 'approve'],
    ])

    expect(
      (await s.h.post(`${ENTRIES}/entries/${entry.id}/state`, { state: 'rejected' })).status,
    ).toBe(200)
    expect(
      (await s.h.post(`${ENTRIES}/entries/${entry.id}/state`, { state: 'submitted' })).status,
    ).toBe(200)
    expect((await s.runs.counts()).pending).toBe(1)

    const audited = (
      await new AuditLog(s.h.server.db).query({ entityKey: entry.id }, { skip: 0, take: 10 })
    ).items
    expect(audited.map((e) => e.action).sort()).toEqual([
      'Approved form entry',
      'Rejected form entry',
      'Reopened form entry',
    ])
    for (const e of audited)
      expect(e).toMatchObject({
        category: 'content',
        entityType: 'FormEntry',
        entityName: 'Contact us',
        userName: 'Administrator',
      })

    expect(
      (await s.h.post(`${ENTRIES}/entries/${entry.id}/state`, { state: 'maybe' })).status,
    ).toBe(400)
    expect(
      (await s.h.post(`${ENTRIES}/entries/${randomUUID()}/state`, { state: 'approved' })).status,
    ).toBe(404)
  })

  test('an entry’s file is served by its address, and no other address is', async () => {
    const s = await site()
    const id = await s.send('jo@example.com', new File(['my cv'], 'cv.txt', { type: 'text/plain' }))
    const shown = await s.h.json<Shown>(`${ENTRIES}/entries/${id}`)
    const cv = shown.values.find((value) => value.fieldAlias === 'cv')
    expect(cv?.file).toBe(true)
    expect(shown.values.find((value) => value.fieldAlias === 'email')?.file).toBeUndefined()
    const src = cv?.values[0] as string
    expect(src).toMatch(/^\/media\/.+\/cv\.txt$/)

    const file = await s.h.call(`${ENTRIES}/entries/${id}/file?src=${encodeURIComponent(src)}`)
    expect(file.status).toBe(200)
    expect(await file.text()).toBe('my cv')

    const other = await s.add(CONTACT_KEY, 'sam@example.com')
    // Another entry's file, a value that is not a file, and nothing: none is served.
    for (const [entry, asked] of [
      [other.id, src],
      [id, 'jo@example.com'],
      [id, '/media/elsewhere/cv.txt'],
      [id, ''],
    ] as const)
      expect(
        (await s.h.call(`${ENTRIES}/entries/${entry}/file?src=${encodeURIComponent(asked)}`))
          .status,
        `${entry} ${asked}`,
      ).toBe(404)
  })

  test('without Form entries Read every route refuses; with it, Approvals shows', async () => {
    const s = await site()
    const entry = await s.add(CONTACT_KEY, 'jo@example.com')
    const nobody = await asGroup(s.h, 'noEntries', [])
    for (const path of [
      '',
      '/review',
      `/forms/${CONTACT_KEY}`,
      `/forms/${CONTACT_KEY}/csv`,
      `/entries/${entry.id}`,
    ]) {
      const refused = await nobody.call(`${ENTRIES}${path}`)
      expect(refused.status, path).toBe(403)
      expect(((await refused.json()) as { message: string }).message).toBe(
        'This user may not read form entries.',
      )
    }
    const me = await nobody.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    expect(me.allowedSections).not.toContain('Crombolo.Section.Workflow')

    const reader = await asGroup(s.h, 'entryReader', ['Crombolo.FormEntry.Read'])
    const shown = await reader.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    expect(shown.allowedSections).toContain('Crombolo.Section.Workflow')
    const overview = await reader.json<Overview>(ENTRIES)
    expect(overview).toMatchObject({
      access: { read: true, manage: false, sensitive: false },
      pageApprovals: false,
    })
    // Reading is not reviewing.
    expect(
      (await reader.post(`${ENTRIES}/entries/${entry.id}/state`, { state: 'approved' })).status,
    ).toBe(403)
    expect((await reader.del(`${ENTRIES}/entries/${entry.id}`)).status).toBe(403)
    expect((await s.entries.byId(entry.id))?.state).toBe('submitted')
  })
})

describe(`the remote protocol's form-entries-held (${dialectUnderTest}, story 542)`, () => {
  test('is offered, and answers as the back office does, sensitive values withheld when asked', async () => {
    const s = await site({ remote: REMOTE })
    const discovery = (await (
      await s.h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('form-entries-held')

    const entry = await s.add(CONTACT_KEY, 'jo@example.com', [
      { fieldAlias: 'orderNumber', values: ['A-1234'] },
    ])
    const overview = (await (await s.remote(s.h, 'GET', 'form-entries-held')).json()) as Overview
    expect(overview.toReview).toBe(1)
    expect(overview.forms.find((form) => form.alias === 'contactUs')?.entries).toBe(1)
    const review = (await (await s.remote(s.h, 'GET', 'form-entries-held/review')).json()) as {
      items: Shown[]
    }
    expect(review.items.map((e) => e.id)).toEqual([entry.id])

    const order = (shown: Shown) => shown.values.find((v) => v.fieldAlias === 'orderNumber')
    const full = (await (
      await s.remote(s.h, 'GET', `form-entries-held/entries/${entry.id}`)
    ).json()) as Shown
    expect(order(full)?.values).toEqual(['A-1234'])
    const withheld = await s.remote(
      s.h,
      'GET',
      `form-entries-held/entries/${entry.id}?sensitive=false`,
    )
    const text = await withheld.text()
    expect(text).not.toContain('A-1234')
    expect(order(JSON.parse(text) as Shown)?.redacted).toBe(true)
    expect(
      (await s.remote(s.h, 'GET', `form-entries-held/forms/${CONTACT_KEY}/csv?sensitive=false`))
        .status,
    ).toBe(403)

    const decided = await s.remote(s.h, 'POST', `form-entries-held/entries/${entry.id}/state`, {
      state: 'approved',
    })
    expect(decided.status).toBe(200)
    expect((await s.entries.byId(entry.id))?.state).toBe('approved')
    expect((await s.runs.counts()).pending).toBe(1)
    expect((await s.remote(s.h, 'GET', 'form-entries-held/nothing')).status).toBe(404)
  })

  test('needs Form entries Read', async () => {
    const s = await site({ remote: REMOTE })
    await s.add(CONTACT_KEY, 'jo@example.com')
    const writer = await signInAsGroup(s.h, 'writer', 'writer-542@example.com')
    open.push(writer)
    expect((await s.remote(writer, 'GET', 'form-entries-held')).status).toBe(403)
  })

  test('is not there on a site whose own entries another site holds', async () => {
    const s = await site({
      remote: REMOTE,
      forms: { entriesSource: 'http://127.0.0.1:9', client: CLIENT },
    })
    const discovery = (await (
      await s.h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).not.toContain('form-entries-held')
    expect((await s.remote(s.h, 'GET', 'form-entries-held')).status).toBe(404)
  })

  describe('and CI', () => {
    let issuer = ''
    let oidc: ReturnType<typeof Bun.serve>
    let privateKey: CryptoKey
    beforeAll(async () => {
      const pair = await generateKeyPair('RS256')
      privateKey = pair.privateKey
      const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256', use: 'sig' }
      oidc = Bun.serve({
        port: 0,
        fetch(request) {
          const { pathname } = new URL(request.url)
          if (pathname === '/.well-known/openid-configuration')
            return Response.json({ issuer, jwks_uri: `${issuer}/jwks` })
          if (pathname === '/jwks') return Response.json({ keys: [jwk] })
          return new Response('Not Found', { status: 404 })
        },
      })
      issuer = `http://localhost:${oidc.port}`
    })
    afterAll(() => oidc.stop(true))

    test('is refused, as entries are read and decided by a person', async () => {
      const s = await site({ remote: { ...REMOTE, oidcIssuers: [issuer] } })
      const entry = await s.add(CONTACT_KEY, 'jo@example.com')
      await new RemoteTrustRepository(s.h.server.db).create(
        {
          name: 'Deploys',
          issuer,
          repository: 'acme/site',
          refKind: 'branch',
          refValue: 'main',
          permissions: [RemotePermissions.Pull, RemotePermissions.Push],
        },
        'test',
      )
      const now = Math.floor(Date.now() / 1000)
      const identity = await new SignJWT({
        project_path: 'acme/site',
        ref: 'main',
        ref_type: 'branch',
        pipeline_id: '42',
        job_id: '7',
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setIssuer(issuer)
        .setAudience(ORIGIN)
        .setIssuedAt(now)
        .setExpirationTime(now + 300)
        .setJti(randomUUID())
        .sign(privateKey)
      const api = `${ORIGIN}${REMOTE_API_PATH}`
      const exchanged = await s.h.server.fetch(
        new Request(`${api}/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: TOKEN_EXCHANGE_GRANT,
            subject_token: identity,
            subject_token_type: JWT_TOKEN_TYPE,
          }),
        }),
      )
      expect(exchanged.status, await exchanged.clone().text()).toBe(200)
      const token = ((await exchanged.json()) as { access_token: string }).access_token
      for (const [method, path] of [
        ['GET', 'form-entries-held'],
        ['GET', `form-entries-held/entries/${entry.id}`],
        ['POST', `form-entries-held/entries/${entry.id}/state`],
        ['POST', 'form-entries/state'],
      ] as const) {
        const answer = await s.h.server.fetch(
          new Request(`${api}/environments/live/${path}`, {
            method,
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            ...(method === 'GET' ? {} : { body: JSON.stringify({ state: 'approved' }) }),
          }),
        )
        expect(answer.status, `${method} ${path}`).toBe(403)
        expect(((await answer.json()) as { code: string }).code).toBe('needs-person')
      }
      expect((await s.entries.byId(entry.id))?.state).toBe('submitted')
    })
  })
})

describe('the setting (story 542)', () => {
  const env = [
    'CROMBOLO_FORM_ENTRIES_SOURCE',
    'CROMBOLO_FORMS_CLIENT_ID',
    'CROMBOLO_FORMS_CLIENT_SECRET',
    'CROMBOLO_FORMS_ACTORS_FROM',
    'CROMBOLO_MEMBERS_SOURCE',
    'CROMBOLO_MEMBERS_CLIENT_ID',
    'CROMBOLO_MEMBERS_CLIENT_SECRET',
  ] as const
  const withEnv = (values: Partial<Record<(typeof env)[number], string>>, run: () => void) => {
    const before = Object.fromEntries(env.map((name) => [name, process.env[name]]))
    try {
      for (const name of env) delete process.env[name]
      Object.assign(process.env, values)
      run()
    } finally {
      for (const name of env)
        if (before[name] === undefined) delete process.env[name]
        else process.env[name] = before[name]
    }
  }

  test('is read from the environment, and the file wins', () => {
    withEnv(
      {
        CROMBOLO_FORM_ENTRIES_SOURCE: 'https://www.example.com/',
        CROMBOLO_FORMS_CLIENT_ID: 'crombolo-back-office-a',
        CROMBOLO_FORMS_CLIENT_SECRET: 'a-secret',
        CROMBOLO_FORMS_ACTORS_FROM: ' one , two ,',
      },
      () => {
        expect(loadConfig({}).forms).toMatchObject({
          entriesSource: 'https://www.example.com',
          client: { id: 'crombolo-back-office-a', secret: 'a-secret' },
          actorsFrom: ['one', 'two'],
        })
        expect(
          loadConfig({ forms: { entriesSource: 'http://live.test:8080', actorsFrom: ['three'] } })
            .forms,
        ).toMatchObject({ entriesSource: 'http://live.test:8080', actorsFrom: ['three'] })
      },
    )
  })

  test('signs in with the members client where it names none', () => {
    const members = { id: 'crombolo-back-office-m', secret: 'members-secret' }
    withEnv({}, () => {
      expect(
        loadConfig({
          members: { source: 'https://members.example.com', client: members },
          forms: { entriesSource: 'https://live.example.com' },
        }).forms,
      ).toMatchObject({ entriesSource: 'https://live.example.com', client: members })
    })
  })

  test('without it, entries are the site’s own; trusted accounts alone may still be named', () => {
    withEnv({}, () => {
      expect(loadConfig({}).forms).toBeUndefined()
      expect(loadConfig({ forms: { actorsFrom: ['a'] } }).forms).toEqual({ actorsFrom: ['a'] })
    })
  })

  test('a missing client, a malformed source or a bad time limit refuses to boot, saying which', () => {
    withEnv({}, () => {
      expect(() => loadConfig({ forms: { entriesSource: 'https://www.example.com' } })).toThrow(
        'no service account there is named: set forms.client, or CROMBOLO_FORMS_CLIENT_ID and CROMBOLO_FORMS_CLIENT_SECRET, or members.client.',
      )
      for (const bad of ['www.example.com', 'ftp://example.com', 'https://example.com/entries'])
        expect(() =>
          loadConfig({ forms: { entriesSource: bad, client: { id: 'a', secret: 'b' } } }),
        ).toThrow(`forms.entriesSource is "${bad}": it is the address of the site that holds`)
      expect(() => loadConfig({ forms: { actorsFrom: [' '] } })).toThrow(
        'forms.actorsFrom in crombolo.config.ts is a list of API client ids.',
      )
      expect(() =>
        loadConfig({
          forms: {
            entriesSource: 'https://www.example.com',
            client: { id: 'a', secret: 'b' },
            timeoutMs: 0,
          },
        }),
      ).toThrow('forms.timeoutMs is 0: it is a whole number of milliseconds, at least 1.')
    })
    withEnv({ CROMBOLO_FORM_ENTRIES_SOURCE: 'not an address' }, () => {
      expect(() => loadConfig({ forms: { client: { id: 'a', secret: 'b' } } })).toThrow(
        'forms.entriesSource is "not an address"',
      )
    })
  })
})

/** Story 461: what the address the working copy calls does: pass to the holding site, or fail. */
type FrontMode = 'up' | 'fail'

describe(`two sites, one the other's source (${dialectUnderTest}, story 542)`, () => {
  async function sites() {
    const holding = await site({
      dialect: 'sqlite',
      sqliteFile: ':memory:',
      apiClient: CLIENT,
      forms: { actorsFrom: [CLIENT.id] },
      remote: REMOTE,
    })
    const front = { mode: 'up' as FrontMode }
    const frontServer = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: (request) =>
        front.mode === 'fail'
          ? new Response('Service Unavailable', { status: 503 })
          : holding.h.server.fetch(request),
    })
    served.push(frontServer)
    const source = `http://127.0.0.1:${frontServer.port}`
    const copy = await site({ forms: { entriesSource: source, client: CLIENT } })
    return { holding, copy, front, source }
  }

  test('the working copy reads and decides the holding site’s entries, as the person', async () => {
    const { holding, copy, source } = await sites()
    const there = await holding.add(CONTACT_KEY, 'jo@example.com', [
      { fieldAlias: 'orderNumber', values: ['A-1234'] },
    ])
    await holding.add(NEWSLETTER_KEY, 'ana@example.com')
    const sentHere = await copy.add(NEWSLETTER_KEY, 'tester@example.com')

    const overview = await copy.h.json<Overview>(ENTRIES)
    expect(overview.source).toBe(source)
    expect(overview.unavailable).toBeUndefined()
    expect(overview.toReview).toBe(1)
    expect(
      Object.fromEntries(overview.forms.map((form) => [form.alias, form.entries])),
    ).toMatchObject({ contactUs: 1, newsletter: 1 })
    expect(overview.sentHere?.forms.find((form) => form.alias === 'newsletter')?.entries).toBe(1)

    const listed = await copy.h.json<{ total: number; items: Shown[] }>(
      `${ENTRIES}/forms/${CONTACT_KEY}`,
    )
    expect(listed.items.map((entry) => entry.id)).toEqual([there.id])
    const mine = await copy.h.json<{ items: Shown[] }>(
      `${ENTRIES}/forms/${NEWSLETTER_KEY}?here=true`,
    )
    expect(mine.items.map((entry) => entry.id)).toEqual([sentHere.id])
    const review = await copy.h.json<{ items: Shown[] }>(`${ENTRIES}/review`)
    expect(review.items.map((entry) => entry.id)).toEqual([there.id])

    // Someone here without sensitive answers sees none of the holding site's.
    const reader = await asGroup(copy.h, 'entryReader', [
      'Crombolo.FormEntry.Read',
      'Crombolo.FormEntry.Manage',
    ])
    const text = await (await reader.call(`${ENTRIES}/entries/${there.id}`)).text()
    expect(text).not.toContain('A-1234')
    expect(text).toContain('"redacted":true')

    const decided = await reader.post(`${ENTRIES}/entries/${there.id}/state`, {
      state: 'approved',
    })
    expect(decided.status, await decided.clone().text()).toBe(200)
    expect((await holding.entries.byId(there.id))?.state).toBe('approved')
    expect((await holding.runs.counts()).pending).toBe(1)
    expect((await copy.runs.counts()).pending).toBe(0)
    const audited = (
      await new AuditLog(holding.h.server.db).query({ entityKey: there.id }, { skip: 0, take: 10 })
    ).items
    expect(audited.map((e) => e.action)).toEqual(['Approved form entry'])
    expect(audited[0]?.actor?.name).toBe('entryReader@example.com')
  })

  test('an entry’s file is asked of the holding site, which serves only the entry’s own', async () => {
    const { holding, copy } = await sites()
    const entry = await holding.add(CONTACT_KEY, 'jo@example.com', [
      { fieldAlias: 'cv', values: ['/media/abcd1234/cv.txt'] },
    ])
    const shown = await copy.h.json<Shown>(`${ENTRIES}/entries/${entry.id}`)
    expect(shown.values.find((value) => value.fieldAlias === 'cv')?.file).toBe(true)
    const other = await copy.h.call(
      `${ENTRIES}/entries/${entry.id}/file?src=${encodeURIComponent('/media/other/cv.txt')}`,
    )
    expect(other.status).toBe(404)
    expect(await other.json()).toEqual({ message: 'This entry has no such file.' })
  })

  test('while the holding site is down its lists are unavailable, and Sent here still shows', async () => {
    const { holding, copy, front, source } = await sites()
    await holding.add(CONTACT_KEY, 'jo@example.com')
    await copy.add(NEWSLETTER_KEY, 'tester@example.com')
    front.mode = 'fail'

    const overview = await copy.h.json<Overview>(ENTRIES)
    expect(overview).toMatchObject({ unavailable: true, source, forms: [], toReview: 0 })
    expect(overview.message).toBeTruthy()
    expect(overview.sentHere?.forms.find((form) => form.alias === 'newsletter')?.entries).toBe(1)

    const listed = await copy.h.call(`${ENTRIES}/forms/${CONTACT_KEY}`)
    expect(listed.status).toBeGreaterThanOrEqual(500)
    expect(await listed.json()).toMatchObject({ unavailable: true, source })
    expect((await copy.h.call(`${ENTRIES}/forms/${NEWSLETTER_KEY}?here=true`)).status).toBe(200)
  })
})
