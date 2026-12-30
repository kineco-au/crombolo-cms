/**
 * Story 745: what runs when an entry is approved or rejected. `onApproved` and `onRejected` go by
 * the entry's type and run as the site's jobs, once for each decision, from what the entry holds.
 * Neither is an action. What failed is said on the entry, its reason to whoever may review it, and
 * is tried again from there.
 */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTIONS_PATH } from '@crombolo/common'
import { Outcome } from '@crombolo/core'
import {
  AuditLog,
  ContentTypeRepository,
  DbDate,
  type FormEntry,
  FormEntryRepository,
  JobRepository,
  MemberRepository,
} from '@crombolo/data'
import { loadActions, onApproved, type TypeDefinition } from '@crombolo/render'
import {
  actionModules,
  checkComponents,
  type EmailMessage,
  REMOTE_API_PATH,
} from '@crombolo/server'
import { changedActions } from '../packages/server/src/action-modules.ts'
import {
  ENTRY_DECIDED_JOB,
  failureReason,
  refusal,
} from '../packages/server/src/entry-decisions.ts'
import { CODE_CHANGES_NO_CONTENT } from '../packages/server/src/site-content.ts'
import { JOBS_REACH_NO_MEMBERS } from '../packages/server/src/site-members.ts'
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

setDefaultTimeout(120_000)

const ENTRIES = `${BACKOFFICE}/crombolo/api/form-entries`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const CLIENT = { id: 'crombolo-back-office-decisions', secret: 'a-decisions-secret-1' }
const TRADE_KEY = '9c4a7d1e-0745-4b2a-9f31-6d8e2c5a7b40'

const APPLICATION = `import {
  checkboxList, email, formType, numeric, textstring, trueFalse, upload,
} from '@crombolo/crombolo/schema'

export const tradeApplication = formType({
  name: 'Trade application',
  requiresApproval: true,
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email', mandatory: true },
    shops: { type: numeric, name: 'Shops' },
    days: { type: checkboxList, name: 'Days', choices: ['Monday', 'Friday'] },
    news: { type: trueFalse, name: 'News' },
    company: { type: textstring, name: 'Company' },
    phone: { type: textstring, name: 'Phone', sensitive: true },
    licence: { type: upload, name: 'Licence' },
  },
})
`
const simple = (alias: string, name: string, says = '') =>
  `import { formType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = formType({
  name: '${name}',${says}
  properties: { words: { type: textstring, name: 'Words' } },
})
`
const FORM = (tag: string, name: string, type: string, more = '') =>
  `import { defineForm } from '@crombolo/crombolo'
import { note } from '../actions/trade.ts'
import { ${type} } from '../content-types/${type}.type.ts'

export const ${tag} = defineForm({ name: '${name}', type: ${type}${more} })
`

/** What an entry's name has them do. */
const ACTIONS = (root: string) => `import { appendFileSync, existsSync } from 'node:fs'
import {
  formAction, interceptable, ok, onApproved, onRejected, Outcome, site as anywhere,
} from '@crombolo/crombolo/server'
import { tradeApplication } from '../content-types/tradeApplication.type.ts'

const called = (what) => appendFileSync(${JSON.stringify(join(root, 'calls.jsonl'))}, JSON.stringify(what) + '\\n')

export const note = formAction(tradeApplication, async (entry) => {
  called({ ran: 'action', values: entry.values })
  return entry.accept()
})
export async function byPhone(form, { site }) {
  const kept = await site().entries.store(tradeApplication, form, { name: 'By phone' })
  return kept.isOk() ? ok(kept.value.key) : kept
}
export const applyApproved = onApproved(tradeApplication, async (entry, { site, job }) => {
  const { name, email } = entry.values
  called({ ran: 'approved', form: entry.form, key: entry.key, values: entry.values, job: job.id, attempt: job.attempt })
  if (name === 'Throws') throw new Error('No route to 10.0.0.7')
  if (name === 'Pretends') throw new Error('Refused: the vault is at 10.0.0.7')
  if (name === 'Answers') return new Response('No.', { status: 500 })
  if (name === 'Says') throw Outcome.badRequest('Credit was refused.')
  if (name === 'Mends' && !existsSync(${JSON.stringify(join(root, 'mended'))})) return Outcome.badRequest('Not yet.')
  await site().email.send({ to: 'sales@shop.test', subject: 'Approved: ' + name, entry, attachUploads: true })
  if (name === 'Late') return Outcome.badRequest('Not after all.')
  if (name === 'Plain') return undefined
  return site().members.register({ email, name })
})
export const applyRejected = interceptable(onRejected(tradeApplication, (entry) => {
  called({ ran: 'rejected', key: entry.key })
}))
`

