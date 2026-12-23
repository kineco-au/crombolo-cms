/**
 * Story 742: a form's action tried from the command line and a site's own test, given its fields
 * as its form checks them; and what the lists of actions say of one, and of one that only stores
 * an entry (story 743).
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const FORM = (name: string, action: string) => `import { defineForm } from '@crombolo/crombolo'
import { ${action} } from '../actions/enquiries.ts'
import { enquiry } from '../content-types/enquiry.type.ts'

export const ${name} = defineForm({ name: '${name}', type: enquiry, action: ${action} })
`
const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'components/content-types/enquiry.type.ts': `import { formType, numeric, textstring } from '@crombolo/crombolo/schema'

export const enquiry = formType({
  name: 'Enquiry',
  minimumSubmitSeconds: 5,
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    guests: { type: numeric, name: 'Guests' },
  },
})
`,
  'components/actions/enquiries.ts': `import { appendFileSync } from 'node:fs'
import { formAction, site } from '@crombolo/crombolo/server'
import { enquiry } from '../content-types/enquiry.type.ts'

export const send = formAction(enquiry, async (entry) => {
  appendFileSync('calls.txt', JSON.stringify(entry.values))
  return entry.values.guests === 13 ? entry.refuse({ guests: 'Not thirteen.' }) : entry.accept()
})
export const shared = formAction(async (entry) => entry.accept())
export const alone = formAction(enquiry, async (entry) => entry.accept())
export const told = formAction(enquiry, async (entry) =>
  entry.given.recipients ? entry.refuse('Tell ' + entry.given.recipients) : entry.accept())
export const callback = (form: FormData) => site().entries.store(enquiry, form)
export const tell = async (form: FormData) => {
  const kept = await site().entries.store(enquiry, form)
  if (!kept.isOk()) return kept
  const entry = kept.value
  const sent = await site().email.send({ to: 'team@shop.test', subject: 'An enquiry', entry })
  if (!sent.isOk()) return sent
  return site().http.post('https://crm.test/leads', { name: entry.values.name }, {
    headers: { authorization: 'Bearer a-token-nobody-is-shown' },
  })
}
`,
  'components/forms/enquiries.tsx': FORM('Enquiries', 'send'),
  'components/forms/telling.tsx': FORM('Telling', 'told').replace(
    ' })',
    ", values: ['recipients'] })",
  ),
  'components/forms/one.tsx': FORM('One', 'shared'),
  'components/forms/two.tsx': FORM('Two', 'shared'),
  'tests/enquiries.test.ts': `import { expect, test } from 'bun:test'
import { intercept } from '@crombolo/crombolo/testing'
import * as enquiries from '../components/actions/enquiries.ts'

test('is given what its form asks, checked', async () => {
  const wrong = await intercept(enquiries.send, { name: '' })
  expect(wrong.result).toMatchObject({ status: 422, errors: [{ field: 'name' }] })
  expect(wrong.intercepted).toEqual([])

  const right = await intercept(enquiries.send, { name: 'Ada', guests: '4', isApproved: 'true' })
  expect(right.result).toMatchObject({ value: { values: { name: 'Ada', guests: 4 } } })
  expect(right.intercepted).toEqual([{ does: 'Store an entry in Enquiries' }])
  expect(right.scratch.records.map((record) => record.kind)).toEqual(['entry'])

  const refused = await intercept(enquiries.send, { name: 'Ada', guests: '13' })
  expect(refused.result).toMatchObject({ errors: [{ field: 'guests' }] })

  const told = await intercept(enquiries.told, { name: 'Ada' }, { given: { recipients: 'us' } })
  expect(told.result).toMatchObject({ status: 422, message: 'Tell us' })

  await expect(intercept(enquiries.shared, { name: 'Ada' })).rejects.toThrow('say which form')
  const two = await intercept(enquiries.shared, { name: 'Ada' }, { form: 'two' })
  expect(two.intercepted).toEqual([{ does: 'Store an entry in Two' }])
  await expect(intercept(enquiries.alone, { name: 'Ada' })).rejects.toThrow('No form is sent to')
  expect(await enquiries.send(new FormData(), {} as never)).toMatchObject({ status: 403 })
})
`,
}

let here: LocalSite
beforeAll(() => {
  here = localSite('form-actions-tried')
  writeFiles(here.dir, FILES)
})
afterAll(() => rmSync(here.dir, { recursive: true, force: true }))
const run = (...args: string[]) => cli(here, ['components', 'intercept', ...args])
const calls = () =>
  existsSync(join(here.dir, 'calls.txt')) ? readFileSync(join(here.dir, 'calls.txt'), 'utf8') : ''

test('`components intercept` tries it with its fields, as its form checks them', () => {
  const wrong = run('enquiries.send', 'guests=many')
  expect(wrong.code, wrong.err).toBe(0)
  expect(wrong.out).toBe(
    'Refused 422\n  name: Your name is required\n  guests: Guests must be a number\nNothing intercepted is stored or sent.\n',
  )
  expect(calls()).toBe('')

  const right = run('enquiries.send', 'name=Ada', 'guests=4', 'isApproved=true')
  expect(right.code, right.err).toBe(0)
  expect(right.out).toBe('Store an entry in Enquiries\nNothing intercepted is stored or sent.\n')
  expect(calls()).toBe('{"name":"Ada","guests":4}')

  const json = run(
    'enquiries.shared',
    'name=Ada',
    '--form',
    'two',
    '--scratch',
    'v.json',
    '-o',
    'json',
  )
  expect(JSON.parse(json.out)).toMatchObject({
    action: 'enquiries.shared',
    result: { ok: true, value: { values: { name: 'Ada' } } },
    intercepted: [{ does: 'Store an entry in Two' }],
  })
  expect(JSON.parse(readFileSync(join(here.dir, 'v.json'), 'utf8')).records).toMatchObject([
    { kind: 'entry', data: { formAlias: 'two' } },
  ])

  // Story 749: what the page would hand its form.
  const told = run('enquiries.told', 'name=Ada', '--given', 'recipients=ada@example.test')
  expect(told.out).toContain('Refused 422 Tell ada@example.test')

  const only = run('enquiries.callback', 'name=Ada')
  expect(only.out).toContain('Store an entry in Enquiry')
  expect(existsSync(here.config.sqliteFile)).toBe(false)
}, 120_000)

test('`components intercept` lists what it would send, and sends none of it', () => {
  const tried = run('enquiries.tell', 'name=Ada', 'guests=4')
  expect(tried.code, tried.err).toBe(0)
  expect(tried.out).toBe(`Store an entry in Enquiry
Send an email                To team@shop.test, An enquiry
  Enquiry

  Your name: Ada
  Guests: 4
Post to crm.test             {"name":"Ada"}
Nothing intercepted is stored or sent.
`)
  const json = JSON.parse(run('enquiries.tell', 'name=Ada', '-o', 'json').out)
  expect(json.intercepted).toMatchObject([
    { does: 'Store an entry in Enquiry' },
    { does: 'Send an email', email: { to: 'team@shop.test', subject: 'An enquiry' } },
    { does: 'Post to crm.test', shows: '{"name":"Ada"}' },
  ])
  expect(json.intercepted[1].email.text).toContain('Your name: Ada')
  expect(tried.out + JSON.stringify(json)).not.toContain('nobody-is-shown')
  expect(run('enquiries.tell', 'name=').out).toBe(
    'Refused 422 Some answers are missing or not valid.\n  name: Your name is required\nNothing intercepted is stored or sent.\n',
  )
  expect(existsSync(here.config.sqliteFile)).toBe(false)
}, 120_000)

test('it refuses one no form is sent to, one of several, and a form of another', () => {
  for (const [args, says] of [
    [['enquiries.alone'], 'No form is sent to enquiries.alone, which runs only for a form'],
    [['enquiries.shared'], 'one and two are sent to enquiries.shared: say which form.'],
    [['enquiries.send', '--form', 'two'], 'The form "two" is not sent to enquiries.send.'],
    [
      ['enquiries.told', '--given', 'recipient=us'],
      'The form "telling" lists no value "recipient".',
    ],
  ] as const) {
    const refused = run(...args, 'name=Ada')
    expect(refused.code, args.join(' ')).toBe(8)
    expect(refused.out + refused.err).toContain(says)
  }
}, 120_000)

test('`components list --actions` says each stores an entry, and what one sends', () => {
  const { items } = JSON.parse(cli(here, ['components', 'list', '--actions', '--json']).out)
  expect(
    items.map((item: { actions: string[]; intercepted: string[]; rule: string }) => [
      item.actions[0],
      item.intercepted,
      item.rule,
    ]),
  ).toEqual(
    ['alone', 'callback', 'send', 'shared', 'tell', 'told'].map((name) => [
      `enquiries.${name}`,
      name === 'tell'
        ? ['Store an entry', 'Send an email', 'Post to an address']
        : ['Store an entry'],
      'default',
    ]),
  )
}, 60_000)

test('a site’s own test tries it the same way', () => {
  const tried = Bun.spawnSync(['bun', 'test', './tests/enquiries.test.ts'], {
    cwd: here.dir,
    env: here.env(),
    stdin: 'ignore',
  })
  expect(tried.exitCode, tried.stdout.toString() + tried.stderr.toString()).toBe(0)
  expect(existsSync(here.config.sqliteFile)).toBe(false)
}, 60_000)
