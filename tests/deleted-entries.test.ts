/**
 * Story 764: an entry that is deleted takes every copy of its answers with it. Whatever its
 * action, its approval or a job of the site's was handed is looked for in every table there is,
 * with each of them done, waiting and failed, however the entry is deleted.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Ok, route } from '@crombolo/common'
import {
  cromboloPlan,
  DbDate,
  FormEntryRepository,
  JobRepository,
  MIGRATION_STATE_KEY,
  migrate,
  STATE_ENTRY_ANSWERS_MARKED,
} from '@crombolo/data'
import type { SiteServices } from '@crombolo/render'
import { type EmailResult, REMOTE_API_PATH, retryJob } from '@crombolo/server'
import { HeldSends } from '../packages/server/src/held-sends.ts'
import { withSiteWrites } from '../packages/server/src/site-content.ts'
import { createSendsPort } from '../packages/server/src/site-sends.ts'
import { routesModule } from './support/component-routes.ts'
import { dialectUnderTest, migratedDb, undoHandlerRunsEmptied } from './support/db.ts'
import { tablesHolding } from './support/every-table.ts'
import { crmService, type FormsSite, formsSite, visitor } from './support/forms-extension.ts'
import { queueHandlerRun } from './support/handler-runs.ts'
import { ADMIN, BACKOFFICE, ORIGIN } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const LEAD = `import { email, formType, textstring, upload } from '@crombolo/crombolo/schema'

export const lead = formType({
  name: 'Lead',
  requiresApproval: true,
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email' },
    how: { type: textstring, name: 'How' },
    health: { type: textstring, name: 'Health', sensitive: true },
    menu: { type: upload, name: 'Menu' },
  },
})
`
const NEWS = `import { email, formType } from '@crombolo/crombolo/schema'

export const news = formType({
  name: 'News',
  properties: { email: { type: email, name: 'Your email', mandatory: true } },
})
`
const ACTIONS = (
  crm: string,
) => `import { formAction, ok, onApproved, onRejected } from '@crombolo/crombolo/server'
import { lead } from '../content-types/lead.type.ts'
import { news } from '../content-types/news.type.ts'

export const send = formAction(lead, async (entry, { site }) => {
  const { name, email, how = '' } = entry.values
  const ask = async () => {
    await site().jobs.enqueue('work.run', entry.values)
    await site().email.send({
      to: 'sales@shop.test', subject: 'From ' + name, entry, attachUploads: true, includeSensitive: true,
    })
    await site().http.post('${crm}/leads', { name, email })
    await site().extension('acme-forms').handoff(entry, { includeSensitive: true })
  }
  if (how !== 'after') await ask()
  if (how === 'only') return ok()
  const kept = await entry.accept()
  if (how === 'after') await ask()
  if (how === 'news') await site().entries.store(news, { email })
  return how === 'refuse' ? entry.refuse('Not today.') : kept
})
export const approved = onApproved(lead, async (entry, { site }) => {
  const { name, email } = entry.values
  await site().jobs.enqueue('work.run', { name, email })
  await site().email.send({ to: email, subject: 'Hello ' + name, body: 'Come in, ' + name })
})
export const rejected = onRejected(lead, (entry) => {
  throw new Error('No letter for ' + entry.values.email)
})
`
const FILES = (crm: string) => ({
  'components/content-types/contentPage.tsx':
    "import { Leads } from '../forms/leads.tsx'\nexport default () => <main><Leads /></main>\n",
  'components/content-types/lead.type.ts': LEAD,
  'components/content-types/news.type.ts': NEWS,
  'components/actions/leads.ts': ACTIONS(crm),
  'components/forms/leads.tsx': `import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/leads.ts'
import { lead } from '../content-types/lead.type.ts'

export const Leads = defineForm({ name: 'Leads', type: lead, action: send })
`,
})
const ADA = { name: 'Zephyrine', email: 'zeph@example.test', health: 'Quinsy' }
const WORDS = ['Zephyrine', 'zeph@example.test', 'Quinsy', 'zeph-menu']
const menu = () => new File(['soup'], 'zeph-menu.txt', { type: 'text/plain' })

type Payload = { name?: string; email: string }
interface Work {
  site: SiteServices
  job: {
    enqueue(name: string, payload: unknown): Promise<string>
    progress(done: number, total?: number, note?: string): Promise<void>
  }
}

async function site() {
  const crm = crmService()
  const provider: { answer: EmailResult } = { answer: { ok: true, id: null } }
  /** What the site's job does with what it was given; it says it, as a careless one may. */
  const work: { does?: (payload: Payload, context: Work) => Promise<unknown>; ran: Payload[] } = {
    ran: [],
  }
  const at = { root: '' }
  const importing = [
    route('/import', {
      async POST(request, { site: services }) {
        const its = (services as () => SiteServices)()
        const emails = (await request.json()) as string[]
        const { news } = await import(join(at.root, 'components/content-types/news.type.ts'))
        await its.jobs.enqueue('work.run', { email: emails[0] })
        for (const email of emails) {
          const kept = await its.entries.store(news, { email })
          if (!kept.isOk()) return kept
          await its.http.post(`${crm.url}/one`, { entryId: kept.value.key, email })
        }
        await its.email.send({ to: 'team@shop.test', subject: 'Added', body: emails.join() })
        return new Ok({ added: emails.length })
      },
    }),
  ]
  const files = {
    ...FILES(crm.url),
    'components/routes/import.ts': routesModule(importing as never),
  }
  const s = await formsSite(files, {
    crm: crm.url,
    config: {
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
      email: {
        description: 'the test’s',
        provider: 'custom',
        from: { email: 'shop@shop.test' },
        send: async () => provider.answer,
      },
      jobs: {
        work: {
          async run(payload: Payload, context: Work) {
            await context.job.progress(1, 2, `Adding ${payload.email}`)
            await work.does?.(payload, context)
            work.ran.push(payload)
          },
        },
      },
    },
  })
  at.root = s.root
  const { db, h } = s
  const jobs = () => new JobRepository(db)
  const all = async () => (await jobs().list({ take: 200 })).items
  const due = () =>
    db.q
      .updateTable('job')
      .set({ next_attempt_at: DbDate.toDb(new Date(0)) })
      .where('state', '=', 'queued')
      .execute()
  /** Runs what waits, tries again what failed, until nothing is left to. */
  const run = async () => {
    for (let round = 0; round < 12; round++) {
      await due()
      const ran = (await h.server.backgroundJobs.runDue()) + (await h.server.sends.runDue())
      if (ran === 0) return
    }
  }
  const failing = () => {
    provider.answer = { ok: false, error: 'No.', status: 503 }
    crm.answers.status = 503
    work.does = async ({ email }) => {
      throw new Error(`Could not add ${email}`)
    }
  }
  const clear = async () => {
    provider.answer = { ok: true, id: null }
    crm.answers.status = 200
    crm.told.length = 0
    work.does = undefined
    work.ran.length = 0
    for (const entry of await s.entries()) await new FormEntryRepository(db).remove(entry.id)
    await db.q.deleteFrom('job').execute()
    rmSync(join(s.root, 'media'), { recursive: true, force: true })
  }
  const remote = (path: string, body: unknown) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: h.cookie() },
        body: JSON.stringify(body),
      }),
    )
  const inbox = `${BACKOFFICE}/crombolo/api/form-entries/entries`
  const decide = (id: string, state: string) => h.post(`${inbox}/${id}/state`, { state })
  const inInbox = async (ids: string[]) => {
    for (const id of ids)
      expect((await h.call(`${inbox}/${id}`, { method: 'DELETE' })).status).toBe(200)
  }
  const byId = async (ids: string[]) =>
    expect((await remote('form-entries/delete', { ids })).status).toBe(200)
  const everywhere = async () =>
    expect(
      (
        await remote('form-entries/delete', {
          allForms: true,
          where: [{ field: 'email', value: 'ZEPH@example.test' }],
        })
      ).status,
    ).toBe(200)
  const uploads = () =>
    existsSync(join(s.root, 'media'))
      ? readdirSync(join(s.root, 'media'), { recursive: true }).filter((f) =>
          `${f}`.endsWith('.txt'),
        )
      : []
  const send = async (how: string, status = 200) => {
    const answer = await visitor(s).send('leads', { ...ADA, how, menu: menu() })
    expect(answer.status, await answer.clone().text()).toBe(status)
  }
  const holding = () => tablesHolding(db, ...WORDS)
  const close = async () => {
    crm.stop()
    await s.close()
  }
  return {
    ...{
      ...s,
      close,
      crm,
      work,
      jobs,
      all,
      due,
      run,
      failing,
      clear,
      decide,
      send,
      uploads,
      holding,
    },
    ...{ deleting: { inInbox, byId, everywhere } },
  }
}
type Site = Awaited<ReturnType<typeof site>>
const ids = async (s: FormsSite) => (await s.entries()).map((entry) => entry.id)
const states = async (s: Site) => (await s.all()).map((job) => `${job.name} ${job.state}`).sort()
const each = (state: string) =>
  ['email.send', 'extension.call', 'http.post', 'work.run'].map((name) => `${name} ${state}`)