const VIEW = `import { Fair } from '../forms/fair.tsx'
import { Tips } from '../forms/tips.tsx'
import { Trade } from '../forms/trade.tsx'

export default () => <main><Trade /><Fair /><Tips /></main>
`
const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/homePage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const homePage = pageType({ name: 'Home page', allowAtRoot: true })
`,
  'components/content-types/homePage.tsx': VIEW,
  'components/content-types/tradeApplication.type.ts': APPLICATION,
  'components/content-types/tip.type.ts': simple('tip', 'Tip', '\n  requiresApproval: true,'),
  'components/forms/trade.tsx': FORM(
    'Trade',
    'Trade applications',
    'tradeApplication',
    `, action: note, key: '${TRADE_KEY}'`,
  ),
  'components/forms/fair.tsx': FORM('Fair', 'At the fair', 'tradeApplication', ', action: note'),
  'components/forms/tips.tsx': FORM('Tips', 'Tips', 'tip'),
}

interface Call {
  ran: string
  form?: string
  key?: string
  values?: Record<string, unknown>
  job?: string
  attempt?: number
}
interface Shown {
  id: string
  state: string
  reviewed: boolean
  failed?: { reason?: string }
}

const open: Harness[] = []
const dirs: string[] = []
async function closeAll() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

const folder = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(root)
  return root
}

async function site() {
  const root = folder('entry-decisions')
  writeFiles(root, { ...FILES, 'components/actions/trade.ts': ACTIONS(root) })
  const mail: EmailMessage[] = []
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      applicationUrl: ORIGIN,
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
      apiClient: CLIENT,
      // A job reaches members as an API user.
      members: { actAs: CLIENT.id },
      runJobs: false,
      email: {
        description: 'the test’s',
        provider: 'custom',
        from: { email: 'shop@shop.test', name: 'The shop' },
        async send(message) {
          mail.push(message)
          return { ok: true, id: null }
        },
      },
    },
  })
  open.push(h)
  const { db } = h.server
  const type = (await new ContentTypeRepository(db).byAlias('homePage'))?.key as string
  const made = await h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  await h.put(`${V1}/document/${made.headers.get('umb-generated-resource')}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  const entries = new FormEntryRepository(db)
  const jobs = async () =>
    (await new JobRepository(db).list({ owner: 'site' })).items.filter(
      (job) => job.name === ENTRY_DECIDED_JOB,
    )
  const calls = (): Call[] =>
    existsSync(join(root, 'calls.jsonl'))
      ? readFileSync(join(root, 'calls.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : []
  const ran = (key: string) => calls().filter((call) => call.key === key)

  /** Sends a form of the page as a visitor does; the entry kept. */
  const send = async (form: string, fields: Record<string, string | string[] | File>) => {
    const markup = await (await h.server.fetch(new Request(`${ORIGIN}/`))).text()
    const drawn = new RegExp(`<form[^>]*data-form="${form}"[\\s\\S]*?</form>`).exec(markup)?.[0]
    const action = /action="([^"]+)"/.exec(drawn ?? '')?.[1] as string
    const body = new FormData()
    for (const [, name = '', value = ''] of (drawn ?? '').matchAll(
      /<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g,
    ))
      body.append(name, value)
    for (const [name, given] of Object.entries(fields))
      for (const value of [given].flat()) body.append(name, value)
    const before = new Set((await entries.list({ includeSpam: true })).items.map((e) => e.id))
    const sent = await h.server.fetch(
      new Request(new URL(action, ORIGIN), {
        method: 'POST',
        body,
        headers: { accept: 'application/json', origin: ORIGIN },
      }),
    )
    expect(sent.status, await sent.clone().text()).toBe(200)
    const kept = (await entries.list({ includeSpam: true })).items.find((e) => !before.has(e.id))
    return kept as FormEntry
  }
  const trade = (name: string, more: Record<string, string | string[] | File> = {}) =>
    send('trade', { name, email: `${name.toLowerCase()}@example.test`, ...more })
  const decide = async (id: string, state: string, by: Harness = h) => {
    const done = await by.post(`${ENTRIES}/entries/${id}/state`, { state })
    expect(done.status, await done.clone().text()).toBe(200)
  }
  const run = () => h.server.backgroundJobs.runDue()
  /** Every try there is, each made due at once. */
  const runOut = async () => {
    for (let tries = 0; tries < 6; tries++) {
      await db.q
        .updateTable('job')
        .set({ next_attempt_at: DbDate.toDb(new Date(0)) })
        .execute()
      await run()
    }
  }
  const shown = (id: string, by: Harness = h) => by.json<Shown>(`${ENTRIES}/entries/${id}`)
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const asGroup = async (alias: string, permissions: string[]) => {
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
    expect(created.status, await created.clone().text()).toBe(201)
    const signed = await signInAsGroup(h, alias, `${alias}@example.com`)
    open.push(signed)
    return signed
  }
  const audited = async (id: string) =>
    (await new AuditLog(db).query({ entityKey: id }, { skip: 0, take: 20 })).items.map(
      (entry) => entry.action,
    )
  return {
    ...{ h, db, root, mail, entries, jobs, calls, ran, send, trade, decide, run, runOut },
    ...{ shown, remote, asGroup, audited },
  }
}
type Site = Awaited<ReturnType<typeof site>>

