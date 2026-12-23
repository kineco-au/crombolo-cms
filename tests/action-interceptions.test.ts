/**
 * Story 728: what each action has intercepted off the live site, read from its code: wrapped
 * whole in `interceptable`, each operation it reaches through its own functions and its
 * imports, and whose rule says where. And the back office's words for it.
 */
import { describe, expect, test } from 'bun:test'
import {
  actionsUnder,
  codeHref,
  interceptedOf,
  midLine,
  ruleOf,
  usersOf,
} from '../packages/backoffice-host/plugin/actions-model.js'
import {
  interceptedWords,
  interceptionReader,
} from '../packages/server/src/action-interceptions.ts'
import { actionModulesOf } from '../packages/server/src/action-modules.ts'

const MAIL = `import { interceptable } from '@crombolo/crombolo/server'

export function sendMail(to: string, subject: string) {
  return interceptable('Send an email', () => transport.send({ to, subject }), {
    shows: \`To \${to}, \${subject}\`,
    whenIntercepted: () => ({ id: 'none' }),
  })
}
export const tidy = (text: string) => text.trim()
`

const reading = (files: Record<string, string>) => {
  const { interceptedIn: read } = interceptionReader(
    new Map(Object.entries({ 'lib/mail.ts': MAIL, ...files })),
  )
  return (name: string, path = 'actions/account.ts') => read(path, name)
}
const NONE = { whole: false, operations: [], rule: null }
const EMAIL = { does: 'Send an email', path: 'lib/mail.ts' }