describe(`an entry deleted (story 764, ${dialectUnderTest})`, () => {
  let s: Site
  beforeAll(async () => {
    s = await site()
  })
  afterAll(() => s.close())
  beforeEach(() => s.clear())

  for (const [route, how] of [
    ['inInbox', 'before'],
    ['byId', 'after'],
    ['everywhere', 'news'],
  ] as const) {
    test(`${route}, asked for ${how}: no table holds an answer of it, whatever its jobs came to`, async () => {
      // Done: each gave up what it was given as it finished, the entry there still.
      await s.send(how)
      expect(await states(s)).toEqual(each('queued'))
      expect(await s.holding()).toEqual(['form_entry_value', 'job'])
      await s.run()
      expect(await states(s)).toEqual(each('succeeded'))
      expect(await s.holding()).toEqual(['form_entry_value'])
      const done = (await s.all()).find((job) => job.name === 'work.run')
      expect(done).toMatchObject({ progress: { done: 1, total: 2 }, finishedAt: expect.any(Date) })
      await s.deleting[route](await ids(s))
      expect([await s.holding(), s.uploads()]).toEqual([[], []])

      // Waiting: it is not run.
      await s.clear()
      await s.send(how)
      s.crm.told.length = 0
      await s.deleting[route](await ids(s))
      expect([await s.holding(), await s.all(), s.uploads()]).toEqual([[], [], []])
      await s.run()
      expect([s.work.ran, s.crm.told]).toEqual([[], []])

      // Failed: it keeps what it was given while its entry is there, to be tried again.
      await s.clear()
      s.failing()
      await s.send(how)
      await s.run()
      expect(await states(s)).toEqual(each('failed'))
      for (const job of await s.all())
        await retryJob(s.db, job.id, { name: 'Jo', source: 'request' })
      await s.run()
      expect(await states(s)).toEqual(each('failed'))
      // The audit of trying one again does not quote what it said.
      expect(await s.holding()).toEqual(['form_entry_value', 'job'])
      await s.deleting[route](await ids(s))
      expect([await s.holding(), await s.all(), s.uploads()]).toEqual([[], [], []])
      expect(await s.db.query('SELECT * FROM entry_work')).toEqual([])
    })
  }

  test('what ran as it was approved or rejected goes with it, and what that queued', async () => {
    for (const run of [false, true]) {
      await s.clear()
      await s.send('only')
      await s.send('before')
      await s.db.q.deleteFrom('job').execute()
      const [id = ''] = await ids(s)
      expect((await s.decide(id, 'approved')).status).toBe(200)
      await s.h.server.backgroundJobs.runDue(1)
      expect(await states(s)).toEqual([
        'crombolo:entry-decided succeeded',
        'email.send queued',
        'work.run queued',
      ])
      if (run) {
        s.failing()
        await s.run()
      }
      expect(await s.holding()).toEqual(['form_entry_value', 'job'])
      expect((await s.decide(id, 'rejected')).status).toBe(200)
      await s.run()
      await s.deleting.inInbox([id])
      expect([await s.holding(), await s.all()]).toEqual([[], []])
    }
  })

  test('while its job runs: that run ends as it does, is not tried again, and sends and queues nothing', async () => {
    for (const fails of [false, true]) {
      await s.clear()
      await s.send('before')
      const [id = ''] = await ids(s)
      await s.db.q.deleteFrom('job').where('name', '<>', 'work.run').execute()
      const asked: unknown[] = []
      s.work.does = async (payload, { site: services, job }) => {
        await s.deleting.inInbox([id])
        await job.enqueue('work.run', payload)
        await services.jobs.enqueue('work.run', payload)
        const mail = await services.email.send({
          to: payload.email,
          subject: 'Hello',
          body: `Hello ${payload.name}`,
        })
        asked.push(mail.isOk())
        if (fails) throw new Error(`Could not add ${payload.email}`)
      }
      expect(await s.h.server.backgroundJobs.runDue()).toBe(1)
      expect(asked, s.logged().slice(-1500)).toEqual([true])
      expect([await s.holding(), await s.all()]).toEqual([[], []])
    }
  })

  test('one deleted as its job was being queued is not run either', async () => {
    await s.send('before')
    const [id = ''] = await ids(s)
    // As it is left where neither saw the other.
    await s.db.q.deleteFrom('form_entry_value').where('entry_id', '=', id).execute()
    await s.db.q.deleteFrom('form_entry').where('id', '=', id).execute()
    expect(await s.h.server.backgroundJobs.runDue()).toBe(0)
    expect(s.work.ran).toEqual([])
    await s.jobs().pruneWork(new Date())
    expect([await s.holding(), await s.all()]).toEqual([[], []])
  })

  test('a form that keeps no entry: what is done gives up its answers, what failed is dropped after a week', async () => {
    await s.send('only')
    expect(await ids(s)).toEqual([])
    await s.run()
    expect(await states(s)).toEqual(each('succeeded'))
    expect(await s.holding()).toEqual([])

    await s.clear()
    s.failing()
    await s.send('only')
    await s.run()
    const week = 7 * 24 * 60 * 60_000
    await s.jobs().pruneWork(new Date(Date.now() - week))
    expect(await states(s)).toEqual(each('failed'))
    // Another's, which no visitor's answers were near, stays until it is tried again.
    const nightly = await s.jobs().enqueue({
      ...{ owner: 'site', name: 'nightly.run', payload: '{}', maxAttempts: 1, queuedBy: null },
    })
    await s.jobs().fail({ id: nightly, claimedBy: null }, 'No.', undefined)
    await s.jobs().pruneWork(new Date(Date.now() + 60_000))
    expect(await states(s)).toEqual(['nightly.run failed'])
    expect(await s.holding()).toEqual([])
  })

  test('one whose entry is there is kept past a week, to be tried again', async () => {
    s.failing()
    await s.send('before')
    await s.run()
    await s.jobs().pruneWork(new Date(Date.now() + 60_000))
    expect(await states(s)).toEqual(each('failed'))
  })

  test('refused after it was kept: the job its action queued runs, and gives up its answers', async () => {
    await s.send('refuse', 422)
    expect([await ids(s), await states(s), s.uploads()]).toEqual([[], ['work.run queued'], []])
    await s.run()
    expect(s.work.ran).toMatchObject([{ email: ADA.email }])
    expect(await s.holding()).toEqual([])
  })

  test('of several one request stored, only what names it or none of them goes', async () => {
    const imported = await s.h.server.fetch(
      new Request(`${ORIGIN}/import`, {
        method: 'POST',
        body: JSON.stringify([ADA.email, 'bo@example.test']),
      }),
    )
    expect(imported.status, await imported.clone().text()).toBe(200)
    expect(await states(s)).toEqual([
      ...['email.send queued', 'http.post queued', 'http.post queued', 'work.run queued'],
    ])
    await s.deleting.everywhere()
    expect(await s.holding()).toEqual([])
    expect(await states(s)).toEqual(['http.post queued'])
    await s.run()
    expect(s.work.ran).toEqual([])
    expect(await s.entries()).toHaveLength(1)
  })

  test('a file that another entry, or a page, has too is left', async () => {
    await s.send('before')
    const entries = new FormEntryRepository(s.db)
    const [first] = await s.entries()
    const src = first?.values.find((value) => value.fieldAlias === 'menu')?.values[0] as string
    const { id: _, ...same } = first as NonNullable<typeof first>
    const second = await entries.create(same)
    await s.deleting.inInbox([first?.id as string])
    expect(s.uploads()).toHaveLength(1)
    const [page] = await s.db.query<{ node_id: number }>('SELECT node_id FROM document LIMIT 1')
    await s.db.q
      .insertInto('node_file')
      .values({ node_id: Number(page?.node_id), url: src })
      .execute()
    await s.deleting.inInbox([second.id])
    expect(s.uploads()).toHaveLength(1)
    await s.db.q.deleteFrom('node_file').where('url', '=', src).execute()
  })

  test('the e-mail a tester was shown of it goes too, and no other', async () => {
    await s.send('before')
    const [id = ''] = await ids(s)
    const at = { visit: crypto.randomUUID(), workspace: '' }
    const port = createSendsPort({
      db: s.db,
      email: s.config.email ?? undefined,
      mediaFiles: { open: async () => undefined },
      site: async () => ({ name: 'The shop', url: ORIGIN }),
      scratch: { here: () => at },
    })
    const kept = { key: id, values: [], intercepted: false, files: [] }
    for (const [subject, its] of [
      [ADA.name, kept],
      ['Another', undefined],
    ] as const) {
      const held = new HeldSends()
      await held.within(() =>
        withSiteWrites({ via: 'action leads.send', source: 'request' }, () =>
          port({ kind: 'email', intercepted: true, to: ['a@b.test'], cc: [], bcc: [], subject }),
        ),
      )
      expect(await held.end(true, its)).toEqual([])
    }
    expect(await s.holding()).toContain('scratch_record')
    await s.deleting.inInbox([id])
    expect(await s.holding()).toEqual([])
    expect(await s.db.query('SELECT id FROM scratch_record')).toHaveLength(1)
  })
})

