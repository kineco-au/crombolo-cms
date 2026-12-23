/**
 * Story 735: a site that wraps nothing and gives no rule works as it did before `interceptable`,
 * through the real command line against a site run with `crombolo start`. Posted from the live
 * site and from Main's preview alike, its actions make real members and pages and send real
 * e-mail, its forms real entries, and a reset reaches the member; on a workspace's site a page
 * is the workspace's change and the rest is real. No card, no log line, no warning at the start
 * or in `crombolo status`, no visit, no scratch store and no temporary records.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: `bun run test:integration` runs
 * it, and CI on both databases.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect } from '@crombolo/data'
import { ERROR_KINDS } from '../../packages/cli/src/errors.ts'
import { withFormsBefore } from '../support/forms-before.ts'
import { dropSiteDatabases, INTEGRATION_DIALECT } from './support/database.ts'
import { StartedSite } from './support/started-site.ts'
import { hiddenFields, until, type Visitor } from './support/visitor.ts'

// Its forms are as they were before 0.109.0, until story 752.
withFormsBefore()

const PASSWORD = 'a-long-password-1'
const NEW_PASSWORD = 'another-password-2'

const TYPE = `import { formPicker, pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    form: { type: formPicker, name: 'Form' },
  },
})
`

const FORM_KEY = '7350735a-0735-4735-8735-073507350735'
const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contact = form({
  key: '${FORM_KEY}',
  name: 'Contact',
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'name', type: 'shortAnswer', caption: 'Name', mandatory: true },
            { alias: 'email', type: 'email', caption: 'Email', mandatory: true },
          ],
        },
      ],
    },
  ],
})
`

const VIEW = `import { Form, type PageProps } from '@crombolo/crombolo'
import * as account from '../actions/account.ts'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, member, submission }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <p>{\`Member: \${member ? member.name : 'nobody'}.\`}</p>
        <form action={account.register}><input name="email" /></form>
        <form action={account.write}><input name="title" /></form>
        <Form form={model.value('form')} submission={submission} />
      </body>
    </html>
  )
}
`

const ACCOUNT = `import { ok } from '@crombolo/crombolo/routes'
import { deliver } from '../lib/mail.ts'

const text = (form: FormData, name: string) => String(form.get(name) ?? '')

export async function register(form: FormData, { site }: any) {
  const email = text(form, 'email')
  const made = await site().members.register({ email, name: 'Grace', password: text(form, 'password') })
  if (!made.isOk()) return made
  deliver(email, 'Welcome')
  return ok({ key: made.value.key })
}

export async function write(form: FormData, { site }: any) {
  const title = text(form, 'title')
  const { content } = site()
  const made = await content.create({
    parent: text(form, 'parent'),
    contentType: 'contentPage',
    name: title,
    values: { title },
  })
  if (!made.isOk()) return made
  const published = await content.publish(made.value.key)
  return published.isOk() ? ok({ key: made.value.key }) : published
}
`

const mailLib = (sent: string) => `import { appendFileSync } from 'node:fs'

export const deliver = (to: string, subject: string, link = '') =>
  appendFileSync(${JSON.stringify(sent)}, JSON.stringify({ to, subject, link }) + '\\n')
`

const CONFIG = `import { defineConfig } from '@crombolo/crombolo'
import { deliver } from './components/lib/mail.ts'

const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

export default defineConfig({
  siteName: 'Harbour',
  workspacesHost: '{workspace}.preview.test',
  apiClient: CLIENT,
  content: { actAs: CLIENT.id },
  email: {
    description: 'test',
    provider: 'custom',
    from: { name: 'Harbour', email: 'hello@harbour.example' },
    async send(message) {
      deliver(message.to[0]?.email ?? '', message.subject, message.html ?? message.text ?? '')
      return { ok: true, id: 'sent' }
    },
  },
  members: {
    resetPasswordPage: '/',
    resetPasswordEmail: (_member, link) => ({ subject: 'Reset your password', html: link }),
  },
})
`

let site: StartedSite
let home = ''
/** Every e-mail really sent. */
const sent = () => {
  const file = join(site.dir, 'sent.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { to: string; subject: string; link: string })
}

/** Nothing the page or its browser holds says a post was intercepted, or that this is a visit. */
function untouched(by: Visitor, html: string) {
  expect(html).not.toContain('Intercepted, not performed')
  expect(html).not.toContain('crombolo-intercepted')
  expect([...by.jar.keys()].filter((name) => /scratch|intercepted/.test(name))).toEqual([])
}

const registered = (by: Visitor, page: string, email: string) =>
  by.submit(page, 'account.register', { email, password: PASSWORD })

/** Posts the page's Crombolo form as a browser does, and reads the page it comes back to. */
async function enquire(by: Visitor, page: string, email: string) {
  const html = await by.text(page)
  const action = `/crombolo/forms/${FORM_KEY}`
  const fields = hiddenFields(html, action)
  const posted = await by.fetch(action, {
    method: 'POST',
    body: new URLSearchParams({ ...fields, name: 'Grace', email }),
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'sec-fetch-site': 'same-origin',
      referer: `http://${by.host}${page}`,
    },
  })
  expect(posted.status, await posted.clone().text()).toBe(303)
  return by.text(posted.headers.get('location') ?? page)
}

