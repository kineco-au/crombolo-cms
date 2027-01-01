/**
 * Story 735: server actions in workspaces end to end, through the real command line against a
 * site run with `crombolo start`, each step spawned, and visitors of its own posting its forms
 * with no script. An action changed with its form in a workspace, followed, merged, refused and
 * approved; what a developer wrapped performed on the live site and nowhere else, in an action,
 * a route, a page and a job; a visit's scratch store and the journey followed in it; a checkout,
 * an island and a used preview link off the live site; what each action has intercepted; and
 * last, on the same site started again, a rule of the site's own for where to intercept.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: `bun run test:integration` runs
 * it, and CI on both databases.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_CHECKOUT } from '@crombolo/commerce-sample'
import { LIVE_NOT_CHANGED } from '@crombolo/content'
import { ERROR_KINDS, OUTCOMES } from '../../packages/cli/src/errors.ts'
import { API } from './support/back-office.ts'
import { dropSiteDatabases } from './support/database.ts'
import { ADMIN_LOGIN, StartedSite } from './support/started-site.ts'
import { until, Visitor } from './support/visitor.ts'

const CARD = 'Intercepted, not performed'
const PLACE = '__place'
/** The Account page's heading, as the site begins or as the approvals' test changes it. */
const SIGN_IN_PAGE = /<h1>(?:A|Your a)ccount<\/h1>/
const PREVIEW_LINKS = '/crombolo/crombolo/api/preview-link'
const GIN = 'sample:variant:MUG-S'

const EDITOR = 'ed@example.com'
const LEE = 'lee@example.com'
const ADA = 'ada@example.test'
const PASSWORD = 'a-long-password-1'
const NEW_PASSWORD = 'another-password-2'

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    price: { type: textstring, name: 'Price' },
  },
})
`

const VIEW = `import type { PageProps } from '@crombolo/crombolo'
import { Island } from '@crombolo/crombolo'
import * as account from '../actions/account.ts'
import * as greeting from '../actions/greeting.ts'
import * as notes from '../actions/notes.ts'
import Counter from '../shared/counter.tsx'
import { countView } from '../lib/views.ts'

