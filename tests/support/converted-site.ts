/**
 * A site's forms as they were written before 0.109.0, converted by `crombolo upgrade check --fix`
 * (story 751), served and posted to. What each did as it was is in `tests/fixtures/forms-before/`,
 * recorded from 0.108.0's code before it went (story 752).
 */
import { expect } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ACTION_STEP_FIELD } from '@crombolo/common'
import { ContentTypeRepository, FormEntryRepository } from '@crombolo/data'
import {
  type CromboloConfig,
  type EmailMessage,
  type FormsBeforeHeld,
  loadConfig,
  readFormsBefore,
} from '@crombolo/server'
import {
  applyForms,
  type FormsPlan,
  pagesFormsGoTo,
  planForms,
} from '../../packages/cli/src/support/upgrade-forms/plan.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './harness.ts'
import { writeFiles } from './schema-files.ts'

const SECRET_KEY = 'a-test-secret-key-that-is-long-enough-to-use'
export const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

export type Answers = Record<string, string | File | Array<string | File>>

/** What a site of 0.108.0 did, as it was recorded. */
export const recorded = <T>(name: string): T =>
  JSON.parse(
    readFileSync(join(import.meta.dir, '..', 'fixtures', 'forms-before', `${name}.json`), 'utf8'),
  )

const made: string[] = []
const open: Harness[] = []
const services: Array<{ stop(): void }> = []

/** Closes every site and takes its folder away. */
export async function closeSites(): Promise<void> {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (services.length > 0) services.pop()?.stop()
  while (made.length > 0) rmSync(made.pop() as string, { recursive: true, force: true })
}

/** Another service, and what it was told. */
export function listener() {
  const told: Array<{ headers: Headers; path: string; body: unknown }> = []
  const answers = { status: 200 }
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      told.push({
        headers: request.headers,
        path: new URL(request.url).pathname,
        body: await request.json().catch(() => undefined),
      })
      return new Response('ok', { status: answers.status })
    },
  })
  const service = {
    told,
    answers,
    url: `http://localhost:${server.port}`,
    stop: () => server.stop(true),
  }
  services.push(service)
  return service
}

/** A folder of its own with the files, and the config every test serves it with. */
export function folder(name: string, files: Readonly<Record<string, string>>) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  made.push(root)
  writeFiles(root, { 'package.json': '{ "name": "site", "type": "module" }\n', ...files })
  const config: Partial<CromboloConfig> = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    componentsCacheDir: join(root, '.cache', 'components'),
    logsDir: join(root, 'logs'),
    mediaDir: join(root, 'media'),
    sqliteFile: join(root, 'site.sqlite'),
    schemaWritable: true,
    applicationUrl: ORIGIN,
    secretKey: SECRET_KEY,
    apiClient: CLIENT,
    content: { actAs: CLIENT.id },
    runJobs: false,
  }
  return { root, config }
}
type Folder = ReturnType<typeof folder>

const isFormBefore = (path: string) => path.endsWith('.form.ts') || path.startsWith('handlers/')

/**
 * The site before its upgrade: its database and pages, served by a server that has no form of
 * before. `arrive` puts its forms in the folder, as they are when the upgrade is run.
 */
export async function serveBefore(
  name: string,
  files: Readonly<Record<string, string>>,
  config?: Partial<CromboloConfig>,
) {
  const which = (before: boolean) =>
    Object.fromEntries(Object.entries(files).filter(([path]) => isFormBefore(path) === before))
  const at = folder(name, which(false))
  // A cache of its own: it is still running when the converted site starts, which clears its cache.
  const old = await serve(at, {
    config: { componentsCacheDir: join(at.root, '.cache', 'before'), ...config },
  })
  const arrive = () => writeFiles(at.root, which(true))
  return { at, old, arrive }
}

const configOf = ({ root, config }: Folder) => loadConfig(config, root)

/** Converts a folder's forms, with what a database holds where one is given. */
export async function convert(
  at: Folder,
  held: Partial<FormsBeforeHeld> | Harness = {},
): Promise<FormsPlan> {
  const config = configOf(at)
  const read: FormsBeforeHeld =
    'server' in held
      ? await readFormsBefore(held.server.db, pagesFormsGoTo(config))
      : { workspaces: [], runs: [], library: [], items: new Set(), addresses: new Map(), ...held }
  const plan = planForms(config, read)
  applyForms(config, plan)
  return plan
}