describe(`an entry of a type someone approves (${dialectUnderTest}, story 745)`, () => {
  let s: Site
  beforeAll(async () => {
    s = await site()
  })
  afterAll(closeAll)

  test('waits as it was sent, whichever form of the type sent it, or none', async () => {
    const sent = await s.trade('Waits')
    const fair = await s.send('fair', { name: 'Fair', email: 'fair@example.test' })
    const body = new FormData()
    body.set('name', 'Phoned')
    body.set('email', 'phoned@example.test')
    const phoned = await s.h.server.fetch(
      new Request(`${ORIGIN}${ACTIONS_PATH}/trade.byPhone`, {
        method: 'POST',
        body,
        headers: { accept: 'application/json', origin: ORIGIN },
      }),
    )
    const { value: byPhone } = (await phoned.json()) as { value: string }
    expect(sent.state).toBe('submitted')

    const list = await s.h.json<{ total: number; items: Array<{ key: string }> }>(
      `${INBOX}?kind=entry&show=you&skip=0&take=25`,
    )
    expect(list.items.map((item) => item.key).sort()).toEqual([sent.id, fair.id, byPhone].sort())
    const overview = await s.h.json<{ toReview: number; forms: Array<Record<string, unknown>> }>(
      ENTRIES,
    )
    expect(overview.toReview).toBe(3)
    expect(overview.forms.find((form) => form.name === 'By phone')).toMatchObject({
      reviewed: true,
      toReview: 1,
    })
    expect((await s.shown(byPhone)).reviewed).toBe(true)

    for (const id of [fair.id, byPhone]) await s.decide(id, 'approved')
    await s.run()
    expect(s.ran(fair.id)).toMatchObject([{ ran: 'approved', form: 'fair' }])
    expect(s.ran(byPhone)).toMatchObject([{ ran: 'approved', form: 'By phone' }])
    expect(await new MemberRepository(s.db).byEmail('phoned@example.test')).toMatchObject({
      name: 'Phoned',
    })
    await s.decide(sent.id, 'rejected')
  })

  test('is given as its action was, an upload by its address, and can be sent on', async () => {
    const entry = await s.trade('Plain', {
      shops: '3',
      days: ['Monday', 'Friday'],
      news: 'true',
      phone: '01632 960001',
      licence: new File(['a licence'], 'licence.txt', { type: 'text/plain' }),
    })
    await s.h.server.sends.runDue()
    s.mail.length = 0
    await s.decide(entry.id, 'approved')
    // Nothing runs in the request that approves it.
    expect(s.ran(entry.id)).toEqual([])
    await s.run()
    const [given] = s.ran(entry.id)
    const sent = s.calls().find((call) => call.ran === 'action' && call.values?.name === 'Plain')
    const { licence, ...values } = given?.values ?? {}
    const { licence: _, ...asSent } = sent?.values ?? {}
    expect(values).toEqual(asSent)
    expect(values).toEqual({
      name: 'Plain',
      email: 'plain@example.test',
      shops: 3,
      days: ['Monday', 'Friday'],
      news: true,
      phone: '01632 960001',
    })
    expect(licence).toMatch(/^\/media\/.+\/licence\.txt$/)

    await s.h.server.sends.runDue()
    expect(s.mail).toHaveLength(1)
    expect(s.mail[0]?.subject).toBe('Approved: Plain')
    expect(s.mail[0]?.text).toContain('plain@example.test')
    expect(s.mail[0]?.text).not.toContain('01632')
    expect(s.mail[0]?.attachments?.map((file) => file.filename)).toEqual(['licence.txt'])
  })

  test('runs once for each decision, and again once it is reopened and decided again', async () => {
    const entry = await s.trade('Plain')
    await Promise.all([s.decide(entry.id, 'approved'), s.decide(entry.id, 'approved')])
    await s.decide(entry.id, 'approved')
    await s.run()
    await s.run()
    expect(s.ran(entry.id).map((call) => call.ran)).toEqual(['approved'])

    await s.decide(entry.id, 'submitted')
    await s.run()
    expect(s.ran(entry.id)).toHaveLength(1)
    await s.decide(entry.id, 'rejected')
    await s.decide(entry.id, 'approved')
    await s.run()
    expect(s.ran(entry.id).map((call) => call.ran)).toEqual(['approved', 'rejected', 'approved'])
  })

  test('nothing runs for one marked as spam, or a type with nothing to run', async () => {
    const before = (await s.jobs()).length
    const spam = await s.trade('Robot', { _crombolo_hp: 'x' })
    expect(spam.spam).toBe(true)
    await s.decide(spam.id, 'approved')
    await s.decide(spam.id, 'rejected')
    const tip = await s.send('tips', { words: 'Open on Sundays' })
    await s.decide(tip.id, 'approved')
    await s.run()
    expect(await s.jobs()).toHaveLength(before)
    expect(s.ran(spam.id)).toEqual([])
  })

  test('one deleted before its step has run leaves nothing to run', async () => {
    const entry = await s.trade('Plain')
    await s.decide(entry.id, 'approved')
    await s.h.del(`${ENTRIES}/entries/${entry.id}`)
    await s.run()
    expect(s.ran(entry.id)).toEqual([])
    expect((await s.jobs()).filter((job) => job.state !== 'succeeded')).toEqual([])
  })

  test('neither can be called from outside: its address is a 404', async () => {
    for (const name of ['applyApproved', 'applyRejected'])
      for (const accept of ['application/json', 'text/html']) {
        const body = new FormData()
        body.set('name', 'Outside')
        const posted = await s.h.server.fetch(
          new Request(`${ORIGIN}${ACTIONS_PATH}/trade.${name}`, {
            method: 'POST',
            body,
            headers: { accept, origin: ORIGIN },
          }),
        )
        expect(posted.status, name).toBe(404)
      }
    expect(s.calls().some((call) => call.values?.name === 'Outside')).toBe(false)
  })
})