export default async function Page({ model, member }: PageProps) {
  if (model.text('title') === 'Counted') await countView()
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <p>{\`Price: \${model.text('price')}.\`}</p>
        <p>{\`Member: \${member ? member.name : 'nobody'}.\`}</p>
        <Counter start={2} fallback={<em>counting</em>} />
        <form action={notes.send}><input name="to" /></form>
        <form action={notes.later}><input name="to" /></form>
        <form action={notes.write}><input name="title" /></form>
        <form action={greeting.say}><button>Say</button></form>
        <form action={account.register}><input name="email" /></form>
        <form action={account.find}><input name="key" /></form>
        <form action={account.rename}><input name="name" /></form>
        <form action={account.subscribe}><button>Subscribe</button></form>
        <form action={account.reprice}><input name="price" /></form>
        <form action={account.list}><input name="name" /></form>
        <form action={account.point}><input name="member" /></form>
      </body>
    </html>
  )
}
`

const CART_VIEW = `import { cart } from '@crombolo/crombolo/server'
import * as shop from '../actions/shop.ts'

export default async function CommerceCart() {
  const current = await cart().read()
  return (
    <html lang="en">
      <body>
        <p>{\`Items: \${current?.quantity ?? 0}.\`}</p>
        {current ? <a id="checkout" href={current.checkoutUrl}>Check out</a> : null}
        <form action={shop.fill}><button>Fill</button></form>
      </body>
    </html>
  )
}
`

const COUNTER = `/** @jsxImportSource react */
'use client'
import { useState } from 'react'

export default function Counter({ start }: { start: number }) {
  const [count, setCount] = useState(start)
  return <button type="button" onClick={() => setCount(count + 1)}>{'mains-counter ' + count}</button>
}
`

/** Where what is really sent is written, and what the shop is asked: a file, as any process may. */
const lib = (sent: string) => ({
  'components/lib/mail.ts': `import { appendFileSync } from 'node:fs'
import { interceptable } from '@crombolo/crombolo/server'

/** The site's mail service, and Crombolo's own port to it. */
export const deliver = (to: string, subject: string) =>
  appendFileSync(${JSON.stringify(sent)}, JSON.stringify({ to, subject }) + '\\n')

export const sendMail = (to: string, subject: string) =>
  interceptable(
    'Send an email',
    async () => {
      deliver(to, subject)
      return 'sent'
    },
    { shows: \`To \${to}, \${subject}\`, whenIntercepted: () => 'intercepted' },
  )
`,
  'components/lib/views.ts': `import { interceptable } from '@crombolo/crombolo/server'
import { deliver } from './mail.ts'

export const countView = () =>
  interceptable('Count a view', async () => deliver('counter', 'A view'))
`,
})

const NOTES = (by: string) => `import { ok } from '@crombolo/crombolo/routes'
import { sendMail } from '../lib/mail.ts'

const by = '${by}'

export async function send(form: FormData, { preview, workspace }: any) {
  const sent = await sendMail(String(form.get('to') ?? ''), 'Welcome')
  return ok({ by, sent, preview, workspace: workspace ?? null })
}

export async function later(form: FormData, { site }: any) {
  return ok({ by, job: await site().jobs.enqueue('notes.later', { to: String(form.get('to')) }) })
}

/** Not wrapped: its page is the workspace's change, on a workspace's site. */
export async function write(form: FormData, { site }: any) {
  const title = String(form.get('title'))
  const { content } = site()
  const made = await content.create({
    parent: String(form.get('parent')),
    contentType: 'contentPage',
    name: title,
    values: { title },
  })
  if (!made.isOk()) return made
  return ok({ by, key: made.value.key })
}
`

const GREETING = (says: string) => `import { ok } from '@crombolo/crombolo/routes'

export async function say() {
  return ok({ says: '${says}' })
}
`

const ENQUIRY = `import { ok } from '@crombolo/crombolo/routes'
import { sendMail } from '../lib/mail.ts'

export async function ask(form: FormData, { workspace }: any) {
  const question = String(form.get('question'))
  return ok({ by: 'workspace', question, workspace, sent: await sendMail('desk@example.test', question) })
}
`

const ACCOUNT = `import { ok } from '@crombolo/crombolo/routes'
import { interceptable } from '@crombolo/crombolo/server'
import { sendMail } from '../lib/mail.ts'

const text = (form: FormData, name: string) => String(form.get(name) ?? '')

export const register = interceptable(async (form: FormData, { site }: any) => {
  const email = text(form, 'email')
  const made = await site().members.register({ email, name: 'Ada', password: text(form, 'password') })
  if (!made.isOk()) return made
  await sendMail(email, 'Welcome')
  return ok({ key: made.value.key })
})

export const find = interceptable(async (form: FormData, { site }: any) => {
  const found = await site().members.get(text(form, 'key'))
  return ok({ name: found.isOk() ? found.value.name : null })
})

/** Not wrapped: what it changes of a temporary member is changed in the store all the same. */
export async function rename(form: FormData, { site, member }: any) {
  const key = text(form, 'key') || (await member())?.key
  const saved = await site().members.update(key, { name: text(form, 'name') })
  return saved.isOk() ? ok({ key }) : saved
}

export const subscribe = interceptable(async (_form: FormData, { site, member }: any) => {
  const who = await member()
  const joined = await site().members.addToGroups(who.key, ['Subscribers'])
  return joined.isOk() ? ok({ key: who.key }) : joined
})

export const reprice = interceptable(async (form: FormData, { site }: any) => {
  const { content } = site()
  const changed = await content.update(text(form, 'key'), { values: { price: text(form, 'price') } })
  return changed.isOk() ? ok({ key: text(form, 'key') }) : changed
})

export const list = interceptable(async (form: FormData, { site }: any) => {
  const made = await site().content.create({
    parent: text(form, 'parent'),
    contentType: 'contentPage',
    name: text(form, 'name'),
    values: { title: text(form, 'name'), price: text(form, 'price') },
  })
  const live = made.isOk() ? await site().content.publish(made.value.key) : made
  return live.isOk() ? ok({ name: text(form, 'name') }) : live
})

/** Not wrapped: a real page pointed at a member. */
export async function point(form: FormData, { site }: any) {
  const said = await site().content.update(text(form, 'key'), {
    values: { price: \`umb://member/\${text(form, 'member').replaceAll('-', '')}\` },
  })
  return ok(said.isOk() ? { saved: true } : { refused: said.status, message: said.message })
}
`

const SHOP = `import { ok } from '@crombolo/crombolo/routes'
import { cart } from '@crombolo/crombolo/server'

export async function fill(_form: FormData, context: any) {
  const answer = await cart(context).add([{ variantId: '${GIN}', quantity: 2 }])
  return ok({ checkout: answer.ok ? answer.cart?.checkoutUrl : null })
}
`

const ENQUIRY_ROUTE = `import { ok, route } from '@crombolo/crombolo/routes'
import { sendMail } from '../lib/mail.ts'

export const enquiry = route('/api/enquiry', {
  POST: async () => ok({ sent: await sendMail('desk@example.test', 'An enquiry') }),
})
`

/** The site's config; `rule` is where it intercepts, or the default's without one. */
const config = (asked: string, rule = '') => `import { appendFileSync } from 'node:fs'
import { defineConfig } from '@crombolo/crombolo'
import { sampleCommerce } from '@crombolo/commerce-sample'
import { deliver, sendMail } from './components/lib/mail.ts'

const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

/** The sample shop, each thing asked of it written down. */
const shop = new Proxy(sampleCommerce(), {
  get(target, name) {
    const value = Reflect.get(target, name)
    if (typeof value !== 'function') return value
    return (...args: unknown[]) => {
      appendFileSync(${JSON.stringify(asked)}, String(name) + '\\n')
      return value.apply(target, args)
    }
  },
})

export default defineConfig({
  siteName: 'Harbour',
  workspacesHost: '{workspace}.preview.test',
  apiClient: CLIENT,
  content: { actAs: CLIENT.id },
  commerce: shop,
  email: {
    description: 'test',
    provider: 'custom',
    from: { name: 'Harbour', email: 'hello@harbour.example' },
    async send(message) {
      deliver(message.to[0]?.email ?? '', message.subject)
      return { ok: true, id: 'sent' }
    },
  },
  members: {
    resetPasswordPage: '/account',
    groups: { selfService: ['Subscribers'] },
    resetPasswordEmail: (member, link) => ({
      subject: 'Reset your password',
      html: \`<p>Hello \${member.name},</p><a href="\${link}">Reset your password</a>\`,
    }),
  },
  jobs: {
    notes: {
      later: async (input) => {
        await sendMail((input as { to: string }).to, 'A reminder')
      },
    },
  },
${rule ? `  interceptIn: ${rule},\n` : ''}})
`

interface Records {
  items: Array<{ kind: string; name: string; detail: string | null; state: string }>
  kinds: Array<{ kind: string; count: number }>
}
interface Diff {
  pages: Array<{ name: string }>
  files: Array<{ path: string }>
  actions: Array<{ path: string; change: string; actions: string[] }>
}
interface Sent {
  by: string
  sent: string
  preview: boolean
  workspace: string | null
}

let site: StartedSite
/** Home's, Cottage's and Club's keys. */
const pages = { home: '', cottage: '' }

const sentFile = () => join(site.dir, 'sent.jsonl')
const askedFile = () => join(site.dir, 'asked.txt')
const linesOf = (file: string) =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []
/** Every e-mail really sent, by who it is to. */
const sent = () => linesOf(sentFile()).map((line) => (JSON.parse(line) as { to: string }).to)
const intercepted = () => site.logged('crombolo.intercepted')
const mainFile = (path: string) => join(site.folder, 'components', path)

/** An address nobody else in the file sends to, so what is sent to it is this test's. */
let addresses = 0
const address = () => `tester-${++addresses}@example.test`

/** Each workspace opened, by its name. */
const keys = new Map<string, string>()
const open = async (name: string) => {
  const { key } = await site.json<{ key: string }>('workspace', 'open', name)
  keys.set(name, key)
  return key
}

const mail = (to: string, subject = 'Welcome') => ({
  does: 'Send an email',
  shows: `To ${to}, ${subject}`,
})

beforeAll(async () => {
  site = await StartedSite.make('actions-workspaces')
  site.write({
    'crombolo.config.ts': config(askedFile()),
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/content-types/commerceCart.tsx': CART_VIEW,
    'components/shared/counter.tsx': COUNTER,
    'components/routes/enquiry.ts': ENQUIRY_ROUTE,
    'components/actions/notes.ts': NOTES('main'),
    'components/actions/greeting.ts': GREETING('hello from main'),
    'components/actions/account.ts': ACCOUNT,
    'components/actions/shop.ts': SHOP,
    ...lib(sentFile()),
  })
  site.ok('types', 'sync')
  const page = (path: string, title: string, ...more: string[]) =>
    site.ok(
      ...['content', 'new', path, '--type', 'contentPage', '--set', `title=${title}`],
      ...more,
    )
  page('/Home', 'Welcome')
  page('/Home/Cottage', 'Cottage', '--set', 'price=100')
  page('/Home/Account', 'Account')
  page('/Home/Club', 'Club')
  page('/Home/Counted', 'Counted')
  site.ok('content', 'new', '/Cart', '--type', 'commerceCart')
  site.ok('members', 'groups', 'new', 'Subscribers')
  site.ok(
    ...['content', 'access', 'set', '/Home/Club', '--group', 'Subscribers'],
    ...['--login-page', '/Home/Account', '--no-access-page', '/Home/Account'],
  )
  await site.start()
  const key = async (path: string) =>
    (await site.json<{ key: string }>('content', 'show', path)).key
  pages.home = await key('/Home')
  pages.cottage = await key('/Home/Cottage')
  await site.done(
    ...['users', 'groups', 'new', 'legal', '--name', 'Legal'],
    ...['site', 'pages'].flatMap((s) => ['--section', s]),
    ...['--permission', 'pages:read', '--language', 'all', '--start-at', 'root'],
  )
  await site.person(EDITOR, 'editor')
  await site.person(LEE, 'legal')
  site.as(ADMIN_LOGIN)
}, 600_000)

afterAll(async () => {
  await site?.stop()
  await dropSiteDatabases()
})

describe('an action changed in a workspace, end to end (stories 722 to 724)', () => {
  test('changed with its form: the workspace runs its own, the live site Main’s', async () => {
    const spring = await open('Spring sale')
    await site.done('components', 'new', 'actions/enquiry', '--workspace', 'Spring sale')
    await site.save('/actions/enquiry.ts', ENQUIRY, spring)
    await site.save('/actions/notes.ts', NOTES('workspace'), spring)
    const form = `<form action={enquiry.ask}><input name="question" /></form>`
    await site.save(
      '/content-types/contentPage.tsx',
      VIEW.replace(
        'import * as notes',
        "import * as enquiry from '../actions/enquiry.ts'\n$&",
      ).replace('      </body>', `        ${form}\n      </body>`),
      spring,
    )

    const listed = await site.json<Diff>('workspace', 'diff', 'Spring sale')
    expect(listed.actions).toEqual([
      { path: 'components/actions/enquiry.ts', change: 'new', actions: ['enquiry.ask'] },
      {
        path: 'components/actions/notes.ts',
        change: 'changed',
        actions: ['notes.later', 'notes.send', 'notes.write'],
      },
    ])
    expect(listed.files.map((f) => f.path)).toContain('components/content-types/contentPage.tsx')
    const said = await site.done('workspace', 'diff', 'Spring sale')
    expect(said).toMatch(/action {2}new {5}components\/actions\/enquiry\.ts {2}enquiry\.ask/)
    expect(said).toMatch(/action {2}changed components\/actions\/notes\.ts/)

    const tester = await site.onSite('Spring sale')
    const asked = await tester.act('/cottage', 'enquiry.ask', { question: 'Is it let?' })
    expect(asked.value).toEqual({
      by: 'workspace',
      question: 'Is it let?',
      workspace: 'Spring sale',
      sent: 'intercepted',
    })
    const theirs = await tester.act<Sent>('/cottage', 'notes.send', { to: address() })
    expect(theirs.value).toMatchObject({ by: 'workspace', workspace: 'Spring sale' })

    const visitor = site.visitor()
    expect(await visitor.text('/cottage')).not.toContain('enquiry.ask')
    const mains = await visitor.act<Sent>('/cottage', 'notes.send', { to: address() })
    expect(mains.value).toMatchObject({ by: 'main', preview: false, workspace: null })
    expect((await visitor.send('enquiry.ask', { question: 'x' })).status).toBe(404)
    expect(readFileSync(mainFile('actions/notes.ts'), 'utf8')).toBe(NOTES('main'))
    expect(existsSync(mainFile('actions/enquiry.ts'))).toBe(false)
  }, 300_000)

  test('following Main: one it did not change is Main’s; one both did is marked, brought in or named', async () => {
    const tester = await site.onSite('Spring sale')
    const says = async () => (await tester.act('/', 'greeting.say')).value.says
    expect(await says()).toBe('hello from main')
    await site.save('/actions/greeting.ts', GREETING('good morning'))
    // Followed as it is next worked in: here, its Actions row read (stories 558, 722).
    const row = await site.call(
      'GET',
      '/crombolo/crombolo/api/actions',
      undefined,
      keys.get('Spring sale'),
    )
    expect(row.status, await row.clone().text()).toBe(200)
    expect(await says()).toBe('good morning')

    // Main changes a line of notes.ts the workspace did not.
    const reworded = (by: string, subject: string) => NOTES(by).replace("'Welcome'", `'${subject}'`)
    await site.save('/actions/notes.ts', reworded('main', 'Welcome aboard'))
    const status = () =>
      site.json<{ changedInMain: Array<{ kind: string; item: string }> }>(
        'workspace',
        'status',
        'Spring sale',
      )
    expect((await status()).changedInMain).toMatchObject([
      { kind: 'file', item: 'components/actions/notes.ts' },
    ])
    expect(await site.done('workspace', 'status', 'Spring sale')).toContain('Changed in Main')
    const bring = ['workspace', 'update', 'Spring sale', 'components/actions/notes.ts']
    expect(await site.done(...bring)).toContain("brought Main's changes into")
    expect((await status()).changedInMain).toEqual([])
    const to = address()
    const now = await tester.act<Sent>('/', 'notes.send', { to })
    expect(now.value.by).toBe('workspace')
    expect(now.intercepted).toEqual([mail(to, 'Welcome aboard')])

    // And the same line in both.
    await site.save(
      '/actions/notes.ts',
      reworded('workspace', 'Welcome to the sale'),
      keys.get('Spring sale'),
    )
    await site.save('/actions/notes.ts', reworded('main', 'Welcome back'))
    const clash = await site.refused(ERROR_KINDS.conflict.exitCode, ...bring)
    expect(clash).toContain('Main and this workspace both changed')
    expect(clash).toContain('notes.ts')
    expect(await site.done(...bring, '--keep', 'mine')).toContain("brought Main's changes into")
  }, 300_000)

  test('merged: its actions first, refused without Code, then run by the live site', async () => {
    const dry = await site.done('workspace', 'publish', 'Spring sale', '--dry-run')
    const lines = dry.split('\n').filter((line) => line.trim())
    expect(lines[1]).toMatch(/action {2}new {5}components\/actions\/enquiry\.ts/)
    expect(lines[2]).toMatch(/action {2}changed components\/actions\/notes\.ts/)
    expect(dry).toContain('it would be published')

    await site.done('workspace', 'share', 'Spring sale', EDITOR)
    site.as(EDITOR)
    const refused = await site.run('workspace', 'publish', 'Spring sale', '--yes')
    site.as(ADMIN_LOGIN)
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).toContain(
      'You may not change the site’s templates, actions, routes, middleware, stylesheets, scripts or public files.',
    )
    expect(existsSync(mainFile('actions/enquiry.ts'))).toBe(false)

    expect(await site.done('workspace', 'publish', 'Spring sale', '--yes')).toContain('published')
    expect(readFileSync(mainFile('actions/enquiry.ts'), 'utf8')).toBe(ENQUIRY)
    const visitor = site.visitor()
    await until('the live site draws the merged form', async () =>
      (await visitor.text('/cottage')).includes('enquiry.ask'),
    )
    const to = address()
    const posted = await visitor.act<Sent>('/cottage', 'notes.send', { to })
    expect(posted.value).toMatchObject({ by: 'workspace', sent: 'sent', workspace: null })
    expect(sent()).toContain(to)
  }, 300_000)

  test('a merge that would not load is refused, naming both files, and nothing is written', async () => {
    const key = await open('No greeting')
    const gone = await site.call(
      'DELETE',
      `${API}/partial-view/${encodeURIComponent('/actions/greeting.ts')}`,
      undefined,
      key,
    )
    expect(gone.status, await gone.clone().text()).toBe(200)
    const before = readFileSync(mainFile('actions/greeting.ts'), 'utf8')
    const refused = await site.refused(
      OUTCOMES.conflicts_found.code,
      ...['workspace', 'publish', 'No greeting', '--yes', '--accept-lossy', 'file-removed'],
    )
    expect(refused).toContain(
      'components/content-types/contentPage.tsx: imports components/actions/greeting.ts, which publishing it removes.',
    )
    expect(readFileSync(mainFile('actions/greeting.ts'), 'utf8')).toBe(before)
    expect((await site.visitor().act('/', 'greeting.say')).value.says).toBe('good morning')
    await site.done('workspace', 'discard', 'No greeting', '--yes')
  }, 300_000)

  test('approval: asked where a workflow covers types and code, and not where it covers pages', async () => {
    const greet = async (says: string) =>
      until(`the live site says ${says}`, async () =>
        ((await site.visitor().act('/', 'greeting.say')).value.says as string).includes(says),
      )
    await site.done(
      ...['workflows', 'new', 'codeReview', '--name', 'Code review'],
      ...['--kind', 'types', '--approver', 'legal'],
    )
    await site.save('/actions/greeting.ts', GREETING('approved'), await open('Reviewed'))
    const unsent = await site.run('workspace', 'publish', 'Reviewed', '--yes')
    expect(unsent.code).not.toBe(0)
    expect(unsent.out + unsent.err).toContain(
      'A workflow covers this workspace: send it for approval.',
    )
    // Two commands ran beside the site since anyone asked it for a page, the first changing its
    // files: it still has the templates it was serving.
    expect((await site.visitor().fetch('/')).status).toBe(200)
    const waiting = await site.json<{ workflows: Array<{ workflow: { alias: string } }> }>(
      ...['workspace', 'send', 'Reviewed'],
    )
    expect(waiting.workflows.map((w) => w.workflow.alias)).toEqual(['codeReview'])
    site.as(LEE)
    expect(await site.done('approvals', 'show', 'Reviewed')).toContain('greeting.ts')
    expect(await site.done('approvals', 'approve', 'Reviewed')).toContain('approved and published')
    site.as(ADMIN_LOGIN)
    await greet('approved')
    await site.done('workflows', 'remove', 'codeReview')

    await site.done(
      ...['workflows', 'new', 'pageReview', '--name', 'Page review'],
      ...['--content-type', 'contentPage', '--approver', 'legal'],
    )
    await site.save('/actions/greeting.ts', GREETING('carried'), await open('Alone'))
    expect(await site.done('workspace', 'publish', 'Alone', '--yes')).toContain('published')
    await greet('carried')
    // Beside a page the workflow covers, it rides along with it.
    await site.save('/actions/greeting.ts', GREETING('beside'), await open('Beside'))
    await site.done(
      ...['content', 'update', '/Home/Account', '--set', 'title=Your account'],
      ...['--workspace', 'Beside'],
    )
    const sentWith = await site.json<{ workflows: Array<{ workflow: { alias: string } }> }>(
      ...['workspace', 'send', 'Beside'],
    )
    expect(sentWith.workflows.map((w) => w.workflow.alias)).toEqual(['pageReview'])
    site.as(LEE)
    expect(await site.done('approvals', 'approve', 'Beside')).toContain('approved and published')
    site.as(ADMIN_LOGIN)
    await greet('beside')
    await site.serves('/account', 'Your account')
    await site.done('workflows', 'remove', 'pageReview')
  }, 600_000)

  test('a draft action’s page is the workspace’s change, taken away by undo', async () => {
    const key = await open('Pages')
    await site.save('/actions/notes.ts', NOTES('pages'), key)
    const tester = await site.onSite('Pages')
    const made = await tester.act<{ by: string; key: string }>('/', 'notes.write', {
      parent: pages.home,
      title: 'Barn',
    })
    expect(made.value.by).toBe('pages')
    expect(made.intercepted).toBeUndefined()
    const named = async () =>
      (await site.json<Diff>('workspace', 'diff', 'Pages')).pages.map((p) => p.name)
    expect(await named()).toContain('Barn')
    expect(await tester.text('/barn')).toContain('<h1>Barn</h1>')
    expect((await site.visitor().fetch('/barn')).status).toBe(404)
    await site.refused(ERROR_KINDS.not_found.exitCode, 'content', 'show', '/Home/Barn')

    await site.done('workspace', 'undo', 'Pages', made.value.key)
    expect(await named()).not.toContain('Barn')
    expect((await tester.fetch('/barn')).status).toBe(404)
  }, 300_000)

  test('the signed field: forged, another workspace’s, or a discarded one’s never runs Main’s', async () => {
    const other = await open('Summer')
    const pagesSite = await site.onSite('Pages')
    const to = address()
    const fields: Record<string, string> = {
      ...(await pagesSite.drawn('/', 'notes.send')),
      to,
    }
    const refusal = async (posted: Response) => {
      const text = await posted.text()
      expect(text).not.toContain('"by"')
      return [posted.status, (JSON.parse(text) as { detail: string }).detail]
    }
    const place = fields[PLACE] as string
    const forged = { ...fields, [PLACE]: `${place.split('.')[0]}.0000` }
    expect(await refusal(await pagesSite.send('notes.send', forged))).toEqual([
      403,
      'This form could not be checked. Load the page again and send it again.',
    ])
    const { [PLACE]: _, ...unsigned } = fields
    expect(await refusal(await pagesSite.send('notes.send', unsigned))).toEqual([
      403,
      'This form was not drawn by this site. Load the page again and send it again.',
    ])
    const stranger = [404, 'There is no such workspace, or it is not yours to see.']
    const summer = await site.onSite('Summer')
    expect(await refusal(await summer.send('notes.send', fields))).toEqual(stranger)
    expect(await refusal(await site.visitor().send('notes.send', fields))).toEqual(stranger)

    const summers = { ...(await summer.drawn('/', 'notes.send')), to }
    await site.done('workspace', 'discard', other, '--yes')
    const gone = await summer.send('notes.send', summers)
    expect(gone.status).toBe(404)
    expect(await gone.text()).not.toContain('"by"')
    expect(await refusal(await site.visitor().send('notes.send', summers))).toEqual(stranger)
    expect(sent()).not.toContain(to)
  }, 300_000)
})

describe('what a developer wrapped, off the live site (stories 725, 726, 733, 734)', () => {
  // Main as it began, whatever the tests above left in it.
  beforeAll(async () => {
    await site.save('/actions/notes.ts', NOTES('main'))
    await site.save('/content-types/contentPage.tsx', VIEW)
    await until('the live site takes both', async () => {
      const page = await site.visitor().text('/')
      if (page.includes('enquiry.ask')) return false
      return (await site.visitor().act('/', 'notes.send', { to: address() })).value.by === 'main'
    })
  })

  /** Posts the site's sign-in form as Ada, answering whether it let them in. */
  const signIn = async (by: Visitor, password: string) => {
    const form = { username: ADA, password, returnUrl: '/cottage' }
    return !(await by.member('login', form)).includes('memberLoginFailed')
  }

  /** The log's lines of what was intercepted while `work` ran. */
  async function loggedBy(work: () => Promise<unknown>) {
    const before = intercepted().length
    await work()
    return intercepted().slice(before)
  }

  test('an e-mail is sent on the live site alone, listed to its poster and logged once', async () => {
    await open('Mail')
    const tester = await site.onSite('Mail')
    const places = [
      { by: tester, page: '/cottage', place: 'the workspace "Mail"' },
      {
        by: await site.previewing(pages.cottage),
        page: `/${pages.cottage}`,
        place: "Main's preview",
      },
    ]
    for (const { by, page, place } of places) {
      const to = address()
      let html = ''
      const lines = await loggedBy(async () => {
        html = await by.submit(page, 'notes.send', { to })
      })
      expect(html, place).toContain(CARD)
      expect(html).toContain('Send an email')
      expect(html).toContain(`To ${to}, Welcome<`)
      expect(await by.text(page)).not.toContain(CARD)
      expect(lines).toHaveLength(1)
      expect(lines[0]).toMatchObject({
        does: 'Send an email',
        place,
        from: 'the action notes.send',
      })
      expect(lines[0]?.['@l']).toBeUndefined()
      expect(JSON.stringify(lines)).not.toContain(to)
      expect(sent()).not.toContain(to)
    }
    const inPreview = await site.previewing(pages.cottage, keys.get('Mail'))
    const to = address()
    const answered = await inPreview.act<Sent>(`/${pages.cottage}`, 'notes.send', { to })
    expect(answered.value).toMatchObject({ sent: 'intercepted', preview: true, workspace: 'Mail' })
    expect(answered.intercepted).toEqual([mail(to)])
    expect(intercepted().at(-1)).toMatchObject({ place: 'the preview of the workspace "Mail"' })
    expect(sent()).not.toContain(to)

    const visitor = site.visitor()
    const real = address()
    let page = ''
    const lines = await loggedBy(async () => {
      page = await visitor.submit('/cottage', 'notes.send', { to: real })
    })
    expect(page).not.toContain(CARD)
    expect(lines).toEqual([])
    expect(sent().filter((who) => who === real)).toHaveLength(1)
  }, 300_000)

  test('the same helper from a route handler, and one wrapped in a page, are intercepted there too', async () => {
    const tester = await site.onSite('Mail')
    const enquire = async (by: Visitor) => {
      const answer = await by.fetch('/api/enquiry', {
        method: 'POST',
        headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
      })
      expect(answer.status, await answer.clone().text()).toBe(200)
      return JSON.stringify(await answer.json())
    }
    const before = sent().length
    expect(await enquire(tester)).toContain('intercepted')
    expect(intercepted().at(-1)).toMatchObject({
      place: 'the workspace "Mail"',
      from: 'the route POST /api/enquiry',
    })
    const counted = await tester.fetch('/counted')
    expect(counted.headers.get('cache-control')).toContain('no-store')
    expect(await counted.text()).toContain('Count a view')
    expect(intercepted().at(-1)).toMatchObject({ from: 'the page /counted' })
    expect(sent()).toHaveLength(before)

    expect(await enquire(site.visitor())).not.toContain('intercepted')
    expect(await site.visitor().text('/counted')).not.toContain(CARD)
    expect(sent().slice(before)).toEqual(['desk@example.test', 'counter'])
  }, 120_000)

  test('a job takes the place of the post that queued it', async () => {
    const tester = await site.onSite('Mail')
    const [off, on] = [address(), address()]
    const jobs = () => intercepted().filter((line) => line.from === 'the job notes.later')
    const before = jobs().length
    await tester.act('/', 'notes.later', { to: off })
    await until('the workspace’s job runs', () => jobs().length > before)
    expect(jobs().at(-1)).toMatchObject({
      does: 'Send an email',
      place: 'the workspace "Mail"',
    })
    await site.visitor().act('/', 'notes.later', { to: on })
    await until('the live site’s job runs', () => sent().includes(on))
    expect(sent()).not.toContain(off)
    expect(jobs()).toHaveLength(before + 1)
  }, 180_000)

  test('a wrapped action’s writes are its visit’s: read, drawn, listed, cleared, and gone with the merge', async () => {
    const key = await open('Aside')
    await site.save('/actions/greeting.ts', GREETING('aside'), key)
    const [tester, other] = [await site.onSite('Aside'), await site.onSite('Aside')]
    const made = await tester.act<{ key: string }>('/', 'account.register', {
      email: ADA,
      password: PASSWORD,
    })
    expect(made.intercepted).toEqual([{ does: 'Register a member', shows: ADA }, mail(ADA)])
    const member = { key: made.value.key }
    // A member reads their own record alone, a temporary one's as a real one's.
    expect(await signIn(tester, PASSWORD)).toBe(true)
    expect((await tester.act('/', 'account.find', member)).value).toEqual({ name: 'Ada' })
    expect(await signIn(other, PASSWORD)).toBe(false)
    expect((await other.act('/', 'account.find', member)).value).toEqual({ name: null })
    expect(await site.done('members', 'list')).not.toContain(ADA)

    const listed = await tester.act('/cottage', 'account.reprice', {
      key: pages.cottage,
      price: '80',
    })
    expect(listed.intercepted?.map((i) => i.does)).toContain('Change a page')
    expect(await tester.text('/cottage')).toContain('Price: 80.')
    expect(await other.text('/cottage')).toContain('Price: 100.')
    expect(await site.visitor().text('/cottage')).toContain('Price: 100.')

    // Seen from the command line, by kind; another person's own list has none of it.
    const all = await site.json<Records>('workspace', 'records', 'Aside')
    expect(all.items.map((r) => [r.kind, r.name, r.state])).toEqual([
      ['member', 'Ada', 'made'],
      ['page', 'Cottage', 'changed'],
    ])
    expect(await site.done('workspace', 'records', 'Aside', '--kind', 'member')).toMatch(
      /member\s+Ada\s+ada@example\.test\s+new/,
    )
    const ofPages = await site.json<Records>('workspace', 'records', 'Aside', '--kind', 'page')
    expect(ofPages.items.map((r) => r.name)).toEqual(['Cottage'])
    await site.done('workspace', 'share', 'Aside', EDITOR)
    site.as(EDITOR)
    expect(await site.done('workspace', 'records', 'Aside')).toContain('no temporary records')
    site.as(ADMIN_LOGIN)

    expect(await site.done('workspace', 'records', 'Aside', '--clear')).toContain(
      'cleared 2 temporary records',
    )
    expect(await tester.text('/cottage')).toContain('Price: 100.')
    expect((await tester.act('/', 'account.find', member)).value).toEqual({ name: null })
    // None of it was ever the workspace's change, and its merge carries none.
    await tester.act('/', 'account.register', { email: ADA, password: PASSWORD })
    await tester.act('/cottage', 'account.reprice', { key: pages.cottage, price: '70' })
    expect((await site.json<Diff>('workspace', 'diff', 'Aside')).pages).toEqual([])
    await site.done('workspace', 'publish', 'Aside', '--yes')
    await until('the merged action answers', async () =>
      ((await site.visitor().act('/', 'greeting.say')).value.says as string).includes('aside'),
    )
    expect(await site.visitor().text('/cottage')).toContain('Price: 100.')
    expect(await site.done('members', 'list')).not.toContain(ADA)
  }, 300_000)

  test('a journey: register, reset by the e-mail not sent, sign in, and a members-only page', async () => {
    await open('Journey')
    const tester = await site.onSite('Journey')
    const { host } = tester
    const before = sent().length
    const made = await tester.act<{ key: string }>('/account', 'account.register', {
      email: ADA,
      password: PASSWORD,
    })
    const asked = await tester.member('forgot-password', { email: ADA, returnUrl: '/account' })
    const card = await tester.text(asked)
    expect(card).toContain(`To ${ADA}, Reset your password`)
    const id = /\/crombolo\/scratch\/emails\/([0-9a-f-]{36})/.exec(card)?.[1]
    const email = await tester.text(`/crombolo/scratch/emails/${id}`)
    expect(email).toContain('Hello Ada,')
    const link = new URL(/href="([^"]+)"/.exec(email)?.[1] ?? '')
    expect([link.hostname, link.pathname]).toEqual([new URL(`http://${host}`).hostname, '/account'])
    const token = link.searchParams.get('token') as string
    expect(await tester.member('reset-password', { token, password: NEW_PASSWORD })).toContain(
      'memberPasswordReset=1',
    )

    expect(await signIn(tester, PASSWORD)).toBe(false)
    expect(await signIn(tester, NEW_PASSWORD)).toBe(true)
    expect(await tester.text('/cottage')).toContain('Member: Ada.')
    expect(await tester.text('/club')).toMatch(SIGN_IN_PAGE)
    await tester.act('/cottage', 'account.subscribe')
    expect(await tester.text('/club')).toContain('<h1>Club</h1>')

    // Not wrapped, and changed in the store all the same.
    const renamed = await tester.act('/cottage', 'account.rename', { name: 'Ada Lovelace' })
    expect(renamed.intercepted).toEqual([{ does: 'Change a member', shows: ADA }])
    expect(await tester.text('/cottage')).toContain('Member: Ada Lovelace.')
    const pointed = await tester.act('/cottage', 'account.point', {
      key: pages.cottage,
      member: made.value.key,
    })
    expect(pointed.value).toEqual({
      refused: 422,
      message: "Ada Lovelace is a temporary record and can't be saved outside this preview.",
    })

    for (const elsewhere of [await site.onSite('Journey'), site.visitor()]) {
      expect(await signIn(elsewhere, NEW_PASSWORD)).toBe(false)
      expect(await elsewhere.text('/club')).toMatch(SIGN_IN_PAGE)
    }
    expect(sent()).toHaveLength(before)
    expect(await site.done('members', 'list')).not.toContain(ADA)
  }, 300_000)
})

