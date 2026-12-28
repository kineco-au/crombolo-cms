/**
 * Story 750: `site().extension('acme-forms').handoff(…)`, called from a form's action. It runs in
 * the extension's process once the action has accepted, is tried again as an e-mail is, and is
 * listed and not run off the live site.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DbDate } from '@crombolo/data'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  crmService,
  FORMS_EXTENSION,
  type FormsSite,
  formsSite,
  visitor,
} from './support/forms-extension.ts'
import { BACKOFFICE } from './support/harness.ts'

setDefaultTimeout(120_000)

const LEAD = `import { email, formType, textstring } from '@crombolo/crombolo/schema'

export const lead = formType({
  name: 'Lead',
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email' },
    how: { type: textstring, name: 'How' },
    health: { type: textstring, name: 'Health', sensitive: true },
    wifiPassword: { type: textstring, name: 'Wifi' },
  },
})
`
const ACTIONS = (calls: string) => `import { appendFileSync } from 'node:fs'
import { formAction, ok, site } from '@crombolo/crombolo/server'
import { lead } from '../content-types/lead.type.ts'

const told = (answer) => appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ ok: answer.isOk(), status: answer.status, message: answer.message }) + '\\n')
export const send = formAction(lead, async (entry) => {
  const { how = '', name } = entry.values
  const acme = await site().extension('acme-forms')
  if (how === 'gone') told(await site().extension('acme-crm').handoff({ name }))
  else if (how === 'nameless') told(await acme.nothing({ name }))
  else if (how === 'inherited') told(await acme.hasOwnProperty('x'))
  else if (how === 'file') told(await acme.handoff({ file: new Blob(['x']) }))
  else if (how === 'reach') told(await acme.reach())
  else if (how === 'all') told(await acme.handoff(entry, { includeSensitive: true }))
  else if (how === 'within') told(await acme.handoff({ list: 'news', of: [entry], when: new Date(0) }))
  else told(await acme.handoff(how === 'plain' ? { name } : entry))
  if (how === 'refuse') return entry.refuse('Not today.')
  if (how === 'throw') throw new Error('It broke.')
  if (how === 'only') return ok()
  return entry.accept()
})
`
const FILES = (calls: string) => ({
  'components/content-types/contentPage.tsx':
    "import { Leads } from '../forms/leads.tsx'\nexport default () => <main><Leads /></main>\n",
  'components/content-types/lead.type.ts': LEAD,
  'components/actions/leads.ts': ACTIONS(calls),
  'components/forms/leads.tsx': `import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/leads.ts'
import { lead } from '../content-types/lead.type.ts'

export const Leads = defineForm({ name: 'Leads', type: lead, action: send })
`,
})
const ADA = { name: 'Ada', email: 'ada@example.test', health: 'Asthma', wifiPassword: 'hunter2' }

const open: Array<() => unknown> = []
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close()
})

async function site(options: Parameters<typeof formsSite>[1] = {}) {
  const crm = crmService()
  open.push(crm.stop)
  const calls = join(process.cwd(), 'output', `extension-calls-${crypto.randomUUID()}.jsonl`)
  appendFileSync(calls, '')
  open.push(() => rmSync(calls, { force: true }))
  const s = await formsSite(FILES(calls), { crm: crm.url, ...options })
  open.push(s.close)
  const said = () =>
    existsSync(calls)
      ? readFileSync(calls, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { ok: boolean; status?: number; message?: string })
      : []
  return { ...s, crm, said, b: visitor(s) }
}
/** Has what waits to be tried again be due now. */
const due = (s: FormsSite) =>
  s.db.q
    .updateTable('job')
    .set({ next_attempt_at: DbDate.toDb(new Date(0)) })
    .where('state', '=', 'queued')
    .execute()

