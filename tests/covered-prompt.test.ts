/**
 * Story 669: the back office's prompt for a covered change in Main. A refusal naming a
 * workflow asks for a workspace; Create workspace sends the same request there and switches;
 * Cancel leaves the refusal as it came.
 */
import { describe, expect, test } from 'bun:test'
import {
  asTheClientReads,
  coveredOf,
  coveredPrompt,
  nameGiven,
  PROMPT_WORDS,
  promptModel,
  writesMain,
} from '../packages/backoffice-host/plugin/covered-prompt-model.js'

const API = 'http://site.test/admin/management/api/v1/document/abc'
const refusal = () =>
  new Response(
    JSON.stringify({
      title: 'Sign-off covers this page',
      status: 409,
      operationStatus: 'Covered',
      covered: { workflow: 'Sign-off', page: 'Terms', key: 'abc' },
    }),
    { status: 409, headers: { 'content-type': 'application/problem+json' } },
  )

describe('the covered prompt (story 669)', () => {
  test('reads a covered refusal, and nothing else', () => {
    const body = { operationStatus: 'Covered', covered: { workflow: 'Sign-off', page: 'Terms' } }
    expect(coveredOf(409, body)).toEqual({ workflow: 'Sign-off', page: 'Terms' })
    expect(coveredOf(400, body)).toBeUndefined()
    expect(coveredOf(409, { operationStatus: 'Conflict' })).toBeUndefined()
    expect(coveredOf(409, undefined)).toBeUndefined()
  })

  test('its title names the workflow, and its name starts as the page', () => {
    expect(promptModel({ workflow: 'Sign-off', page: ' Terms ' })).toEqual({
      title: 'Sign-off covers this page',
      name: 'Terms',
    })
    expect(PROMPT_WORDS).toMatchObject({
      name: 'Workspace',
      create: 'Create workspace',
      cancel: 'Cancel',
    })
    expect(nameGiven('  Spring ')).toBe('Spring')
    expect(nameGiven('   ')).toBeUndefined()
    expect(nameGiven('x'.repeat(256))).toBeUndefined()
  })

  test('only writes to Main through the Management API are watched', () => {
    const put = new Request(API, { method: 'PUT', body: '{}' })
    expect(writesMain(put, null)).toBe(true)
    expect(writesMain(put, { key: 'main' })).toBe(true)
    expect(writesMain(put, { key: 'spring' })).toBe(false)
    expect(writesMain(new Request(API), null)).toBe(false)
    expect(
      writesMain(
        new Request(API, { method: 'PUT', headers: { 'Crombolo-Workspace': 'k' }, body: '{}' }),
        null,
      ),
    ).toBe(false)
    expect(
      writesMain(new Request('http://site.test/admin/crombolo/api/x', { method: 'POST' }), null),
    ).toBe(false)
  })

  test('Create workspace sends the same request there, nothing lost, then switches', async () => {
    const sent: Request[] = []
    const switched: string[] = []
    let settled: () => void = () => {}
    const prompt = coveredPrompt({
      ask: async (covered: { page: string }) => `${covered.page} changes`,
      open: async (name: string) => ({ key: `key-of-${name}` }),
      send: async (request: Request) => {
        sent.push(request)
        return new Response(null, { status: 200 })
      },
      switchTo: async (key: string) => {
        switched.push(key)
      },
      chosen: () => null,
      settle: () =>
        new Promise<void>((resolve) => {
          settled = resolve
        }),
    })
    const request = prompt.onRequest(
      new Request(API, { method: 'PUT', body: JSON.stringify({ values: ['typed'] }) }),
    )
    await request.text()
    const answer = await prompt.onResponse(refusal(), request)
    expect(answer.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.headers.get('Crombolo-Workspace')).toBe('key-of-Terms changes')
    expect(await sent[0]?.json()).toEqual({ values: ['typed'] })
    // The publish that follows a save goes to the workspace too, until the switch.
    const next = prompt.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
    expect(next.headers.get('Crombolo-Workspace')).toBe('key-of-Terms changes')
    settled()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(switched).toEqual(['key-of-Terms changes'])
    const after = prompt.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
    expect(after.headers.get('Crombolo-Workspace')).toBeNull()
  })

  test('Cancel leaves the refusal as it came, and nothing is opened', async () => {
    let opened = false
    const prompt = coveredPrompt({
      ask: async () => undefined,
      open: async () => {
        opened = true
        return { key: 'k' }
      },
      send: async () => new Response(null, { status: 200 }),
      switchTo: async () => {},
      chosen: () => null,
      settle: async () => {},
    })
    const request = prompt.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
    const answer = await prompt.onResponse(refusal(), request)
    expect(answer.status).toBe(409)
    expect(opened).toBe(false)
  })

  test('a page made in the workspace answers with its key, as the client reads it', async () => {
    const made = asTheClientReads(
      new Response(null, { status: 201, headers: { 'Umb-Generated-Resource': 'new-key' } }),
    )
    expect(made.status).toBe(201)
    expect(await made.text()).toBe('new-key')
  })
})