describe('the rest of the site, off the live site (stories 738, 755, 757)', () => {
  test('a checkout makes a temporary order, and the shop is asked to place nothing (738)', async () => {
    const tester = await site.onSite('Journey')
    const filled = await tester.act<{ checkout: string }>('/cart', 'shop.fill')
    const checkout = new URL(filled.value.checkout)
    expect([checkout.host, checkout.pathname]).toEqual([tester.host, '/crombolo/scratch/checkout'])
    expect(await tester.text('/cart')).toContain('Items: 2.')
    const before = linesOf(askedFile()).length
    const followed = await tester.fetch(checkout.pathname + checkout.search, {
      headers: { 'sec-fetch-mode': 'navigate' },
    })
    expect(followed.status, await followed.clone().text()).toBe(303)
    // The shop is asked what the cart holds, and nothing else.
    expect(linesOf(askedFile()).slice(before)).toEqual(['cart'])
    const order = await tester.text(followed.headers.get('location') as string)
    expect(order).toContain('Temporary order')
    expect(order).toContain('Nothing was paid and the shop was not told.')
    expect(order).toContain('Place an order')
    expect(await tester.text('/cart')).toContain('Items: 0.')
    const orders = await site.json<Records>('workspace', 'records', 'Journey', '--kind', 'order')
    expect(orders.items).toHaveLength(1)
    expect(orders.items[0]?.name).toStartWith('2 items, ')

    const real = await site.visitor().act<{ checkout: string }>('/cart', 'shop.fill')
    expect(real.value.checkout).toStartWith(SAMPLE_CHECKOUT)
  }, 180_000)

  test('a workspace’s islands are its own, answered inside its site and nowhere else (755)', async () => {
    const key = await open('Islands')
    await site.save('/shared/counter.tsx', COUNTER.replace('mains-counter', 'sale-counter'), key)
    const tester = await site.onSite('Islands')
    const manifestOn = async (by: Visitor) => {
      const html = await by.text('/cottage')
      expect(html).toContain('<em>counting</em>')
      return /<meta name="crombolo-islands" content="([^"]+)"/.exec(html)?.[1] as string
    }
    const codeOf = async (by: Visitor, manifest: string) => {
      const answered = await by.fetch(manifest)
      expect(answered.status, manifest).toBe(200)
      const { modules } = (await answered.json()) as { modules: Record<string, string> }
      const file = modules['shared/counter.tsx'] as string
      const code = await by.fetch(file)
      expect(code.status, file).toBe(200)
      return { file, code: await code.text() }
    }
    const visitor = site.visitor()
    const [theirs, mains] = [await manifestOn(tester), await manifestOn(visitor)]
    const own = await codeOf(tester, theirs)
    expect(own.code).toContain('sale-counter')
    expect((await codeOf(visitor, mains)).code).toContain('mains-counter')
    const other = await site.onSite('Journey')
    const stranger = new Visitor(site.origin, tester.host)
    for (const outside of [visitor, other, stranger])
      for (const file of [theirs, own.file]) {
        const answered = await outside.fetch(file)
        expect(answered.status, `${outside.host}${file}`).toBe(404)
        expect(await answered.text()).not.toContain('sale-counter')
      }
  }, 180_000)

  test('a used preview link intercepts across Main until its holder leaves (757)', async () => {
    const asked = await site.call('POST', PREVIEW_LINKS, { document: pages.cottage })
    expect(asked.status, await asked.clone().text()).toBe(200)
    const link = new URL(((await asked.json()) as { url: string }).url)
    const holder = site.visitor()
    const used = await holder.fetch(link.pathname + link.search)
    expect(used.status).toBe(303)
    const [first, second] = [address(), address()]
    for (const page of [used.headers.get('location') as string, '/account', '/'])
      expect(await holder.text(page), page).toContain('Exit preview')
    // A page beside the one it was made for.
    const card = await holder.submit('/account', 'notes.send', { to: first })
    expect(card).toContain(CARD)
    expect(card).toContain(`To ${first}, Welcome`)
    const shed = { parent: pages.home, name: 'Shed', price: '60' }
    const listed = await holder.act('/cottage', 'account.list', shed)
    expect(listed.intercepted?.length).toBeGreaterThan(0)
    expect(await holder.text('/shed')).toContain('Price: 60.')
    expect((await site.visitor().fetch('/shed')).status).toBe(404)
    // One that is live is refused as on the live site (story 1119).
    const fields = { key: pages.cottage, price: '60' }
    const drawn = await holder.drawn('/cottage', 'account.reprice')
    const refused = await holder.send('account.reprice', { ...drawn, ...fields })
    expect([refused.status, await refused.json()]).toMatchObject([
      400,
      { message: LIVE_NOT_CHANGED },
    ])
    expect(await holder.text('/cottage')).toContain('Price: 100.')
    expect(await site.visitor().text('/cottage')).not.toContain('Exit preview')

    const page =
      /action="\/crombolo\/preview\/exit"><input type="hidden" name="page" value="([^"]*)"/
    const left = await holder.fetch('/crombolo/preview/exit', {
      method: 'POST',
      body: new URLSearchParams({
        page: page.exec(await holder.text('/cottage'))?.[1] ?? 'no label',
      }),
      headers: { 'sec-fetch-site': 'same-origin' },
    })
    expect([left.status, left.headers.get('location')]).toEqual([303, '/cottage'])
    expect(await holder.text('/cottage')).not.toContain('Exit preview')
    expect((await holder.fetch('/shed')).status).toBe(404)
    expect(await holder.submit('/cottage', 'notes.send', { to: second })).not.toContain(CARD)
    expect(sent()).toContain(second)
    expect(sent()).not.toContain(first)
  }, 180_000)
})