beforeAll(async () => {
  site = await StartedSite.make('wraps-nothing')
  site.write({
    'crombolo.config.ts': CONFIG,
    'components/lib/mail.ts': mailLib(join(site.dir, 'sent.jsonl')),
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/forms/contact.form.ts': CONTACT,
    'components/actions/account.ts': ACCOUNT,
  })
  site.ok('types', 'sync')
  site.ok(
    ...['content', 'new', '/Home', '--type', 'contentPage'],
    ...['--set', 'title=Welcome', '--set', `form=${FORM_KEY}`, '--publish'],
  )
  await site.start({ CROMBOLO_LOG_TO_CONSOLE: 'true' })
  home = (await site.json<{ key: string }>('content', 'show', '/Home')).key
}, 300_000)

afterAll(async () => {
  await site?.stop()
  await dropSiteDatabases()
})

describe('a site that wraps nothing (story 735)', () => {
  test('is warned of nothing, and its actions intercept nothing', async () => {
    expect(site.printed).toContain('└─')
    expect(site.printed).not.toMatch(/intercept/i)
    const status = await site.json<{ interceptOnLive: unknown; warnings: string[] }>('status')
    expect(status.interceptOnLive).toEqual({ config: false, actions: [] })
    expect(status.warnings.filter((w) => /intercept/i.test(w))).toEqual([])
    expect(await site.done('status')).not.toMatch(/intercept/i)
    expect(await site.done('components', 'check')).not.toMatch(/intercept/i)
    const listed = JSON.parse(await site.done('components', 'list', '--actions', '--json')) as {
      items: Array<{ intercepted: string[]; rule: string | null }>
    }
    expect(listed.items.map((i) => [i.intercepted, i.rule])).toEqual([
      [[], null],
      [[], null],
    ])
    expect(
      await site.refused(
        ERROR_KINDS.refused.exitCode,
        ...['components', 'intercept', 'account.register', 'email=x@example.test'],
      ),
    ).toContain('account.register has nothing intercepted: it would run for real.')
  }, 120_000)

  test('posts from the live site and from Main’s preview are real, as they were', async () => {
    for (const [name, by, page] of [
      ['live', site.visitor(), '/'],
      ['preview', await site.previewing(home), `/${home}`],
    ] as const) {
      const email = `${name}@example.test`
      untouched(by, await registered(by, page, email))
      untouched(by, await by.submit(page, 'account.write', { parent: home, title: `From ${name}` }))
      untouched(by, await enquire(by, page, email))
      expect(await site.done('members', 'list'), name).toContain(email)
      expect(sent().map((m) => [m.to, m.subject])).toContainEqual([email, 'Welcome'])
      await site.serves(`/from-${name}`, `From ${name}`)
      await site.done('content', 'show', `/Home/From ${name}`)
      const entries = await site.json<{ total: number; items: unknown[] }>(
        ...['forms', 'entries', 'contact'],
      )
      expect(JSON.stringify(entries.items), name).toContain(email)

      // Their reset is sent, and the link in it sets the live site's password.
      const asked = await by.member('forgot-password', { email, returnUrl: page })
      untouched(by, await by.text(asked))
      const reset = () => sent().find((m) => m.to === email && m.subject === 'Reset your password')
      await until(`${email} is sent a reset`, () => reset() !== undefined)
      const token = new URL(reset()?.link ?? '').searchParams.get('token') as string
      const visitor = site.visitor()
      await visitor.member('reset-password', { token, password: NEW_PASSWORD })
      const form = { username: email, password: NEW_PASSWORD, returnUrl: '/' }
      expect(await visitor.member('login', form)).not.toContain('memberLoginFailed')
      expect(await visitor.text('/')).toContain('Member: Grace.')
    }
  }, 300_000)

  test('on a workspace’s site a page is the workspace’s change, and the rest is real', async () => {
    await site.done('workspace', 'open', 'Spring')
    const tester = await site.onSite('Spring')
    untouched(tester, await registered(tester, '/', 'spring@example.test'))
    untouched(tester, await tester.submit('/', 'account.write', { parent: home, title: 'Barn' }))
    expect(await site.done('members', 'list')).toContain('spring@example.test')
    expect(sent().map((m) => m.to)).toContain('spring@example.test')
    const { pages } = await site.json<{ pages: Array<{ name: string }> }>(
      ...['workspace', 'diff', 'Spring'],
    )
    expect(pages.map((p) => p.name)).toEqual(['Barn'])
    expect((await site.visitor().fetch('/barn')).status).toBe(404)
    expect(await site.done('workspace', 'records', 'Spring')).toContain('no temporary records')
    expect(await site.done('workspace', 'merge', 'Spring', '--yes')).toContain('merged')
    await site.serves('/barn', 'Barn')
  }, 180_000)

  test('no line of the log says otherwise, and no scratch store was kept', async () => {
    await site.halt()
    expect(site.logged('crombolo.intercepted')).toEqual([])
    expect(site.printed).not.toMatch(/intercept/i)
    const db = await connect({
      dialect: INTEGRATION_DIALECT,
      file: site.database.where,
      url: site.database.where,
      readOnly: true,
    })
    try {
      expect(await db.query('SELECT kind FROM scratch_record')).toEqual([])
    } finally {
      await db.close()
    }
  }, 60_000)
})