describe('crombolo entries delete (story 764)', () => {
  let here: LocalSite
  beforeAll(async () => {
    here = localSite('deleted-entries-cli')
    writeFiles(here.dir, { 'components/content-types/news.type.ts': NEWS })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('--all-forms leaves no answer in any table, and says none', async () => {
    const run = (...args: string[]) => cli(here, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })
    const added = run('entries', 'add', 'news', `email=${ADA.email}`, '-o', 'json')
    expect(added.code, added.err).toBe(0)
    await withSiteDb(here, async (db) => {
      const [entry] = (await new FormEntryRepository(db).list({})).items
      const jobs = new JobRepository(db)
      for (const state of ['queued', 'failed', 'succeeded']) {
        const id = await jobs.enqueue({
          owner: 'crombolo:sends',
          name: 'email.send',
          payload: JSON.stringify({ to: ADA.email }),
          maxAttempts: 5,
          queuedBy: null,
          of: { work: crypto.randomUUID(), entries: [entry?.id as string] },
        })
        if (state === 'failed')
          await jobs.fail({ id, claimedBy: null }, `No ${ADA.email}`, undefined)
        if (state === 'succeeded') await jobs.succeed({ id, claimedBy: null })
      }
      expect(await tablesHolding(db, ...WORDS)).toEqual(['form_entry_value', 'job'])
    })
    const where = ['--all-forms', '--where', `email=${ADA.email}`]
    const done = run('entries', 'delete', ...where, '--yes')
    expect(done.code, done.err).toBe(0)
    await withSiteDb(here, async (db) => {
      expect(await tablesHolding(db, ...WORDS)).toEqual([])
      expect((await new JobRepository(db).list()).items).toEqual([])
    })
  })
})

describe(`an entry from 0.108.0, deleted after the upgrade (story 764, ${dialectUnderTest})`, () => {
  test('its handlers’ finished runs are gone with the upgrade, and nothing holds an answer', async () => {
    const db = await migratedDb()
    try {
      await undoHandlerRunsEmptied(db)
      await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
        STATE_ENTRY_ANSWERS_MARKED,
        MIGRATION_STATE_KEY,
      ])
      const entry = await new FormEntryRepository(db).create({
        formKey: 'contact',
        formAlias: 'contact',
        culture: null,
        pageKey: null,
        ipHash: null,
        userAgent: null,
        values: [
          { fieldAlias: 'name', values: [ADA.name] },
          { fieldAlias: 'health', values: [ADA.health], sensitive: true },
        ],
      })
      const payload = JSON.stringify(entry.values)
      for (const state of ['done', 'failed'] as const) await queueHandlerRun(db, { state, payload })
      expect(await tablesHolding(db, ...WORDS)).toEqual(['form_entry_value', 'form_handler_run'])

      expect((await migrate(db, cromboloPlan)).applied).toEqual([
        'EmptyFormHandlerRuns',
        'AddEntryWork',
        'DropOldForms',
        'AddWorkspaceHolds',
        'AddWorkspaceNowLive',
        'AddPublishedNames',
        'AddWorkspaceGoLive',
        'AddScheduledClashes',
        'AddWorkspaceReleases',
        'AddDeveloperReports',
        'AddSessionSignedInWith',
        'AddExtensionJobs',
        'AddMediaLanguages',
        'AddCustomTablesNames',
        'AddRejectionThreads',
        'AddPersonPictures',
        'AddUserHandles',
        'AddKeptBases',
        'RestoredAsDrafts',
        'AddFoldersInBin',
        'AddCompositionOrder',
        'KeepValuesAsTheyAre',
        'AddChangesOnly',
        'AddWorkspaceUntil',
        'AddMovedFromMain',
        'AddPublishRequests',
        'AddUnfinishedWork',
        'AddServerPlace',
        'AddPublicBlobs',
        'AddChangeJobs',
        'AddKeptPlaces',
      ])
      expect(await tablesHolding(db, ...WORDS)).toEqual(['form_entry_value'])
      await new FormEntryRepository(db).remove(entry.id)
      expect(await tablesHolding(db, ...WORDS)).toEqual([])
    } finally {
      await db.close().catch(() => {})
    }
  })
})