describe('seen and tried from the command line (story 728)', () => {
  test('components list --actions names what each intercepts, and whose rule says where', async () => {
    const said = await site.done('components', 'list', '--actions')
    expect(said).toMatch(/ACTION\s+USED BY\s+INTERCEPTED\s+RULE/)
    expect(said).toMatch(/account\.register\s+Page\s+Site and cart, Send an email\s+Default/)
    expect(said).toMatch(/account\.rename\s+Page\s+Nothing/)
    const { items } = JSON.parse(await site.done('components', 'list', '--actions', '--json')) as {
      items: Array<{ actions: string[]; intercepted: string[]; rule: string | null }>
    }
    expect(items.find((i) => i.actions[0] === 'notes.send')).toMatchObject({
      intercepted: ['Send an email'],
      rule: 'default',
    })
  }, 60_000)

  test('components intercept prints it and sends nothing; --scratch carries the next step', async () => {
    const attempt = (...args: string[]) => site.done('components', 'intercept', ...args)
    const step = ['--scratch', 'visit.json']
    const before = sent().length
    const first = await attempt('account.register', `email=${ADA}`, `password=${PASSWORD}`, ...step)
    expect(first).toMatch(/Register a member\s+ada@example\.test/)
    expect(first).toMatch(/Send an email\s+To ada@example\.test, Welcome/)
    expect(first).toContain('Nothing intercepted is stored or sent.')
    const taken = await attempt('account.register', `email=${ADA}`, ...step)
    expect(taken).toContain('Refused 422')
    expect(taken).toContain('Another member has that e-mail address.')
    const { records } = JSON.parse(readFileSync(join(site.folder, 'visit.json'), 'utf8')) as {
      records: Array<{ key: string }>
    }
    const found = await attempt(
      'account.find',
      `key=${records[0]?.key}`,
      ...step,
      '--member',
      ADA,
      '-o',
      'json',
    )
    expect(JSON.parse(found).result).toEqual({ ok: true, value: { name: 'Ada' } })
    expect(
      await site.refused(ERROR_KINDS.refused.exitCode, 'components', 'intercept', 'greeting.say'),
    ).toContain('greeting.say has nothing intercepted: it would run for real.')
    expect(sent()).toHaveLength(before)
    expect(await site.done('members', 'list')).not.toContain(ADA)
  }, 180_000)
})