/** A site served from its folder. */
export async function serve(
  at: Folder,
  options: { keepDatabase?: boolean; config?: Partial<CromboloConfig> } = {},
) {
  const inbox: EmailMessage[] = []
  const jobs = join(at.root, 'jobs', 'forms.ts')
  const h = await signedInServer({
    keepDatabase: options.keepDatabase,
    config: {
      ...at.config,
      ...(existsSync(jobs)
        ? { jobs: { forms: await import(`${pathToFileURL(jobs).href}?${crypto.randomUUID()}`) } }
        : {}),
      email: {
        description: 'the test’s',
        provider: 'custom',
        from: { email: 'shop@shop.test' },
        async send(message) {
          inbox.push(message)
          return { ok: true, id: null }
        },
      },
      ...options.config,
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const { db } = h.server

  const publish = async (
    name: string,
    values: Array<{ alias: string; value: unknown; culture?: string | null }> = [],
    type = 'contentPage',
    id?: string,
  ) => {
    const typeKey = (await new ContentTypeRepository(db).byAlias(type))?.key as string
    const created = await h.post(`${V1}/document`, {
      ...(id ? { id } : {}),
      documentType: { id: typeKey },
      parent: null,
      values: values.map((value) => ({ culture: null, segment: null, ...value })),
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }

  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await h.server.fetch(
      new Request(new URL(url, ORIGIN), { ...init, headers, redirect: 'manual' }),
    )
    for (const set of response.headers.getSetCookie()) {
      const pair = set.split(';')[0] ?? ''
      const eq = pair.indexOf('=')
      if (/Max-Age=0/i.test(set)) jar.delete(pair.slice(0, eq))
      else jar.set(pair.slice(0, eq), pair.slice(eq + 1))
    }
    return response
  }
  const html = async (page = '/') => (await (await fetch(page)).text()).replaceAll('<!-- -->', '')
  /** One of a page's forms, as it is drawn. */
  const drawn = async (alias: string, page = '/') => {
    let text = ''
    for (let look = 0; look < 2; look++) {
      text = await html(page)
      const found = text.split('<form ').find((part) => part.includes(`data-form="${alias}"`))
      if (found) return `<form ${found.split('</form>')[0]}</form>`
    }
    throw new Error(`There is no form ${alias} in ${text.slice(0, 3000)}`)
  }
  const send = async (
    alias: string,
    answers: Answers = {},
    how: { json?: boolean; page?: string; step?: string[] } = {},
  ) => {
    const form = await drawn(alias, how.page)
    const body = new FormData()
    for (const [tag] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
      const name = /name="([^"]+)"/.exec(tag)?.[1] ?? ''
      if (/^_/.test(name)) body.append(name, /value="([^"]*)"/.exec(tag)?.[1] ?? '')
    }
    for (const [name, value] of Object.entries(answers))
      for (const one of [value].flat()) body.append(name, one)
    for (const field of how.step ?? []) body.append(ACTION_STEP_FIELD, field)
    return fetch(/action="([^"]+)"/.exec(form)?.[1] as string, {
      method: 'POST',
      body,
      headers: {
        'sec-fetch-site': 'same-origin',
        referer: `${ORIGIN}${how.page ?? '/'}`,
        ...(how.json === false ? {} : { accept: 'application/json' }),
      },
    })
  }

  const entries = new FormEntryRepository(db)
  /** What is stored, newest first, its answers in one order on either database. An upload is its file's name. */
  const stored = async () =>
    (await entries.list({ includeSpam: true })).items.map((entry) => ({
      form: entry.formAlias,
      key: entry.formKey,
      state: entry.state,
      spam: entry.spam,
      values: entry.values
        .map(({ fieldAlias, values, labels, sensitive }) => ({
          fieldAlias,
          values: values.map((value) => value.replace(/^\/media\/[^/]+\//, '')),
          ...(labels ? { labels } : {}),
          sensitive: sensitive === true,
        }))
        .sort((a, b) => a.fieldAlias.toLowerCase().localeCompare(b.fieldAlias.toLowerCase(), 'en')),
    }))
  const clear = async () => {
    for (const { id } of (await entries.list({ includeSpam: true })).items) await entries.remove(id)
    inbox.length = 0
  }
  /** Runs all that a form queued, and what that sends. */
  const settle = async () => {
    await h.server.backgroundJobs.runDue()
    await h.server.sends.runDue()
  }
  /** What a post came to: what was refused, or what was kept. */
  const outcome = async (alias: string, answers: Answers) => {
    await clear()
    const answer = await send(alias, answers)
    const said = (await answer.json()) as { ok: boolean; message?: string; errors?: unknown[] }
    const errors = (said.errors ?? []) as Array<{ field: string; message: string }>
    return {
      ok: said.ok,
      // Words for the whole form are a message of their own now.
      errors:
        !said.ok && errors.length === 0 && said.message
          ? [{ field: '', message: said.message }]
          : errors,
      stored: (await stored()).map(({ values }) => values),
    }
  }
  return {
    h,
    db,
    root: at.root,
    inbox,
    publish,
    fetch,
    html,
    drawn,
    send,
    entries,
    stored,
    clear,
    settle,
    outcome,
  }
}
export type Served = Awaited<ReturnType<typeof serve>>
