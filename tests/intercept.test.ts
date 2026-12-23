/**
 * Story 728: an action tried as anywhere but the live site would run it. `intercept()` in a
 * site's own test, and `crombolo components intercept`: what it wraps is intercepted, what it
 * writes through `site()` is kept in a scratch store for the next step, and nothing is stored
 * or sent. And `crombolo components list --actions`, the back office's list in a terminal.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ok } from '@crombolo/common'
import { MemberRepository } from '@crombolo/data'
import { after, cart, interceptable } from '@crombolo/render'
import { NotTriedError, type ServerHandle, siteToTry } from '@crombolo/server'
import {
  CART_NOT_TRIED,
  createIntercept,
  MEMBERS_NOT_TRIED,
} from '../packages/server/src/intercept.ts'
import { JOBS_REACH_NO_MEMBERS } from '../packages/server/src/site-members.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const MAIL = `import { appendFileSync } from 'node:fs'
import { interceptable } from '@crombolo/crombolo/server'

export const sendMail = (to: string, subject: string) =>
  interceptable('Send an email', () => appendFileSync('sent.txt', to), {
    shows: \`To \${to}, \${subject}\`,
    interceptIn: () => false,
  })
`

const ACCOUNT = `import { redirect } from '@crombolo/crombolo/navigation'
import { Outcome, ok } from '@crombolo/crombolo/routes'
import { cart, interceptable } from '@crombolo/crombolo/server'
import { sendMail } from '../lib/mail.ts'

export const register = interceptable(async (form: FormData, { site }: any) => {
  const email = String(form.get('email') ?? '')
  const made = await site().members.register({ email, name: String(form.get('name') ?? '') })
  if (!made.isOk()) return made
  await sendMail(email, 'Welcome')
  return ok({ key: made.value.key as string })
})

export const rename = interceptable(async (form: FormData, { site, member }: any) => {
  const who = await member()
  if (!who) return Outcome.forbidden('Sign in first.')
  const saved = await site().members.update(who.key, { name: String(form.get('name')) })
  return saved.isOk() ? site().members.me() : saved
})

export async function resend(form: FormData) {
  await sendMail(String(form.get('email')), 'Welcome')
  redirect('/thanks')
}

/** Wraps an operation, and writes a member beside it that a preview would really write. */
export async function half(form: FormData, { site }: any) {
  const made = await site().members.register({ email: String(form.get('email')), name: 'Ada' })
  await sendMail('ada@example.test', 'Half')
  return ok(made.isOk())
}

export const plain = async () => ok('ran')
`

const TEST = `import { expect, test } from 'bun:test'
import { intercept } from '@crombolo/crombolo/testing'
import * as account from '../components/actions/account.ts'

test('registers, then changes the member it made', async () => {
  const form = new FormData()
  form.set('email', 'ada@example.test')
  form.set('name', 'Ada')
  const first = await intercept(account.register, form)
  expect(first.result.isOk()).toBe(true)
  expect(first.intercepted).toEqual([
    { does: 'Register a member', shows: 'ada@example.test' },
    { does: 'Send an email', shows: 'To ada@example.test, Welcome' },
  ])
  const { scratch } = first
  const next = await intercept(account.rename, { name: 'Ada L' }, { scratch, member: 'ada@example.test' })
  expect(next.result).toMatchObject({ value: { name: 'Ada L', email: 'ada@example.test' } })
  expect(next.intercepted.map((i) => i.does)).toEqual(['Change a member'])
  expect(next.scratch).toBe(scratch)

  const again = await intercept(account.register, form, { scratch })
  expect(again.result).toMatchObject({ status: 422 })
  expect((await intercept(account.register, form)).result.isOk()).toBe(true)
})
`

const TRADE = `import { interceptable, onApproved } from '@crombolo/crombolo/server'
import { trade } from '../content-types/trade.type.ts'
import { sendMail } from '../lib/mail.ts'

export const applyApproved = interceptable(onApproved(trade, async (entry, { site }) => {
  const { name, email, shops } = entry.values
  const known = await site().members.byEmail(email)
  if (known.isOk())
    return shops === 0
      ? site().members.delete(known.value.key)
      : site().members.update(known.value.key, { name })
  await sendMail(email, 'Welcome to ' + entry.form)
  await site().email.send({ to: email, subject: 'Welcome', entry })
  return site().members.register({ name, email })
}))
`
const TRADE_TYPE = `import { email, formType, numeric, textstring } from '@crombolo/crombolo/schema'