describe(`what fails once an entry is decided (${dialectUnderTest}, story 745)`, () => {
  let s: Site
  beforeAll(async () => {
    s = await site()
  })
  afterAll(closeAll)

  test('shows only once the tries have run out: the code’s own reason, or none of what was thrown', async () => {
    const taken = await s.trade('Ada')
    await s.decide(taken.id, 'approved')
    await s.run()
    const again = await s.trade('Ada')
    await s.decide(again.id, 'approved')
    await s.run()
    expect((await s.shown(again.id)).failed).toBeUndefined()
    await s.runOut()
    const attempts = s.ran(again.id)
    expect(attempts.map((call) => call.attempt)).toEqual([1, 2, 3, 4, 5])
    expect(new Set(attempts.map((call) => call.job)).size).toBe(1)
    expect((await s.shown(again.id)).failed).toEqual({
      reason: 'Another member has that e-mail address.',
    })
    expect((await s.shown(taken.id)).failed).toBeUndefined()

    for (const [name, reason, error] of [
      ['Throws', 'Something went wrong.', 'No route to 10.0.0.7'],
      ['Pretends', 'Something went wrong.', 'Error: Refused: the vault is at 10.0.0.7'],
      ['Answers', 'Something went wrong.', 'Answered 500.'],
      ['Says', 'Credit was refused.', 'Refused: Credit was refused.'],
    ] as const) {
      const entry = await s.trade(name)
      await s.decide(entry.id, 'approved')
      await s.runOut()
      expect((await s.shown(entry.id)).failed, name).toEqual({ reason })
      const job = (await s.jobs()).find((one) => one.state === 'failed')
      expect(job?.lastError, name).toBe(error)
      await s.h.del(`${ENTRIES}/entries/${entry.id}`)
      await s.db.q.deleteFrom('job').where('state', '=', 'failed').execute()
    }
  })

  test('what a failed one asked to send is not sent', async () => {
    const entry = await s.trade('Late')
    await s.h.server.sends.runDue()
    s.mail.length = 0
    await s.decide(entry.id, 'approved')
    await s.runOut()
    await s.h.server.sends.runDue()
    expect((await s.shown(entry.id)).failed).toEqual({ reason: 'Not after all.' })
    expect(s.mail).toEqual([])
  })

  test('its reason is told to someone who may review, and in no list', async () => {
    const entry = await s.trade('Says')
    await s.decide(entry.id, 'approved')
    await s.runOut()
    const reader = await s.asGroup('decisionReader', ['Crombolo.FormEntry.Read'])
    expect((await s.shown(entry.id, reader)).failed).toEqual({})
    const read = await (await s.remote(reader, 'GET', `form-entries/entry/${entry.id}`)).json()
    expect((read as Shown).failed).toEqual({})
    const own = await (await s.remote(s.h, 'GET', `form-entries/entry/${entry.id}`)).json()
    expect((own as Shown).failed).toEqual({ reason: 'Credit was refused.' })
    // Another site whose reader may not review there asks for less (story 542).
    const held = `form-entries-held/entries/${entry.id}`
    const less = await (await s.remote(s.h, 'GET', `${held}?manage=false`)).json()
    expect((less as Shown).failed).toEqual({})
    expect((await s.remote(s.h, 'POST', `${held}/retry?manage=false`)).status).toBe(403)

    for (const path of [
      `${INBOX}?kind=entry&show=everything&form=${TRADE_KEY}&skip=0&take=25`,
      `${INBOX}?kind=entry&show=done&skip=0&take=25`,
      `${ENTRIES}/entries?show=everything&form=${TRADE_KEY}`,
      `${ENTRIES}/forms/${TRADE_KEY}`,
    ]) {
      const text = await (await s.h.call(path)).text()
      expect(text, path).not.toContain('Credit was refused')
      const { items } = JSON.parse(text) as { items: Array<Shown & { key?: string }> }
      expect(items.find((item) => (item.key ?? item.id) === entry.id)?.failed, path).toEqual({})
    }
    const listed = await s.remote(s.h, 'GET', 'form-entries/all/list')
    expect(await listed.text()).not.toContain('Credit was refused')

    expect((await reader.post(`${ENTRIES}/entries/${entry.id}/retry`, {})).status).toBe(403)
    const refused = await s.remote(reader, 'POST', 'form-entries/retry', { id: entry.id })
    expect(refused.status).toBe(403)
  })

  test('Try again runs that step alone, once, and is audited', async () => {
    const other = await s.trade('Plain')
    await s.decide(other.id, 'approved')
    await s.run()
    const entry = await s.trade('Mends')
    await s.decide(entry.id, 'approved')
    await s.runOut()
    expect((await s.shown(entry.id)).failed).toEqual({ reason: 'Not yet.' })

    writeFiles(s.root, { mended: '' })
    const tried = await Promise.all(
      [1, 2].map(() => s.h.post(`${ENTRIES}/entries/${entry.id}/retry`, {})),
    )
    expect(tried.map((one) => one.status).sort()).toEqual([200, 409])
    // Not failed while it is being tried, and done after it.
    expect((await s.shown(entry.id)).failed).toBeUndefined()
    await s.run()
    expect((await s.shown(entry.id)).failed).toBeUndefined()
    expect(s.ran(entry.id).map((call) => call.attempt)).toEqual([1, 2, 3, 4, 5, 1])
    expect(s.ran(other.id)).toHaveLength(1)
    expect((await s.shown(entry.id)).state).toBe('approved')
    expect((await s.audited(entry.id)).sort()).toEqual([
      'Approved form entry',
      'Tried form entry again',
    ])
    expect((await s.h.post(`${ENTRIES}/entries/${entry.id}/retry`, {})).status).toBe(409)
    const nobodys = `${ENTRIES}/entries/${crypto.randomUUID()}/retry`
    expect((await s.h.post(nobodys, {})).status).toBe(404)
  })

  test('decided again, it says nothing of the decision before, which is not tried again', async () => {
    const entry = await s.trade('Says')
    await s.decide(entry.id, 'approved')
    await s.runOut()
    await s.decide(entry.id, 'rejected')
    await s.run()
    expect((await s.shown(entry.id)).failed).toBeUndefined()
    expect((await s.h.post(`${ENTRIES}/entries/${entry.id}/retry`, {})).status).toBe(409)

    const soon = await s.trade('Says')
    await s.decide(soon.id, 'approved')
    await s.run()
    await s.decide(soon.id, 'submitted')
    await s.runOut()
    expect(s.ran(soon.id)).toHaveLength(1)
    expect((await s.shown(soon.id)).failed).toBeUndefined()
  })
})