/** The easy mistake: true on the live site too, where there is no workspace. */
describe('a rule of the site’s own (story 727)', () => {
  const WARNED = 'interceptIn in crombolo.config.ts would intercept on the live site'

  test('sends from UAT and from nowhere else, and is warned of where it stops the live site', async () => {
    expect(await site.done('status')).not.toContain('would intercept')
    await open('UAT')
    site.write({
      'crombolo.config.ts': config(askedFile(), "({ workspace }) => workspace !== 'UAT'"),
    })
    await site.halt()
    await site.start({ CROMBOLO_LOG_TO_CONSOLE: 'true' })
    await until('the start warns of it', () => site.printed.includes(WARNED))
    const status = await site.json<{
      interceptOnLive: { config: boolean; actions: string[] }
      warnings: string[]
    }>('status')
    expect(status.interceptOnLive.config).toBe(true)
    expect(status.warnings.join('\n')).toContain(WARNED)
    expect(await site.done('status')).toContain(WARNED)

    const [uat, elsewhere, visitor] = [
      await site.onSite('UAT'),
      await site.onSite('Mail'),
      site.visitor(),
    ]
    const [real, held, stopped] = [address(), address(), address()]
    const fromUat = await uat.act<Sent>('/', 'notes.send', { to: real })
    expect(fromUat.value).toMatchObject({ sent: 'sent', workspace: 'UAT' })
    expect(fromUat.intercepted).toBeUndefined()
    expect((await elsewhere.act<Sent>('/', 'notes.send', { to: held })).value.sent).toBe(
      'intercepted',
    )

    const before = intercepted().length
    const page = await visitor.submit('/cottage', 'notes.send', { to: stopped })
    expect(page).not.toContain(CARD)
    const [line, ...more] = intercepted().slice(before)
    expect(more).toEqual([])
    expect(line).toMatchObject({
      '@l': 'Warning',
      does: 'Send an email',
      from: 'the action notes.send',
    })
    expect(JSON.stringify(line)).not.toContain(stopped)
    expect(sent()).toContain(real)
    for (const kept of [held, stopped]) expect(sent()).not.toContain(kept)
  }, 300_000)
})