export const trade = formType({
  name: 'Trade application',
  requiresApproval: true,
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email' },
    shops: { type: numeric, name: 'Shops' },
  },
})
`
const TRADE_FORM = `import { defineForm } from '@crombolo/crombolo'
import { trade } from '../content-types/trade.type.ts'

export const TradeFair = defineForm({ name: 'At the fair', type: trade })
`

const VIEW = `import { register } from '../actions/account.ts'

export default () => <form action={register}><input name="email" /></form>
`
const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const joinPage = pageType({ name: 'Register page', allowAtRoot: true })
`

const API_CLIENT = {
  CROMBOLO_API_CLIENT_ID: 'crombolo-back-office-intercept',
  CROMBOLO_API_CLIENT_SECRET: 'an-intercept-secret-1',
}
const ACTS_AS = `export default { members: { actAs: '${API_CLIENT.CROMBOLO_API_CLIENT_ID}' } }\n`

let here: LocalSite
const sent = () => existsSync(join(here.dir, 'sent.txt'))

beforeAll(() => {
  const local = localSite('intercept')
  // What runs on a decision reaches members as the API user the config names.
  here = { ...local, env: (extra) => local.env({ ...API_CLIENT, ...extra }) }
  writeFiles(here.dir, {
    'crombolo.config.ts': ACTS_AS,
    'package.json': '{ "name": "site", "type": "module" }\n',
    'components/lib/mail.ts': MAIL,
    'components/actions/account.ts': ACCOUNT,
    'components/actions/trade.ts': TRADE,
    'components/content-types/trade.type.ts': TRADE_TYPE,
    'components/forms/tradeFair.tsx': TRADE_FORM,
    'components/content-types/joinPage.type.ts': TYPE,
    'components/content-types/joinPage.tsx': VIEW,
    'tests/account.test.ts': TEST,
  })
})
afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