describe(`an extension's function, called from an action (${dialectUnderTest})`, () => {
  test('runs once the action has accepted, given the entry less what is sensitive', async () => {
    const s = await site()
    expect((await s.b.send('leads', ADA)).status).toBe(200)
    expect(s.said()).toEqual([{ ok: true }])
    expect(s.crm.told).toEqual([])
    const [job] = await s.queued()
    expect(job).toMatchObject({
      name: 'extension.call',
      state: 'queued',
      queuedBy: 'action leads.send',
    })
    await s.sent()
    const [entry] = await s.entries()
    expect(s.crm.told).toEqual([
      {
        attempt: 1,
        given: {
          form: 'leads',
          formName: 'Leads',
          entryId: entry?.id as string,
          submittedAt: expect.any(String),
          fields: { name: 'Ada', email: 'ada@example.test', how: [] },
        },
      },
    ] as never)
    expect(s.inbox.map((m) => m.subject)).toEqual(['Handed off'])
    expect((await s.queued())[0]?.state).toBe('succeeded')
    // What it was given is emptied from the queue once it has run.
    expect(JSON.stringify(await s.db.query('SELECT payload FROM job'))).not.toContain(
      'ada@example.test',
    )
  })

  test('is given an entry anywhere in what it is handed, and its sensitive answers where asked for', async () => {
    const s = await site()
    await s.b.send('leads', { ...ADA, how: 'within' })
    await s.b.send('leads', { ...ADA, how: 'all' })
    await s.b.send('leads', { ...ADA, how: 'plain' })
    await s.sent()
    await s.sent()
    await s.sent()
    const given = s.crm.told.map((one) => one.given as Record<string, never>)
    expect(given[0]).toMatchObject({
      list: 'news',
      when: '1970-01-01T00:00:00.000Z',
      of: [{ form: 'leads', entryId: expect.any(String), fields: { name: 'Ada' } }],
    })
    expect(given[1]).toMatchObject({ fields: { health: 'Asthma' } })
    expect(given[2]).toEqual({ name: 'Ada' } as never)
    const all = JSON.stringify(given)
    expect(all).not.toContain('hunter2')
    expect(JSON.stringify([given[0], given[2]])).not.toContain('Asthma')
  })

  test('does not run where the action refused, or threw; it does where it answered', async () => {
    const s = await site()
    expect((await s.b.send('leads', { ...ADA, how: 'refuse' })).status).toBe(422)
    expectServerError('It broke.')
    expect((await s.b.send('leads', { ...ADA, how: 'throw' })).status).toBe(500)
    expect(s.said()).toEqual([{ ok: true }, { ok: true }])
    expect(await s.queued()).toEqual([])
    await s.b.send('leads', { ...ADA, how: 'only' })
    expect(await s.queued()).toHaveLength(1)
  })

  test('is tried five times where it throws, and once where it says that trying again is no use', async () => {
    const s = await site()
    s.crm.answers.status = 503
    await s.b.send('leads', ADA)
    for (const attempt of [1, 2, 3, 4, 5]) {
      await s.sent()
      const [job] = await s.queued()
      expect(job).toMatchObject({
        attempts: attempt,
        state: attempt < 5 ? 'queued' : 'failed',
        lastError: 'The CRM answered 503',
      })
      await due(s)
    }
    expect(s.crm.told.map((one) => one.attempt)).toEqual([1, 2, 3, 4, 5])
    await s.db.q.deleteFrom('job').execute()
    s.crm.answers.status = 422
    await s.b.send('leads', ADA)
    await s.sent()
    expect((await s.queued())[0]).toMatchObject({
      attempts: 1,
      state: 'failed',
      lastError: 'The CRM answered 422',
    })
  })

  test('that cannot be called answers notFound, naming it, and is not queued', async () => {
    const s = await site()
    for (const how of ['gone', 'nameless', 'inherited']) await s.b.send('leads', { ...ADA, how })
    await s.h.post(`${BACKOFFICE}/crombolo/api/bundles/disable`, { id: FORMS_EXTENSION })
    await s.b.send('leads', ADA)
    expect(s.said()).toEqual([
      {
        ok: false,
        status: 404,
        message:
          '`acme-crm.handoff` cannot be called: the extension "acme-crm" is not running here.',
      },
      {
        ok: false,
        status: 404,
        message:
          '`acme-forms.nothing` cannot be called: the extension "acme-forms" offers no function "nothing".',
      },
      {
        ok: false,
        status: 404,
        message:
          '`acme-forms.hasOwnProperty` cannot be called: the extension "acme-forms" offers no function "hasOwnProperty".',
      },
      {
        ok: false,
        status: 404,
        message:
          '`acme-forms.handoff` cannot be called: the extension "acme-forms" is turned off, or waits for a grant.',
      },
    ])
    expect(await s.queued()).toEqual([])
    // The entry is kept whatever became of the call.
    expect(await s.entries()).toHaveLength(4)
  })

  test('is tried again where its extension went after it was queued', async () => {
    const s = await site()
    await s.b.send('leads', ADA)
    await s.h.post(`${BACKOFFICE}/crombolo/api/bundles/disable`, { id: FORMS_EXTENSION })
    await s.sent()
    expect((await s.queued())[0]).toMatchObject({ state: 'queued', attempts: 1 })
    await s.h.post(`${BACKOFFICE}/crombolo/api/bundles/enable`, { id: FORMS_EXTENSION })
    await due(s)
    await s.sent()
    expect((await s.queued())[0]?.state).toBe('succeeded')
  })

  test('takes plain data alone, and reaches only what it was granted', async () => {
    const s = await site()
    await s.b.send('leads', { ...ADA, how: 'file' })
    expect(s.said()[0]).toMatchObject({ ok: false, status: 400 })
    await s.b.send('leads', { ...ADA, how: 'reach' })
    await s.sent()
    expect((await s.queued())[0]?.lastError).toContain('may not reach http://elsewhere.test')
  })
})

describe('off the live site', () => {
  async function workspace(s: Awaited<ReturnType<typeof site>>) {
    const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    const { key } = (await made.json()) as { key: string }
    const opening = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/open`, {
      path: '/',
    })
    const b = visitor(s, `http://${key.replaceAll('-', '')}.preview.test`)
    await b.fetch(((await opening.json()) as { url: string }).url)
    return b
  }

  test('it is listed with what it was given, and not run', async () => {
    const s = await site()
    const b = await workspace(s)
    const answer = (await (await b.send('leads', { ...ADA, how: 'plain' })).json()) as {
      intercepted: unknown[]
    }
    expect(answer.intercepted).toContainEqual({
      does: 'acme-forms.handoff',
      shows: '{"name":"Ada"}',
    })
    expect(await s.queued()).toEqual([])
    // One that cannot be called says so there too.
    await b.send('leads', { ...ADA, how: 'nameless' })
    expect(s.said().at(-1)).toMatchObject({ status: 404 })
  })

  test('it runs where `interceptIn` lets it', async () => {
    const s = await site({ config: { interceptIn: () => false } })
    const b = await workspace(s)
    expect((await b.send('leads', ADA)).status).toBe(200)
    await s.sent()
    expect(s.crm.told).toHaveLength(1)
  })
})
