/** Story 811: the back office's one way to call the server, and that nothing goes round it. */
import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  answered,
  apiUrl,
  base,
  callerAt,
  callerOf,
  managementUrl,
  notAllowedOr,
  settled,
  workspaceHeaders,
} from '../packages/backoffice-host/plugin/api.js'
import { guardedFetch } from '../packages/backoffice-host/plugin/session-guard-model.js'
import { callerOf as exportedCaller } from '../packages/backoffice-host/plugin/workspace-client.js'

const realFetch = globalThis.fetch
const realStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
afterEach(() => {
  globalThis.fetch = realFetch
  if (realStorage) Object.defineProperty(globalThis, 'sessionStorage', realStorage)
  else Reflect.deleteProperty(globalThis, 'sessionStorage')
})

type Sent = { url: string; init: RequestInit }

/** Answers every call with `response`, keeping what was sent. */
const answering = (response: () => Response) => {
  const sent: Sent[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return response()
  }) as unknown as typeof fetch
  return sent
}

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status })

const inWorkspace = (key: string) =>
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: () => JSON.stringify({ key, name: key }) },
  })

const refusal = async (call: Promise<unknown>) =>
  (await call.then(
    () => {
      throw new Error('it was not refused')
    },
    (error) => error,
  )) as Error & { status?: number; body?: unknown }

describe('addresses', () => {
  test("are below the back office's own, with no page to read it from too", () => {
    expect(base()).toBe('/umbraco')
    expect(apiUrl()).toBe('/umbraco/crombolo/api')
    expect(apiUrl('releases', '/stuck')).toBe('/umbraco/crombolo/api/releases/stuck')
    expect(managementUrl('/user-data')).toBe('/umbraco/management/api/v1/user-data')
  })
})

describe('a call', () => {
  test('with no body asks for JSON and sends no content type', async () => {
    const sent = answering(json({ total: 2 }))
    expect(await callerOf('releases')('/stuck')).toEqual({ total: 2 })
    expect(sent).toEqual([
      {
        url: '/umbraco/crombolo/api/releases/stuck',
        init: { credentials: 'include', headers: { accept: 'application/json' } },
      },
    ])
  })

  test('with a body sends it as JSON', async () => {
    const sent = answering(json({}))
    await callerOf('releases')('', { method: 'POST', body: { name: 'Spring' } })
    expect(sent[0]?.init).toEqual({
      credentials: 'include',
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"name":"Spring"}',
    })
  })

  test('sends a file as it is, under the content type given', async () => {
    const sent = answering(json({}))
    const file = new Blob(['a'])
    const headers = { 'content-type': 'application/octet-stream' }
    await callerOf('schema-transfer')('/import', { method: 'POST', headers, body: file })
    expect(sent[0]?.init.body).toBe(file)
    expect(sent[0]?.init.headers).toEqual({ accept: 'application/json', ...headers })
  })

  test('leaves out a header given as undefined', async () => {
    const sent = answering(json({}))
    await callerOf('notices', { headers: { accept: undefined } })('/mine')
    expect(sent[0]?.init.headers).toEqual({})
  })

  test("sends the tab's workspace only where it is asked for", async () => {
    inWorkspace('abc')
    const sent = answering(json({}))
    await callerOf('forms')('')
    await callerOf('forms', { workspace: true })('')
    await callerOf('forms', { workspace: true })('', {
      headers: { 'Crombolo-Workspace': 'other' },
    })
    expect(sent.map(({ init }) => Reflect.get(init.headers ?? {}, 'Crombolo-Workspace'))).toEqual([
      undefined,
      'abc',
      'other',
    ])
    expect(workspaceHeaders(undefined, 'live')).toEqual({})
  })

  test('answers {} for a 204, and for an answer that is not JSON unless it is strict', async () => {
    answering(() => new Response(null, { status: 204 }))
    expect(await callerOf('releases')('')).toEqual({})
    answering(() => new Response('<p>Hello</p>'))
    expect(await callerOf('releases')('')).toEqual({})
    const error = await refusal(callerOf('releases', { strict: true })(''))
    expect(error).toBeInstanceOf(SyntaxError)
  })

  test('goes through the fetch of its own time, or the one given', async () => {
    const call = callerAt(() => '/somewhere')
    const sent = answering(json({}))
    await call('/else')
    expect(sent[0]?.url).toBe('/somewhere/else')
    let through = 0
    await callerAt(() => '/somewhere', {
      send: async () => {
        through++
        return Response.json({})
      },
    })()
    expect([through, sent.length]).toEqual([1, 1])
  })

  test('made once a session has ended signs in and is sent again', async () => {
    let signedIn = false
    const asked: string[] = []
    const send = (async (url: string) => {
      asked.push(url)
      return signedIn ? Response.json({ total: 1 }) : new Response('Unauthorized', { status: 401 })
    }) as unknown as typeof fetch
    globalThis.fetch = guardedFetch(send, {
      covers: () => true,
      signedIn: async () => {},
      recover: async () => {
        signedIn = true
      },
    }) as typeof fetch
    expect(await callerOf('releases')('/stuck')).toEqual({ total: 1 })
    expect(asked).toHaveLength(2)
  })
})