describe('what an action has intercepted, from its code', () => {
  test('wrapped whole, an operation through an import, both, or nothing', () => {
    const read = reading({
      'actions/account.ts': `import { interceptable, ok } from '@crombolo/crombolo/server'
import { sendMail, tidy } from '../lib/mail.ts'

export const register = interceptable(async (form: FormData, { site }: any): Promise<unknown> => {
  await sendMail(tidy(String(form.get('email'))), 'Welcome')
  return ok()
})
export async function resend(form: FormData) {
  await sendMail(String(form.get('email')), 'Welcome')
}
export const save = interceptable(async () => ok())
export const plain = async () => ok(tidy(' interceptable("no", () => 1) '))
// export const commented = interceptable(async () => sendMail('a', 'b'))
`,
    })
    expect(read('register')).toEqual({ whole: true, operations: [EMAIL], rule: 'default' })
    expect(read('resend')).toEqual({ whole: false, operations: [EMAIL], rule: 'default' })
    expect(read('save')).toEqual({ whole: true, operations: [], rule: 'default' })
    expect(read('plain')).toEqual(NONE)
    expect(read('commented')).toEqual(NONE)
    expect(interceptedWords(read('register'))).toEqual(['Site and cart', 'Send an email'])
    expect(interceptedWords(read('plain'))).toEqual([])
  })

  test('through a namespace, an alias, a re-export, a helper here and one that calls another', () => {
    const read = reading({
      'lib/index.ts': `export * from './mail.ts'\nexport { sendMail as post } from './mail.ts'\n`,
      'lib/again.tsx': `import { sendMail } from './mail.js'
export const again = async (to) => sendMail(to, <p>Don't</p>)
`,
      'actions/account.ts': `import * as crombolo from '@crombolo/crombolo/server'
import { interceptable as wrap } from '@crombolo/crombolo/server'
import * as mail from '../lib'
import { again as twice } from '../lib/again'
const inner = async () => mail.tidy('')
function helper() { return mail.sendMail('a', 'b') }
export const byNamespace = async () => mail.post('a', 'b')
export const tidied = async () => mail.tidy('a')
export const deep = async () => twice('a')
export const helped = async () => { const pattern = /['"(]/g; return pattern.test('x') ? helper() : 1 / 2 }
export const whole = crombolo.interceptable(inner)
const listed = wrap(async () => helper())
export { listed as renamed }
export default listed
`,
    })
    for (const name of ['byNamespace', 'deep', 'helped'])
      expect(read(name), name).toEqual({ whole: false, operations: [EMAIL], rule: 'default' })
    expect(read('tidied')).toEqual(NONE)
    expect(read('whole')).toEqual({ whole: true, operations: [], rule: 'default' })
    for (const name of ['renamed', 'default'])
      expect(read(name), name).toEqual({ whole: true, operations: [EMAIL], rule: 'default' })
  })

  test('which exports run on a decision, and are no actions (story 745)', () => {
    const { decides, interceptedIn } = interceptionReader(
      new Map([
        ['lib/mail.ts', MAIL],
        [
          'actions/trade.ts',
          `import * as crombolo from '@crombolo/crombolo/server'
import { interceptable, onApproved, onRejected as turnedDown } from '@crombolo/crombolo/server'
import { onApproved as another } from '../lib/other.ts'
import { sendMail } from '../lib/mail.ts'
import { trade } from '../content-types/trade.type.ts'

const listed = onApproved(trade, (entry) => sendMail(entry.values.email, 'Welcome'))
export { listed as approved }
export const rejected = interceptable(turnedDown(trade, () => {}), { interceptIn: () => true })
export const spelled = crombolo.onApproved(trade, () => {})
export const plain = async () => onApproved
export const theirs = another(trade, () => {})
`,
        ],
      ]),
    )
    const runs = ['approved', 'rejected', 'spelled', 'plain', 'theirs', 'nothing'].map((name) =>
      decides('actions/trade.ts', name),
    )
    expect(runs).toEqual(['approved', 'rejected', 'approved', undefined, undefined, undefined])
    expect(interceptedIn('actions/trade.ts', 'approved').operations).toEqual([EMAIL])
    expect(interceptedIn('actions/trade.ts', 'rejected')).toMatchObject({
      whole: true,
      rule: 'own',
    })
  })

  test('an entry it stores, by a form or in one call, with nothing to wrap', () => {
    const read = reading({
      'lib/finish.ts': `export const finish = (entry) => entry.accept()`,
      'actions/enquiries.ts': `import { formAction, interceptable, site } from '@crombolo/crombolo/server'
import * as crombolo from '@crombolo/crombolo/server'
import { finish } from '../lib/finish.ts'
import { sendMail } from '../lib/mail.ts'
import { enquiry } from '../content-types/enquiry.type.ts'

export const send = formAction(enquiry, async (entry) => {
  await sendMail(entry.values.email, 'Hello')
  return entry.accept()
})
export const taken = formAction(enquiry, async ({ accept }) => accept({ redirectTo: '/' }))
export const helped = crombolo.formAction((entry) => finish(entry))
export const whole = interceptable(formAction(enquiry, (entry) => entry.accept()), { interceptIn: () => true })
export const refuses = formAction(enquiry, async (entry) => entry.refuse('No.'))
export const callback = (form) => site().entries.store(enquiry, form)
export const other = async (form) => { shop.accept(form); return cart.store(form) }
`,
    })
    const path = 'actions/enquiries.ts'
    const stores = { does: 'Store an entry', path }
    const one = { whole: false, operations: [stores], rule: 'default' as const }
    expect(read('send', path)).toEqual({ ...one, operations: [EMAIL, stores] })
    expect(read('taken', path)).toEqual(one)
    expect(read('helped', path)).toEqual({
      ...one,
      operations: [{ ...stores, path: 'lib/finish.ts' }],
    })
    expect(read('whole', path)).toEqual({ ...one, whole: true, rule: 'own', rulePath: path })
    expect(read('callback', path)).toEqual(one)
    expect(read('refuses', path)).toEqual(NONE)
    expect(read('other', path)).toEqual(NONE)
  })

  test('an e-mail it sends and a post to an address, through site() and nothing else’s', () => {
    const read = reading({
      'lib/told.ts': `import { site } from '@crombolo/crombolo/server'
export const tell = (entry) => site().http.post('https://crm.test/', entry)`,
      'actions/enquiries.ts': `import { formAction, ok, site } from '@crombolo/crombolo/server'
import { resend } from 'resend'
import http from 'our-http'
import { tell } from '../lib/told.ts'

export const send = formAction(async (entry, { site }) => {
  await site().email.send({ to: 'a@shop.test', subject: 'Hello', entry })
  return ok()
})
export const told = async (form) => { await tell(form); return ok() }
export const apart = async (form, context) => {
  const { email } = context.site()
  await email.send({ to: 'a@shop.test', subject: 'Hello', body: 'Hello' })
}
export const others = async (form) => {
  await resend.email.send({}); await http.post('/x'); await client().http.post('/x')
}
`,
    })
    const path = 'actions/enquiries.ts'
    const mail = { does: 'Send an email', path }
    const one = { whole: false, operations: [mail], rule: 'default' as const }
    expect(read('send', path)).toEqual(one)
    expect(read('apart', path)).toEqual(one)
    expect(read('told', path)).toEqual({
      ...one,
      operations: [{ does: 'Post to an address', path: 'lib/told.ts' }],
    })
    expect(read('others', path)).toEqual(NONE)
  })

  test('an operation not described by a plain string is one, unnamed', () => {
    const read = reading({
      'actions/account.ts': `import { interceptable } from '@crombolo/crombolo/server'
const LABEL = 'Charge the card'
export const pay = async (form) => {
  await interceptable(LABEL, () => charge(), { whenIntercepted: () => 1 })
  await interceptable(\`Charge \${form.get('total')}\`, () => charge())
  await interceptable(\`Tell the "shop"\`, () => tell())
}
`,
    })
    const path = 'actions/account.ts'
    expect(read('pay')).toEqual({
      whole: false,
      operations: [
        { does: null, path },
        { does: null, path },
        { does: 'Tell the "shop"', path },
      ],
      rule: 'default',
    })
    expect(interceptedWords(read('pay'))).toEqual([
      'An operation',
      'An operation',
      'Tell the "shop"',
    ])
  })

  test('its own rule, given to the action or to an operation it reaches', () => {
    const read = reading({
      'lib/card.ts': `import { interceptable } from '@crombolo/crombolo/server'
const rule = ({ preview }: { preview: boolean }) => preview
const options = { interceptIn: rule }
export const charge = () => interceptable('Charge the card', () => 1, options)
`,
      'actions/account.ts': `import { interceptable } from '@crombolo/crombolo/server'
import { charge } from '../lib/card.ts'
export const pay = interceptable(async () => charge(), { interceptIn: ({ preview }) => preview })
export const again = async () => charge()
`,
    })
    const operations = [{ does: 'Charge the card', path: 'lib/card.ts' }]
    expect(read('pay')).toEqual({
      whole: true,
      operations,
      rule: 'own',
      rulePath: 'actions/account.ts',
    })
    expect(read('again')).toEqual({
      whole: false,
      operations,
      rule: 'own',
      rulePath: 'lib/card.ts',
    })
  })

  test('a function of that name from elsewhere, code that does not parse, and a circle of imports', () => {
    const read = reading({
      'lib/other.ts': `export const interceptable = (does, run) => run()`,
      'lib/a.ts': `import { b } from './b.ts'\nexport const a = () => b()\nexport * from './b.ts'`,
      'lib/b.ts': `import { a } from './a.ts'\nexport const b = () => a()\nexport * from './a.ts'`,
      'actions/account.ts': `import { interceptable } from '../lib/other.ts'
import { a, missing } from '../lib/a.ts'
export const one = async () => interceptable('No', () => 1)
export const round = async () => [a(), missing()]
`,
      'actions/broken.ts': 'export function (',
    })
    expect(read('one')).toEqual(NONE)
    expect(read('round')).toEqual(NONE)
    expect(read('any', 'actions/broken.ts')).toEqual(NONE)
  })
})

