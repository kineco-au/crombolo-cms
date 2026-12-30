/**
 * Story 802: what a preview's posts did, listed for whoever made them while they have the developer
 * tools on, and nobody else. What each was sent and answered, what was not performed, and what it
 * made; a password in none of it, kept or shown, and a sensitive answer withheld from someone who
 * may not see one; and all of it gone with the visit's temporary records.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { ACTION_FORM_FIELD, ACTION_PLACE_FIELD, type ReportPost } from '@crombolo/common'
import { CliTokenPermissions, FormPermissions } from '@crombolo/core'
import {
  ContentTypeRepository,
  DbDate,
  SCRATCH_LASTS_MS,
  UserGroupRepository,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { EmailPort } from '../packages/server/src/email.ts'
import { holds, MOST_TEXT, POSTS_KEPT, postsOf } from '../packages/server/src/post-activity.ts'
import { expectServerError } from './support/answers.ts'
import { commandBeside } from './support/command.ts'
import {
  BACKOFFICE,
  bootServer,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const SECRET = 'correct horse battery'
const BORN = '1990-02-17'

const ACTIONS = (
  by: string,
) => `import { formAction, interceptable, ok, Outcome } from '@crombolo/crombolo/server'
import { redirect } from '@crombolo/crombolo/navigation'
import { signUp } from '../content-types/signUp.type.ts'

export const join = interceptable(formAction(signUp, async (entry, { site }) => {
  if (entry.values.name === 'Nobody') return entry.refuse({ name: 'Not you.' })
  if (entry.values.name === 'Echo') return entry.refuse('Born ' + entry.values.dateOfBirth + '?')
  await site().email.send({ to: entry.values.email, subject: 'Welcome', body: 'From ${by}' })
  await interceptable('Tell the list', async () => {}, { shows: { born: entry.values.dateOfBirth, apiKey: 'k-123456' } })
  return entry.accept({ redirectTo: '/thanks?token=t-98765&from=join' })
}))

export const register = interceptable(async (form, { site }) => {
  const made = await site().members.register({
    email: String(form.get('email')), name: 'Maya', password: String(form.get('password')),
  })
  return made.isOk() ? ok({}) : made
})
export async function later(_form, { site }) {
  await site().jobs.enqueue('club.welcome', {})
  return ok({})
}
export async function echo(form) {
  return Outcome.unprocessableContent(
    [{ field: 'password', message: '"' + form.get('password') + '" is too common' }],
    'Not ' + form.get('note'),
  )
}
export async function fail() { throw new Error('The CRM is down') }
export async function away() { redirect('/elsewhere') }
export async function plain() { return ok({}) }
`

const VIEW = `import { Joining } from '../forms/joining.tsx'
import * as club from '../actions/club.ts'

export default ({ model }) => (
  <main><h1>{model.name}</h1><Joining /><form action={club.plain}><input name="note" /></form></main>
)
`
const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`,
  'components/content-types/contentPage.tsx': VIEW,
  'components/content-types/signUp.type.ts': `import { email, formType, textstring, upload } from '@crombolo/crombolo/schema'

export const signUp = formType({
  name: 'Sign up',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    email: { type: email, name: 'Email' },
    dateOfBirth: { type: textstring, name: 'Date of birth', sensitive: true },
    photo: { type: upload, name: 'Photo', accept: ['.txt'] },
  },
})
`,
  'components/forms/joining.tsx': `import { defineForm } from '@crombolo/crombolo'
import { join } from '../actions/club.ts'
import { signUp } from '../content-types/signUp.type.ts'

export const Joining = defineForm({ name: 'Joining', type: signUp, action: join })
`,
  'components/actions/club.ts': ACTIONS('Main'),
}

const SWITCH = `${BACKOFFICE}/crombolo/api/preview/developer-tools`
const ACTIVITY = `${BACKOFFICE}/crombolo/api/preview/activity`
const ENV = `${REMOTE_API_PATH}/environments/production`

let h: Harness
let dev: Harness
let root: string
let home: string
let other: string
let listening: ReturnType<typeof Bun.serve>
let config: Parameters<typeof bootServer>[0]

const rows = () =>
  h.server.db.query<{ kind: string; data: string }>(
    "SELECT kind, data FROM scratch_record WHERE kind = 'post' ORDER BY id",
  )
const enter = async (as: Harness, key: string, inside?: string) => {
  const entered = await as.call(
    `${V1}/document/${key}/preview-url?providerAlias=umbDocumentUrlProvider`,
    { headers: inside ? { 'crombolo-workspace': inside } : {} },
  )
  expect(entered.status, await entered.clone().text()).toBe(200)
}
const turn = async (as: Harness, on: boolean) =>
  expect((await as.put(SWITCH, { on })).status).toBe(200)

/** Posts from a page drawn in the preview, as a browser posts a form there. */
async function send(
  as: Harness,
  action: string,
  fields: Record<string, string | File>,
  { page = home, json = false, form = false, dest = 'iframe' } = {},
) {
  const draw = async () =>
    (await as.call(`/${page}`, { headers: { 'sec-fetch-dest': dest } })).text()
  let html = await draw()
  // The page an accepted form is answered with says so in the form's place, once.
  if (form && !html.includes(`name="${ACTION_FORM_FIELD}"`)) html = await draw()
  const field = (name: string) => new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1]
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.append(name, value)
  body.append('__return', `/${page}`)
  body.append(ACTION_PLACE_FIELD, field(ACTION_PLACE_FIELD) ?? '')
  if (form) body.append(ACTION_FORM_FIELD, field(ACTION_FORM_FIELD) ?? '')
  return as.call(`/crombolo/actions/${action}`, {
    method: 'POST',
    body,
    headers: {
      'sec-fetch-dest': dest,
      'sec-fetch-site': 'same-origin',
      ...(json ? { accept: 'application/json' } : {}),
    },
  })
}
const join_ = (as: Harness, more: Record<string, string | File> = {}, page = home) =>
  send(
    as,
    'club.join',
    { name: 'Maya', email: 'maya@example.com', dateOfBirth: BORN, ...more },
    { form: true, page },
  )