describe('a refused call', () => {
  test('is thrown with its status and body', async () => {
    answering(json({ message: 'No.', times: 2 }, 409))
    const error = await refusal(callerOf('releases')(''))
    expect(error).toBeInstanceOf(Error)
    expect([error.message, error.status, error.body]).toEqual([
      'No.',
      409,
      { message: 'No.', times: 2 },
    ])
  })

  test.each([
    [{ error: 'd', title: 'c', message: 'b', detail: 'a' }, 'a'],
    [{ error: 'd', title: 'c', message: 'b' }, 'b'],
    [{ error: 'd', title: 'c' }, 'c'],
    [{ error: 'd' }, 'd'],
    [{ detail: ['a list'], message: 'b' }, 'b'],
    [{}, 'The server answered 400.'],
  ])('says %j as %s', async (body, says) => {
    answering(json(body, 400))
    expect((await refusal(callerOf('releases')(''))).message).toBe(says)
  })

  test("says the caller's own words where it gives none, or the fields the caller reads", async () => {
    answering(() => new Response('Forbidden', { status: 403 }))
    expect((await refusal(callerOf('a', { otherwise: 'Not saved.' })(''))).message).toBe(
      'Not saved.',
    )
    const otherwise = (status: number) => `Answered ${status}`
    expect((await refusal(callerOf('a', { otherwise })(''))).message).toBe('Answered 403')
    answering(json({ detail: 'a', reason: 'b' }, 400))
    expect((await refusal(callerOf('a', { reads: ['reason'] })(''))).message).toBe('b')
  })

  test('settled is a result, but one with no answer is still thrown', async () => {
    answering(json({ message: 'No.' }, 400))
    expect(await settled(callerOf('a')(''))).toEqual({
      ok: false,
      status: 400,
      message: 'No.',
      body: { message: 'No.' },
    })
    answering(json({ a: 1 }))
    expect(await settled(callerOf('a')(''))).toEqual({ ok: true, body: { a: 1 } })
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    expect(await refusal(settled(callerOf('a')('')))).toBeInstanceOf(TypeError)
  })
})

test('answered puts the body beside ok, a refusal with its words or none', async () => {
  answering(json({ items: [1] }))
  expect(await answered(callerOf('a')(''))).toEqual({ ok: true, items: [1] })
  answering(json({ title: 'No.', problems: ['x'] }, 409))
  expect(await answered(callerOf('a')(''))).toEqual({
    ok: false,
    status: 409,
    title: 'No.',
    problems: ['x'],
    message: 'No.',
  })
  answering(() => new Response('Forbidden', { status: 403 }))
  expect((await answered(callerOf('a', { otherwise: '' })(''))).message).toBeUndefined()
  expect((await answered(callerOf('a', { otherwise: notAllowedOr() })(''))).message).toBe(
    'You are not allowed to do that.',
  )
})

test('workspace-client still exports the caller', () => {
  expect(typeof exportedCaller).toBe('function')
})

const PLUGIN = join(import.meta.dir, '..', 'packages/backoffice-host/plugin')