describe('on a site with no database yet', () => {
  test('a site’s own test registers a member and changes them in the next call', () => {
    const run = Bun.spawnSync(['bun', 'test', './tests/account.test.ts'], {
      cwd: here.dir,
      env: here.env(),
      stdin: 'ignore',
    })
    expect(run.exitCode, run.stdout.toString() + run.stderr.toString()).toBe(0)
    expect(existsSync(here.config.sqliteFile)).toBe(false)
    expect(sent()).toBe(false)
  }, 60_000)

  test('the command prints what was intercepted, and a file carries the next step', () => {
    const run = (...args: string[]) => cli(here, ['components', 'intercept', ...args])
    const store = join(here.dir, 'visit.json')
    const first = run(
      'account.register',
      'email=ada@example.test',
      'name=Ada',
      '--scratch',
      'visit.json',
    )
    expect(first.code, first.out + first.err).toBe(0)
    expect(first.out).toBe(
      [
        'Register a member    ada@example.test',
        'Send an email        To ada@example.test, Welcome',
        'Nothing intercepted is stored or sent.',
        '',
      ].join('\n'),
    )
    expect(JSON.parse(readFileSync(store, 'utf8')).records).toHaveLength(1)

    const step = ['--scratch', 'visit.json', '--member', 'ada@example.test', '-o', 'json']
    const next = run('account.rename', 'name=Ada=L', ...step)
    expect(next.code, next.out + next.err).toBe(0)
    expect(JSON.parse(next.out)).toMatchObject({
      action: 'account.rename',
      result: { ok: true, value: { name: 'Ada=L' } },
      intercepted: [{ does: 'Change a member', shows: 'ada@example.test' }],
    })
    expect(readFileSync(store, 'utf8')).toContain('Ada=L')

    const taken = run('account.register', 'email=ada@example.test', '--scratch', 'visit.json')
    expect(taken.code, taken.err).toBe(0)
    expect(taken.out).toBe(
      'Refused 422 This member could not be registered.\n  email: Another member has that e-mail address.\nNothing intercepted is stored or sent.\n',
    )
    const moved = run('account.resend', 'email=ada@example.test', '-o', 'json')
    expect(JSON.parse(moved.out).result).toEqual({ ok: true, redirect: '/thanks' })
    expect(existsSync(here.config.sqliteFile)).toBe(false)
    expect(sent()).toBe(false)
  }, 120_000)

  test('what runs once an entry is approved is tried with an entry of the fields (story 745)', () => {
    const run = (...args: string[]) =>
      cli(here, ['components', 'intercept', 'trade.applyApproved', ...args, '-o', 'json'])
    const ada = ['name=Ada', 'email=ada@example.test', 'fax=1']
    const tried = run(...ada)
    expect(tried.code, tried.out + tried.err).toBe(0)
    const answer = JSON.parse(tried.out)
    expect(answer.result).toMatchObject({ ok: true, value: { email: 'ada@example.test' } })
    expect(answer.intercepted.map((op: { does: string; shows: string }) => op.does)).toEqual([
      'Send an email',
      'Register a member',
      'Send an email',
    ])
    expect(answer.intercepted[0].shows).toBe('To ada@example.test, Welcome to trade')
    expect(answer.intercepted[2].email.text).toContain('Ada')
    expect(answer.intercepted[2].email.text).not.toContain('fax')

    const fair = JSON.parse(run(...ada, '--form', 'tradeFair').out)
    expect(fair.intercepted[0].shows).toBe('To ada@example.test, Welcome to tradeFair')
    expect(JSON.parse(run('email=no').out).result).toMatchObject({
      ok: false,
      status: 422,
      errors: [{ field: 'name' }, { field: 'email' }],
    })
    const none = run(...ada, '--form', 'nothing')
    expect(none.code).toBe(8)
    expect(JSON.parse(none.err || none.out).error.message).toBe(
      'The form "nothing" is not over "Trade application".',
    )
    expect(sent()).toBe(false)
  }, 120_000)

  test('it reads and changes any member, as its job does, and says so where no job may (story 753)', () => {
    const run = (...args: string[]) =>
      cli(here, [
        'components',
        'intercept',
        'trade.applyApproved',
        'email=bo@example.test',
        ...args,
      ])
    const store = ['--scratch', 'trade.json']
    expect(run('name=Bo', ...store).out).toContain('Register a member')
    expect(run('name=Bo B', ...store).out).toBe(
      'Change a member    bo@example.test\nNothing intercepted is stored or sent.\n',
    )
    expect(run('name=Bo', 'shops=0', ...store).out).toContain('Delete a member')
    expect(existsSync(here.config.sqliteFile)).toBe(false)
    writeFileSync(join(here.dir, 'crombolo.config.ts'), 'export default {}\n')
    try {
      expect(run('name=Bo').out).toContain(`Refused 403 ${JOBS_REACH_NO_MEMBERS}`)
    } finally {
      writeFileSync(join(here.dir, 'crombolo.config.ts'), ACTS_AS)
    }
  }, 120_000)

  test('it refuses what would run for real, and what it cannot read', () => {
    writeFileSync(join(here.dir, 'other.json'), '[]')
    for (const [args, code, says] of [
      [['account.plain'], 8, 'account.plain has nothing intercepted: it would run for real.'],
      [['account.nope'], 5, 'There is no action "account.nope" under actions/.'],
      [['account.register', 'email'], 2, '"email" is not field=value.'],
      [
        ['account.rename', '--member', 'bo@example.test'],
        8,
        'There is no member "bo@example.test".',
      ],
      [['account.register', '--scratch', 'other.json'], 10, 'other.json is not a scratch store.'],
    ] as const) {
      const refused = cli(here, ['components', 'intercept', ...args])
      expect(refused.code, args.join(' ')).toBe(code)
      expect(refused.out + refused.err).toContain(says)
    }
  }, 120_000)

  test('components list --actions prints what the back office lists', () => {
    const text = cli(here, ['components', 'list', '--actions'])
    expect(text.code, text.err).toBe(0)
    expect(text.out).toBe(
      [
        'ACTION             USED BY         INTERCEPTED                    RULE',
        'account.half                       Send an email                  Its own',
        'account.plain                      Nothing',
        'account.register   Register page   Site and cart, Send an email   Its own',
        'account.rename                     Site and cart                  Default',
        'account.resend                     Send an email                  Its own',
        '',
      ].join('\n'),
    )
    const { items } = JSON.parse(cli(here, ['components', 'list', '--actions', '--json']).out)
    expect(items[2]).toEqual({
      alias: 'actions/account',
      path: 'components/actions/account.ts',
      kind: 'action',
      declaredBy: [],
      actions: ['account.register'],
      usedBy: ['Register page'],
      intercepted: ['Site and cart', 'Send an email'],
      rule: 'own',
    })
    expect(items[1]).toMatchObject({ usedBy: [], intercepted: [], rule: null })
  }, 60_000)
})