describe('the back office’s words for it', () => {
  const [account, plain] = actionModulesOf(
    new Map([
      ['lib/mail.ts', MAIL],
      [
        'actions/account.ts',
        `import { interceptable } from '@crombolo/crombolo/server'
import { sendMail } from '../lib/mail.ts'
export const register = interceptable(async () => sendMail('a', 'b'), { interceptIn: () => true })
export const say = async (form) => interceptable(String(form.get('x')), () => 1)
`,
      ],
      ['actions/plain.ts', 'export const add = async () => 1\n'],
      [
        'parts/join.tsx',
        `import * as account from '../actions/account.ts'
import { register } from '../actions/account.ts'
export default () => [<form action={account.register} />, <form action={register} />]
`,
      ],
    ]),
  )
  const [register, say] = account?.actions ?? []

  test('what is intercepted, by whose rule, and where each opens', () => {
    expect(interceptedOf(register)).toEqual([
      { says: 'Site and cart', ours: true },
      { says: 'Send an email', path: 'lib/mail.ts' },
    ])
    expect(interceptedOf(say)).toEqual([
      { says: 'An operation', path: 'actions/account.ts', ours: true },
    ])
    expect(interceptedOf(plain?.actions[0])).toEqual([])
    expect(ruleOf(register)).toEqual({ says: 'Its own', path: 'actions/account.ts' })
    expect(ruleOf(say)).toEqual({ says: 'Default', path: undefined })
    expect(ruleOf(plain?.actions[0])).toBeUndefined()
    expect(midLine('Site and cart')).toBe('site and cart')
    expect(codeHref('actions/account.ts')).toBe(
      'section/content/structure/actions?module=account.ts',
    )
    expect(codeHref('lib/mail.ts')).toContain('/partial-view/edit/%2Flib%2Fmail%25dot%25ts')
  })

  test('a file using an action twice is named once, and the tree knows which modules to mark', () => {
    expect(register?.usedBy).toHaveLength(2)
    expect(usersOf(register)).toHaveLength(1)
    const list = { modules: [account, plain], folders: [] }
    expect(actionsUnder(list).map((entry) => entry.intercepts)).toEqual([true, false])
  })
})