const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const FETCH = /\bfetch\(|[=?]\s*fetch\b|\bwindow\.fetch\b/g
const BASE = /querySelector\(\s*['"`]base['"`]\s*\)/g

const uses = (source: string) => {
  const code = withoutComments(source)
  return { fetch: code.match(FETCH)?.length ?? 0, base: code.match(BASE)?.length ?? 0 }
}

/** The files that do it themselves: how often each uses `fetch` and reads `<base>`, and why. */
const ITSELF: Record<string, { fetch: number; base: number; why: string }> = {
  'addresses-dashboard.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'analytics-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'api.js': { fetch: 1, base: 1, why: 'the one way' },
  'approvals-words.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'audit-dashboard.js': { fetch: 1, base: 2, why: 'not moved yet' },
  'bundles-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'ci-access-words.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'cli-tokens-user.js': { fetch: 2, base: 0, why: 'not moved yet' },
  'cli-tokens.js': { fetch: 3, base: 1, why: 'not moved yet' },
  'comments-state.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'commerce-dashboard.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'commerce/commerce-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'commerce/picker-parts.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'connection-guard.js': {
    fetch: 2,
    base: 1,
    why: "wraps the page's fetch, and asks beneath it whether the server is back",
  },
  'content-home-dashboard.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'content-locked.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'covered-prompt.js': {
    fetch: 2,
    base: 0,
    why: 'sends a whole Request again, in the workspace just made',
  },
  'data-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'dictionary-words-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'download.js': { fetch: 1, base: 0, why: 'saves a file and its name, not JSON' },
  'email-settings.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'environment-values.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'extension-owner.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'extension-screen.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'file-body.js': {
    fetch: 1,
    base: 1,
    why: "a refusal leaves the editor's notes empty and says nothing",
  },
  'form-entries-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'forms-client.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'handover-prompt.js': { fetch: 1, base: 0, why: 'sends a whole Request again' },
  'history-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'inbox-client.js': { fetch: 5, base: 1, why: 'not moved yet' },
  'inbox-count.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'inbox-view.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'jobs-dashboard.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'live-reads.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'live-site.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'maintenance.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'markdown-preview-app.js': {
    fetch: 1,
    base: 0,
    why: "reads a header of the previewed page, which is the site's",
  },
  'media-access.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'media-jobs.js': { fetch: 1, base: 1, why: 'polled, and told apart by status' },
  'member-sign-ins.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'members-managed.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'members-source.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'notices.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'notifications-dialog.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'overview-dashboard.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'page-sharing.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'preview-member.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'publishing-contract.js': {
    fetch: 1,
    base: 1,
    why: "bundled into a site's own code, so it imports only workspace-contract.js",
  },
  'received-files-client.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'received-files-model.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'report-client.js': { fetch: 2, base: 2, why: 'not moved yet' },
  'scheduled-prompt.js': {
    fetch: 3,
    base: 0,
    why: "wraps the page's fetch, to ask before a scheduled change",
  },
  'schema-transfer-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'schema-transfer.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'seo/client.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'service-account-redirect.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'service-accounts-words.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'session-guard.js': { fetch: 2, base: 1, why: "wraps the page's fetch, to sign in again" },
  'settings-section.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'shared-code.js': {
    fetch: 1,
    base: 1,
    why: 'a count of three trees, each address made by the count',
  },
  'sign-in/sign-in-dialog.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'signed-in-devices.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'site-forms-client.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'site-search-status.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'site-searches-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'synonyms-client.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'theme-sync.js': { fetch: 2, base: 1, why: "reads the new row's key from a header" },
  'translation-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'translation-nav.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'translation-new-job.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'trusted-signers.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'tsx-editors.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'two-factor-setup.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'users-managed.js': { fetch: 3, base: 1, why: 'not moved yet' },
  'view-as.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'webhook-workflows.js': { fetch: 2, base: 1, why: 'not moved yet' },
  'workflow-client.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'workflow-designer.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'workspace-client.js': {
    fetch: 2,
    base: 0,
    why: 'a publishing answer read with its headers, and a file sent back',
  },
  'workspace-request.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'workspace-review-bar.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'workspace-review.js': { fetch: 0, base: 1, why: 'not moved yet' },
  'workspaces-list.js': { fetch: 1, base: 1, why: 'not moved yet' },
  'workspaces-page.js': { fetch: 1, base: 1, why: 'not moved yet' },
}

test('nothing in the plugin calls fetch or reads <base> but api.js and what is listed', () => {
  const found = Object.fromEntries(
    [...new Bun.Glob('**/*.js').scanSync(PLUGIN)]
      .map((file) => [file, uses(readFileSync(join(PLUGIN, file), 'utf8'))] as const)
      .filter(([, used]) => used.fetch > 0 || used.base > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  )
  const listed = Object.fromEntries(
    Object.entries(ITSELF)
      .map(([file, { fetch, base }]) => [file, { fetch, base }] as const)
      .sort(([a], [b]) => a.localeCompare(b)),
  )
  expect(found).toEqual(listed)
})

test('that check sees each way of doing it', () => {
  for (const source of [
    'await fetch(url)',
    'export const read = (fetcher = fetch) => 1',
    'ask(options.fetcher ?? fetch)',
    'const send = window.fetch.bind(window)',
  ])
    expect([source, uses(source).fetch]).toEqual([source, 1])
  expect(uses("document.querySelector('base')?.getAttribute('href')").base).toBe(1)
  expect(uses('// fetch(url)\n/* fetch(url) */ readLive(path, query, fetcher)').fetch).toBe(0)
})