const read = async (as: Harness, workspace = '') => {
  const response = await as.call(`${ACTIVITY}?workspace=${workspace}`)
  expect(response.status, await response.clone().text()).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  return ((await response.json()) as { posts: ReportPost[] }).posts
}
const exit = async (as: Harness) => {
  await as.call(`${V1}/preview`, { method: 'DELETE' })
}
const inspect = async (as: Harness, page: string) => {
  const response = await h.server.fetch(
    new Request(`${ORIGIN}${ENV}/inspect/${page}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await as.bearer()}` },
    }),
  )
  expect(response.status, await response.clone().text()).toBe(200)
  return ((await response.json()) as { activity: ReportPost[] }).activity
}

beforeAll(async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'post-activity-'))
  writeFiles(root, FILES)
  const email: EmailPort = {
    description: 'test',
    provider: 'custom',
    from: { name: 'Bakery', email: 'hello@example.test' },
    send: async () => ({ ok: true, id: 'x' }),
  }
  config = {
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      sqliteFile: join(root, 'site.sqlite'),
      schemaWritable: true,
      workspaces: true,
      cliTokens: true,
      developerTools: true,
      email,
      jobs: { club: { welcome: async () => {} } },
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        oidcIssuers: [],
      },
    } as never,
  }
  h = await signedInServer({ eachPublished: true, ...config })
  h.server.jobs.stop()
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const page = async (name: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  home = await page('Home')
  other = await page('Other')
  // A developer who may not see sensitive answers.
  const groups = new UserGroupRepository(h.server.db)
  const editor = await groups.byAlias('editor')
  if (!editor) throw new Error('no editor group')
  await groups.save({
    ...editor,
    key: crypto.randomUUID(),
    alias: 'developer',
    name: 'Developer',
    sections: [...editor.sections, 'code'],
    permissions: [
      ...editor.permissions.filter((one) => one !== FormPermissions.EntriesSensitive),
      CliTokenPermissions.Create,
    ],
  })
  dev = await signInAsGroup(h, 'developer')
  listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
  writeFileSync(join(root, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  await enter(h, home)
  await enter(dev, home)
  await turn(h, true)
  await turn(dev, true)
}, 120_000)
afterAll(async () => {
  listening?.stop(true)
  await h?.db.close()
  rmSync(root, { recursive: true, force: true })
})

describe('a post in a preview', () => {
  test('is listed with what it was sent, answered, held back and made', async () => {
    const photo = new File(['a picture'], 'me.txt', { type: 'text/plain' })
    expect((await join_(h, { photo })).status).toBe(303)
    const [post, ...rest] = await read(h)
    expect(rest).toEqual([])
    expect(post).toMatchObject({
      name: 'Joining',
      action: 'club.join',
      page: home,
      answer: 'accepted',
      status: 303,
      location: '/thanks?token=Withheld&from=join',
      errors: [],
      sent: [
        { name: 'name', values: ['Maya'] },
        { name: 'email', values: ['maya@example.com'] },
        { name: 'dateOfBirth', values: [BORN] },
        { name: 'photo', values: [{ $: 'file', name: 'me.txt', size: 9 }] },
      ],
      made: [{ kind: 'entry', name: 'Joining' }],
      queued: [],
    })
    expect(post?.intercepted).toContainEqual({
      does: 'Tell the list',
      shows: `{"born":"${BORN}","apiKey":"Withheld"}`,
    })
    const email = post?.intercepted.find((one) => one.email)?.email
    expect(email).toEqual({ id: expect.any(String), to: 'maya@example.com', subject: 'Welcome' })
    const seen = await h.call(`/crombolo/scratch/emails/${email?.id}`)
    expect(await seen.text()).toContain('From Main')
    const kept = JSON.stringify(await rows())
    for (const never of ['k-123456', 't-98765', 'a picture']) expect(kept).not.toContain(never)
  })

  test('refused, says which fields and why; one that threw, what', async () => {
    await join_(h, { name: '' })
    await join_(h, { name: 'Nobody' })
    expectServerError('club.fail was')
    await send(h, 'club.fail', {}, { json: true })
    await send(h, 'club.away', {})
    await send(h, 'club.later', { note: 'x'.repeat(MOST_TEXT + 40) }, { json: true })
    const [later, away, failed, nobody, empty] = await read(h)
    expect(empty).toMatchObject({ answer: 'refused', status: 422, made: [], intercepted: [] })
    expect(empty?.errors.map(({ field }) => field)).toEqual(['name'])
    expect(nobody?.errors).toEqual([{ field: 'name', message: 'Not you.' }])
    expect(failed).toMatchObject({
      name: 'club.fail',
      answer: 'threw',
      status: 500,
      message: 'The CRM is down',
    })
    expect(away).toMatchObject({ answer: 'accepted', location: '/elsewhere' })
    expect(later).toMatchObject({ answer: 'accepted', queued: ['club.welcome'] })
    expect(later?.sent[0]?.values).toEqual([
      { $: 'text', start: 'x'.repeat(MOST_TEXT), length: MOST_TEXT + 40 },
    ])
  })

  test('never has a password in it, whatever says it', async () => {
    await send(h, 'club.register', {
      email: 'ada@example.com',
      password: SECRET,
      confirmPassword: SECRET,
      again: SECRET,
      apiKey: 'k-555555',
      settings: `{"theme":"dark","password":"another secret"}`,
    })
    const fields = { password: SECRET, note: SECRET.toUpperCase() }
    expect((await send(h, 'club.echo', fields, { json: true })).status).toBe(422)
    const [echo, register] = await read(h)
    expect(register?.sent).toEqual([
      { name: 'email', values: ['ada@example.com'] },
      { name: 'again', values: [{ $: 'withheld' }] },
      { name: 'apiKey', values: [{ $: 'withheld' }] },
      { name: 'settings', values: ['{"theme":"dark","password":"Withheld"}'] },
    ])
    expect(register?.made).toEqual([{ kind: 'member', name: 'ada@example.com' }])
    expect(echo).toMatchObject({
      sent: [{ name: 'note', values: [{ $: 'withheld' }] }],
      message: { $: 'withheld' },
      errors: [{ field: 'password', message: { $: 'withheld' } }],
    })
    const kept = JSON.stringify(await rows()).toLowerCase()
    for (const never of [SECRET, 'k-555555', 'another secret']) expect(kept).not.toContain(never)
  })

  test('withholds a sensitive answer from someone who may not see one, as they read it', async () => {
    await join_(dev)
    await join_(dev, { name: 'Echo' })
    // An action's own form has no fields of its own to say: the types do.
    await send(dev, 'club.plain', { dateOfBirth: BORN, note: 'hello' }, { json: true })
    const posts = await read(dev)
    expect(posts).toHaveLength(3)
    expect(JSON.stringify(posts)).not.toContain(BORN)
    const [plain, echo, joined] = posts
    expect(plain?.sent).toEqual([
      { name: 'dateOfBirth', values: [{ $: 'withheld' }] },
      { name: 'note', values: ['hello'] },
    ])
    expect(echo?.message).toEqual({ $: 'withheld' })
    expect(joined?.sent[1]).toEqual({ name: 'email', values: ['maya@example.com'] })
    expect(joined?.sent[2]).toEqual({ name: 'dateOfBirth', values: [{ $: 'withheld' }] })
    // What the site's code shows may be made of any of it.
    expect(joined?.intercepted).toContainEqual({ does: 'Tell the list', shows: { $: 'withheld' } })
    expect(joined?.intercepted.some((one) => one.email)).toBe(false)
    expect(JSON.stringify(await inspect(dev, home))).not.toContain(BORN)

    // The same posts, read by the same person once they may.
    const { id } = await dev.json<{ id: string }>(`${V1}/user/current`)
    const as = (permissions: string[]) =>
      postsOf(h.server.db, { id, groups: [], permissions } as unknown as Principal, {
        workspace: '',
      })
    expect(JSON.stringify(await as([]))).not.toContain(BORN)
    expect((await as([FormPermissions.EntriesSensitive]))[2]?.sent[2]?.values).toEqual([BORN])
  })

  test('is its own person’s, who still has the tools', async () => {
    const mine = await read(h)
    expect(mine.length).toBeGreaterThan(3)
    const theirs = (await read(dev)).map(({ id }) => id)
    expect(mine.some(({ id }) => theirs.includes(id))).toBe(false)
    // Another's visit, by its cookie, is no way to their posts.
    const visit = (of: Harness) =>
      of
        .cookie()
        .split('; ')
        .find((one) => one.startsWith('crombolo-scratch=')) as string
    const swapped = dev.cookie().replace(visit(dev), visit(h))
    const asked = await h.server.fetch(
      new Request(`${ORIGIN}${ACTIVITY}`, { headers: { cookie: swapped } }),
    )
    const got = ((await asked.json()) as { posts: ReportPost[] }).posts.map(({ id }) => id)
    expect(got).toEqual(theirs)

    expect((await h.server.fetch(new Request(`${ORIGIN}${ACTIVITY}`))).status).toBe(401)
    expect((await (await signInAsGroup(h, 'writer')).call(ACTIVITY)).status).toBe(403)
    h.server.config.developerTools = false
    try {
      expect((await h.call(ACTIVITY)).status).toBe(403)
    } finally {
      h.server.config.developerTools = true
    }
  })

  test('is printed by the command, for the page it was sent from', async () => {
    await join_(dev, {}, other)
    expect(await inspect(dev, other)).toHaveLength(1)
    expect(await inspect(dev, home)).toHaveLength(3)
    const made = await dev.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'inspect' })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    const { token } = (await made.json()) as { token: string }
    const run = (...args: string[]) =>
      commandBeside(['content', 'inspect', ...args, '--profile', 'prod'], {
        cwd: root,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
    const printed = await run(other, '--activity')
    expect(printed.code, printed.err).toBe(0)
    expect(printed.out).toMatch(/\d\d:\d\d:\d\d {2}Joining {2}Accepted, then sent to \/thanks/)
    expect(printed.out).toContain('email: maya@example.com')
    expect(printed.out).toContain('dateOfBirth: Withheld')
    expect(printed.out).toContain('1 temporary record: entry Joining')
    expect(printed.out).not.toContain(BORN)
    expect(printed.out).not.toContain('contentPage.tsx')
    const json = await run(other, '--activity', '-o', 'json')
    expect(json.out).not.toContain(BORN)
    expect(JSON.parse(json.out).activity[0].name).toBe('Joining')
  })

  test('is listed whichever server took it, and by whichever is asked', async () => {
    const second = await bootServer({ eachPublished: true, ...config, keepDatabase: true })
    try {
      second.jobs.stop()
      const answered = await second.fetch(
        new Request(`${ORIGIN}${ACTIVITY}`, { headers: { cookie: h.cookie() } }),
      )
      const { posts } = (await answered.json()) as { posts: ReportPost[] }
      expect(posts).toEqual(JSON.parse(JSON.stringify(await read(h))))
      expect(posts.length).toBeGreaterThan(3)
    } finally {
      await second.close()
    }
  })

  test('is not kept with the tools off, from a tab of its own or from the live site', async () => {
    const before = (await rows()).length
    await send(h, 'club.plain', { note: 'tab' }, { dest: 'document' })
    await h.call('/crombolo/actions/club.plain', {
      method: 'POST',
      body: new FormData(),
      headers: { 'sec-fetch-site': 'same-origin' },
    })
    await turn(h, false)
    expect((await send(h, 'club.plain', { note: 'off' })).status).toBe(303)
    expect((await rows()).length).toBe(before)
    await turn(h, true)
  })

  test('is not kept for someone without Code, who has Page tools on', async () => {
    const writer = await signInAsGroup(h, 'writer', 'poster@example.com')
    await enter(writer, home)
    await turn(writer, true)
    const before = (await rows()).length
    expect((await send(writer, 'club.plain', { note: 'mine' })).status).toBe(303)
    expect((await rows()).length).toBe(before)
  })

  test('keeps the newest of a visit’s, and goes with it', async () => {
    for (let n = 0; n < POSTS_KEPT + 2; n++)
      await send(h, 'club.plain', { note: `n${n}` }, { json: true })
    const posts = await read(h)
    expect(posts).toHaveLength(POSTS_KEPT)
    expect(posts[0]?.sent[0]?.values).toEqual([`n${POSTS_KEPT + 1}`])

    await h.server.db.exec('UPDATE scratch_record SET seen_at = ?', [
      DbDate.toDb(new Date(Date.now() - SCRATCH_LASTS_MS - 60_000)),
    ])
    expect(await read(dev)).toEqual([])
    await enter(h, home)
    await send(h, 'club.plain', { note: 'again' }, { json: true })
    expect(await read(h)).toHaveLength(1)
    await exit(h)
    expect(await read(h)).toEqual([])
    await enter(h, home)
  })
})

describe('in a workspace', () => {
  test('is that workspace’s own, run in its process, and cleared with its records', async () => {
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    const { key } = (await opened.json()) as { key: string }
    const saved = await h.call(`${V1}/partial-view/${encodeURIComponent('/actions/club.ts')}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ content: ACTIONS('Spring') }),
    })
    expect(saved.status, await saved.clone().text()).toBeLessThan(300)
    await enter(h, home, key)
    await join_(h)
    await send(h, 'club.later', {}, { json: true })
    const [later, joined] = await read(h, key)
    expect(later?.queued).toEqual(['club.welcome'])
    expect(joined).toMatchObject({
      name: 'Joining',
      page: home,
      location: '/thanks?token=Withheld&from=join',
      made: [{ kind: 'entry', name: 'Joining' }],
    })
    expect(joined?.sent[2]).toEqual({ name: 'dateOfBirth', values: [BORN] })
    expect(joined?.intercepted.find((one) => one.email)?.email?.subject).toBe('Welcome')
    expect(await read(h)).toEqual([])
    const kept = (await rows()).map(({ data }) => JSON.parse(data))
    expect(kept.at(-2).sent[2]).toMatchObject({ name: 'dateOfBirth', sensitive: 'entry' })
    expect(kept.at(-2).sent[0].sensitive).toBeUndefined()

    // They are not among its temporary records, and go with them.
    const records = `${BACKOFFICE}/crombolo/api/workspaces/${key}/records`
    const listed = await h.json<{ items: Array<{ kind: string }> }>(records)
    expect(listed.items.map(({ kind }) => kind)).toEqual(['entry'])
    expect(await (await h.call(records, { method: 'DELETE' })).json()).toEqual({ cleared: 1 })
    expect(await read(h, key)).toEqual([])
  })
})

test('a value is found in text however it is written there', () => {
  expect(holds('Born 1990 02 17', BORN)).toBe(true)
  expect(holds('/thanks?at=a%40b.example', 'a@b.example')).toBe(true)
  expect(holds('Ward 5 is full', '5')).toBe(true)
  expect(holds('Ward 15 is full', '5')).toBe(false)
  expect(holds('Anything', ' ')).toBe(false)
})
