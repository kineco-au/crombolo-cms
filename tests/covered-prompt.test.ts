/**
 * Story 669: the back office's prompt for a covered change in Main. A refusal naming a
 * workflow asks for a workspace; Create workspace sends the same request there and switches;
 * Cancel leaves the refusal as it came. Story 671: *Publish without approval*, offered where
 * the server says it may be, sends it to Main again, saying so. Story 672: an administrator's
 * asks for a reason first, which goes with it.
 */
import { describe, expect, test } from 'bun:test'
import {
  asTheClientReads,
  coveredOf,
  coveredPrompt,
  nameGiven,
  PROMPT_WORDS,
  promptModel,
  reasonGiven,
  WITHOUT_APPROVAL,
  WITHOUT_APPROVAL_HEADER,
  WITHOUT_APPROVAL_REASON_HEADER,
  withReason,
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
    expect(coveredOf(409, body)).toEqual({
      workflow: 'Sign-off',
      page: 'Terms',
      maySkip: false,
      mayOverride: false,
    })
    expect(coveredOf(409, { ...body, covered: { ...body.covered, maySkip: true } })).toEqual({
      workflow: 'Sign-off',
      page: 'Terms',
      maySkip: true,
      mayOverride: false,
    })
    expect(coveredOf(400, body)).toBeUndefined()
    expect(coveredOf(409, { operationStatus: 'Conflict' })).toBeUndefined()
    expect(coveredOf(409, undefined)).toBeUndefined()
  })

  test('story 703: titled New workspace, its info box names the workflow, its name starts as the page', () => {
    expect(promptModel({ workflow: 'Sign-off', page: ' Terms ', maySkip: false })).toEqual({
      title: 'New workspace',
      info: 'Sign-off covers this page, so this change needs a new workspace.',
      inWorkspace: true,
      name: 'Terms',
      maySkip: false,
      needsReason: false,
    })
    expect(promptModel({ workflow: 'Sign-off', page: 'Terms', maySkip: true }).maySkip).toBe(true)
    expect(PROMPT_WORDS.skip).toBe('Publish without approval')
    expect(PROMPT_WORDS).toMatchObject({
      name: 'Workspace',
      create: 'Create workspace',
      cancel: 'Cancel',
    })
    expect(nameGiven('  Spring ')).toBe('Spring')
    expect(nameGiven('   ')).toBeUndefined()
    expect(nameGiven('x'.repeat(256))).toBeUndefined()
  })

  test('where Main takes changes only from a workspace, its info box says so and it offers no skip', () => {
    const body = {
      operationStatus: 'Covered',
      covered: { workspaceOnly: true, page: 'Terms', key: 'abc', mayOverride: true },
    }
    const covered = coveredOf(409, body)
    expect(covered).toEqual({
      workspaceOnly: true,
      page: 'Terms',
      maySkip: false,
      mayOverride: false,
    })
    expect(promptModel(covered)).toEqual({
      title: 'New workspace',
      info: 'Main takes changes only from a workspace, so this change needs a new workspace.',
      inWorkspace: true,
      name: 'Terms',
      maySkip: false,
      needsReason: false,
    })
    const media = coveredOf(409, { ...body, covered: { ...body.covered, kind: 'media' } })
    expect(promptModel(media).info).toBe(
      'Main takes changes only from a workspace, so this change needs a new workspace.',
    )
    // Story 703: a workflow covering it too is the reason given.
    const both = coveredOf(409, { ...body, covered: { ...body.covered, workflow: 'Sign-off' } })
    expect(both).toMatchObject({ workspaceOnly: true, workflow: 'Sign-off', maySkip: false })
    expect(promptModel(both).info).toBe(
      'Sign-off covers this page, so this change needs a new workspace.',
    )
  })

  test('story 906: a member type is in no workspace, so none is offered: a reason, or nothing to ask', () => {
    const body = {
      operationStatus: 'Covered',
      covered: { workflow: 'Review', page: 'Patient', key: 'k', kind: 'types', mainOnly: true },
    }
    expect(coveredOf(409, body)).toBeUndefined()
    const covered = coveredOf(409, { ...body, covered: { ...body.covered, mayOverride: true } })
    expect(covered).toMatchObject({ mainOnly: true, mayOverride: true })
    const asked = promptModel(covered)
    expect(asked).toMatchObject({
      title: 'Publish without approval',
      inWorkspace: false,
      needsReason: true,
    })
    expect(asked.info).toStartWith('Review covers')
    expect(asked.info).not.toContain('workspace')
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

  test('Publish without approval sends it to Main again, and the publish after it too (story 671)', async () => {
    const sent: Request[] = []
    let opened = false
    let settled: () => void = () => {}
    const prompt = coveredPrompt({
      ask: async () => WITHOUT_APPROVAL,
      open: async () => {
        opened = true
        return { key: 'k' }
      },
      send: async (request: Request) => {
        sent.push(request)
        return new Response(null, { status: 200 })
      },
      switchTo: async () => {},
      chosen: () => null,
      settle: () =>
        new Promise<void>((resolve) => {
          settled = resolve
        }),
    })
    const request = prompt.onRequest(
      new Request(API, { method: 'PUT', body: JSON.stringify({ values: ['typed'] }) }),
    )
    const answer = await prompt.onResponse(refusal(), request)
    expect(answer.status).toBe(200)
    expect(opened).toBe(false)
    expect(sent[0]?.headers.get(WITHOUT_APPROVAL_HEADER)).toBe('true')
    expect(sent[0]?.headers.get('Crombolo-Workspace')).toBeNull()
    expect(await sent[0]?.json()).toEqual({ values: ['typed'] })
    const next = prompt.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
    expect(next.headers.get(WITHOUT_APPROVAL_HEADER)).toBe('true')
    settled()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const after = prompt.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
    expect(after.headers.get(WITHOUT_APPROVAL_HEADER)).toBeNull()
  })

  test('an administrator where the skip is not offered is asked a reason (story 672)', () => {
    const body = {
      operationStatus: 'Covered',
      covered: { workflow: 'Sign-off', page: 'Terms', mayOverride: true },
    }
    const covered = coveredOf(409, body)
    expect(covered).toMatchObject({ maySkip: false, mayOverride: true })
    expect(promptModel(covered as NonNullable<typeof covered>)).toMatchObject({
      maySkip: true,
      needsReason: true,
    })
    // A publisher's skip, where the workflows allow it, needs no reason.
    expect(
      promptModel({ workflow: 'Sign-off', page: 'Terms', maySkip: true, mayOverride: false }),
    ).toMatchObject({ maySkip: true, needsReason: false })
    expect(PROMPT_WORDS.reason).toBe('Reason')
    expect(reasonGiven('  Recall ')).toBe('Recall')
    expect(reasonGiven('   ')).toBeUndefined()
  })

  test('the reason goes with the write to Main and the publish after it (story 672)', async () => {
    const sent: Request[] = []
    let settled: () => void = () => {}
    const prompt = coveredPrompt({
      ask: async () => withReason('Product recall, café'),
      open: async () => ({ key: 'k' }),
      send: async (request: Request) => {
        sent.push(request)
        return new Response(null, { status: 200 })
      },
      switchTo: async () => {},
      chosen: () => null,
      settle: () =>
        new Promise<void>((resolve) => {
          settled = resolve
        }),
    })
    const request = prompt.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
    expect((await prompt.onResponse(refusal(), request)).status).toBe(200)
    expect(sent[0]?.headers.get(WITHOUT_APPROVAL_HEADER)).toBe('true')
    const said = sent[0]?.headers.get(WITHOUT_APPROVAL_REASON_HEADER) ?? ''
    expect(decodeURIComponent(said)).toBe('Product recall, café')
    const next = prompt.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
    expect(decodeURIComponent(next.headers.get(WITHOUT_APPROVAL_REASON_HEADER) ?? '')).toBe(
      'Product recall, café',
    )
    settled()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const after = prompt.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
    expect(after.headers.get(WITHOUT_APPROVAL_REASON_HEADER)).toBeNull()
  })

  test('a page made in the workspace answers with its key, as the client reads it', async () => {
    const made = asTheClientReads(
      new Response(null, { status: 201, headers: { 'Umb-Generated-Resource': 'new-key' } }),
    )
    expect(made.status).toBe(201)
    expect(await made.text()).toBe('new-key')
  })
})