describe('on a site with a database', () => {
  let site: ServerHandle
  beforeAll(async () => {
    const made = cli(here, ['types', 'sync'])
    expect(made.code, made.out + made.err).toBe(0)
    site = await siteToTry(here.config)
  }, 60_000)
  afterAll(() => site?.close())

  const form = (fields: Record<string, string>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
  }
  const run = (id: string, fields: Record<string, string>, options = {}) =>
    site.intercept(id, site.actions()?.byId(id) as never, form(fields), options)
  const stored = () =>
    withSiteDb(here, async (db) => ({
      member: await new MemberRepository(db).byEmail('ada@example.test'),
      scratch: (await db.query('SELECT * FROM scratch_record')).length,
      audited: (await db.query("SELECT * FROM audit_entry WHERE entity_type = 'Member'")).length,
    }))

  test('nothing reaches it, and a rule that would perform is not asked', async () => {
    const { intercepted } = await run('account.register', { email: 'ada@example.test' })
    expect(intercepted.map((i) => i.does)).toEqual(['Register a member', 'Send an email'])
    expect(await stored()).toEqual({ member: undefined, scratch: 0, audited: 0 })
    expect(sent()).toBe(false)
  })

  test('a write it does not wrap is kept in the store, and not listed as intercepted', async () => {
    const { result, intercepted, scratch } = await run('account.half', {
      email: 'ada@example.test',
    })
    expect(result).toMatchObject({ value: true })
    expect(intercepted.map((i) => i.does)).toEqual(['Send an email'])
    expect(scratch.records.map((r) => [r.kind, r.email])).toEqual([['member', 'ada@example.test']])
    expect(await stored()).toEqual({ member: undefined, scratch: 0, audited: 0 })
  })

  test('what a wrapped operation keeps is there for the next step (story 733)', async () => {
    const pay = () =>
      interceptable('Pay', () => 'performed' as unknown, {
        whenIntercepted: ({ scratch }) => scratch.put('payment', 'p-1', { amount: 1 }),
      })
    const read = () =>
      interceptable('Read', () => 'performed' as unknown, {
        whenIntercepted: ({ scratch }) => scratch.get('payment', 'p-1'),
      })
    const first = await site.intercept('pay', pay, form({}))
    expect(first.result).toEqual({ amount: 1 })
    const scratch = JSON.parse(JSON.stringify(first.scratch))
    expect((await site.intercept('read', read, form({}), { scratch })).result).toEqual({
      amount: 1,
    })
    expect((await site.intercept('read', read, form({}))).result).toBeUndefined()
    expect(await stored()).toEqual({ member: undefined, scratch: 0, audited: 0 })
  })

  test('what it gives after() runs once it has answered, and is listed (story 772)', async () => {
    const order: string[] = []
    const later = async () => {
      after(() =>
        interceptable('Tell the newsletter', () => {
          order.push('performed')
        }),
      )
      after(() => order.push('after'))
      order.push('answered')
      return ok('done')
    }
    const { result, intercepted } = await site.intercept('later', later, form({}))
    expect(result).toMatchObject({ value: 'done' })
    expect(intercepted.map((i) => i.does)).toEqual(['Tell the newsletter'])
    expect(order).toEqual(['answered', 'after'])
  })

  test('a change to the shop’s cart, or to members another site holds, is refused in words', async () => {
    const asked: string[] = []
    const real = (what: string) => async () => asked.push(what)
    const services = {
      commerce: {
        carts: {
          cookie: { name: 'c', secure: false },
          create: real('cart'),
          get: async () => null,
        },
      },
      members: { update: real('member'), get: async () => 'read' },
    }
    const tried = createIntercept({
      db: site.db,
      scratch: { against: (_held, go) => go() },
      ports: () => async () => undefined,
      siteFor: () => () => services as never,
      membersElsewhere: true,
      afterTimeoutMs: 0,
      forms: { entries: {} } as never,
    })
    const add = tried(
      'cart.add',
      async (_form, context) => cart(context).add({ variantId: 'v', quantity: 1 }),
      form({}),
    )
    await expect(add).rejects.toEqual(new NotTriedError(CART_NOT_TRIED))
    const read = async (_form: FormData, context: Parameters<typeof cart>[0]) =>
      cart(context).read()
    expect((await tried('cart.read', read, form({}))).result).toBeNull()
    const change = tried('m', async (_form, { site }) => site().members.update('k', {}), form({}))
    await expect(change).rejects.toEqual(new NotTriedError(MEMBERS_NOT_TRIED))
    const look = await tried('m', async (_form, { site }) => site().members.get('k'), form({}))
    expect(look.result).toBe('read')
    expect(asked).toEqual([])
  })

  test('two stores side by side see nothing of each other', async () => {
    const [one, two] = await Promise.all(
      ['Ada', 'Bo'].map((name) => run('account.register', { email: 'ada@example.test', name })),
    )
    const named = (store: typeof one) =>
      (store?.scratch.records[0]?.data as { name: string } | undefined)?.name
    expect([named(one), named(two)]).toEqual(['Ada', 'Bo'])
  })
})