describe('onApproved and onRejected, as a site writes them', () => {
  afterEach(closeAll)
  const given = async (files: Record<string, string>) => {
    const root = folder('decision-files')
    writeFiles(root, { ...FILES, 'components/actions/trade.ts': ACTIONS(root), ...files })
    const report = await checkComponents({ componentsDir: join(root, 'components'), siteDir: root })
    return { root, problems: report.problems.map(({ file, message }) => `${file}: ${message}`) }
  }
  const RUNS = (type: string, name = 'late', from = `../content-types/${type}.type.ts`) =>
    `import { onApproved } from '@crombolo/crombolo/server'
import { ${type} } from '${from}'

export const ${name} = onApproved(${type}, () => {})
`

  test('are no actions: in no list of them, and refused by a form', async () => {
    const { root, problems } = await given({})
    expect(problems).toEqual([])
    const [module] = actionModules(join(root, 'components')).modules
    expect(module?.actions.map((action) => action.name)).toEqual(['byPhone', 'note'])
    expect(module?.decisions.map(({ id, on }) => [id, on])).toEqual([
      ['trade.applyApproved', 'approved'],
      ['trade.applyRejected', 'rejected'],
    ])
    const change = { path: 'components/actions/trade.ts', before: null, after: ACTIONS(root) }
    expect(changedActions([change])[0]?.actions).toEqual(['trade.byPhone', 'trade.note'])
    const loaded = await loadActions(join(root, 'components'))
    expect(loaded.ids).toEqual(['trade.byPhone', 'trade.note'])
    const [approved] = loaded.decisions
    expect(loaded.idOf(approved?.run)).toBeUndefined()
    // Called by the site's own code, it does nothing.
    const call = approved?.run as (form: FormData, context: unknown) => Promise<unknown>
    expect(await call(new FormData(), {})).toMatchObject({ status: 403 })
  })

  test('two for one type, one for a type nobody approves, and one for no form’s type are reported', async () => {
    const { problems } = await given({
      'components/actions/more.ts': RUNS('tradeApplication'),
      'components/content-types/open.type.ts': simple('open', 'Open'),
      'components/actions/open.ts': RUNS('open'),
      'components/actions/page.ts': RUNS('homePage'),
    })
    expect(problems).toEqual([
      'components/actions/trade.ts: "more.late" and "trade.applyApproved" both run when an entry of "Trade application" is approved. Keep one.',
      'components/actions/open.ts: "open.late" runs when an entry of "Open" is approved, and that type does not say `requiresApproval: true`.',
      'components/actions/page.ts: "page.late" runs when an entry of "Home page" is approved, which is no form\'s type of this site.',
    ])
  })

  test('are given a type and a function', () => {
    const type = { name: 'Trade', properties: {} } as unknown as TypeDefinition<'form', object>
    expect(() => onApproved({} as never, () => {})).toThrow('onApproved() is given a form’s type')
    expect(() => onApproved(type, undefined as never)).toThrow('is given the function')
  })

  test('a reason is what was refused in the code’s words, and nothing else', () => {
    expect(failureReason('Refused: Not today.')).toBe('Not today.')
    for (const error of ['Nothing here runs it.', 'Error: Refused: x', null])
      expect(failureReason(error)).toBe('Something went wrong.')
  })

  test('a setting the site has to make is told in Background jobs alone', () => {
    for (const [said, setting] of [
      [JOBS_REACH_NO_MEMBERS, 'members.actAs'],
      [CODE_CHANGES_NO_CONTENT, 'content.actAs'],
    ] as const) {
      const error = refusal(Outcome.forbidden(said))
      expect(error).toContain(setting)
      expect(failureReason(error)).toBe('Something went wrong.')
    }
    expect(failureReason(refusal(Outcome.forbidden('Not in this state.')))).toBe(
      'Not in this state.',
    )
  })
})