describe('the covered prompt for a kind (story 684)', () => {
  const OWN = 'http://site.test/admin/crombolo/api'

  test('a kind is read, and titles the prompt with its words', () => {
    const body = {
      operationStatus: 'Covered',
      covered: { workflow: 'Brand', page: 'Logo', kind: 'media', mayOverride: true },
    }
    expect(coveredOf(409, body)).toEqual({
      workflow: 'Brand',
      page: 'Logo',
      maySkip: false,
      mayOverride: true,
      kind: 'media',
    })
    const info = (kind: string) =>
      promptModel({ workflow: 'Brand', page: 'x', maySkip: false, kind }).info
    expect(['media', 'library', 'types', 'settings'].map(info)).toEqual([
      'Brand covers Media, so this change needs a new workspace.',
      'Brand covers Library, so this change needs a new workspace.',
      'Brand covers Types and code, so this change needs a new workspace.',
      'Brand covers Settings, so this change needs a new workspace.',
    ])
    expect(info('other')).toBe('Brand covers this page, so this change needs a new workspace.')
  })

  test("the back office's own writes of types and code and settings are watched too", () => {
    for (const path of ['types', 'forms/contact', 'seo/settings', 'synonyms', 'media-access/k'])
      expect(writesMain(new Request(`${OWN}/${path}`, { method: 'PUT', body: '{}' }), null)).toBe(
        true,
      )
    expect(writesMain(new Request(`${OWN}/types`), null)).toBe(false)
    expect(writesMain(new Request(`${OWN}/workspaces`, { method: 'POST', body: '{}' }), null)).toBe(
      false,
    )
  })

  test('Create workspace sends an own route again, in the workspace', async () => {
    const sent: Request[] = []
    const prompt = coveredPrompt({
      ask: async () => 'Rename',
      open: async (name: string) => ({ key: `key-of-${name}` }),
      send: async (request: Request) => {
        sent.push(request)
        return new Response(null, { status: 200 })
      },
      switchTo: async () => {},
      chosen: () => null,
      settle: async () => {},
    })
    const request = prompt.onRequest(
      new Request(`${OWN}/seo/settings`, { method: 'PUT', body: '{"siteName":"Harbour"}' }),
    )
    const refused = new Response(
      JSON.stringify({
        title: 'Brand covers Settings',
        status: 409,
        operationStatus: 'Covered',
        covered: { workflow: 'Brand', page: 'Settings', key: null, kind: 'settings' },
      }),
      { status: 409, headers: { 'content-type': 'application/problem+json' } },
    )
    expect((await prompt.onResponse(refused, request)).status).toBe(200)
    expect(sent[0]?.headers.get('Crombolo-Workspace')).toBe('key-of-Rename')
    expect(await sent[0]?.json()).toEqual({ siteName: 'Harbour' })
  })
})
