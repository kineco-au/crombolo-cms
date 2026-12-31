/**
 * An approval, or a send, whose answer was lost and that is sent again with its key (story 1262):
 * it is the one there is, and decides nothing more. One not asked for so is answered as ever.
 */
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { ContentTypeRepository } from '@crombolo/data'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'

setDefaultTimeout(120_000)

const API = `${BACKOFFICE}/crombolo/api`
const closing: Array<() => Promise<unknown>> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const TWO_STAGES = {
  'components/workflows/legal.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'
export const legal = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [contentPage] },
  stages: [
    { alias: 'first', name: 'First', approvers: ['admin'], sendBack: 'editor', next: ['second'] },
    { alias: 'second', name: 'Second', approvers: ['admin'], sendBack: 'editor' },
  ],
})
`,
}

interface Shown {
  key: string
  state: string
  workflows: Array<{ stages: Array<{ state: string }> }>
}

test(`sent again with its key, it decides nothing more (${dialectUnderTest}, story 1262)`, async () => {
  const { h, close } = await contentSite({}, TWO_STAGES)
  closing.push(close)
  const editor = await signInAsGroup(h, 'editor')
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const opened = await editor.post(`${API}/workspaces`, { name: 'Spring' })
  const { key } = (await opened.json()) as { key: string }
  const page = await editor.call(`${V1}/document`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
    body: JSON.stringify({
      documentType: { id: type },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Spring' }],
    }),
  })
  expect(page.status, await page.clone().text()).toBe(201)
  const ask = (who: typeof h, path: string, job: string) =>
    who.call(`${API}/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        prefer: 'respond-async',
        'crombolo-job': job,
      },
      body: '{}',
    })
  const again = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(202)
    return ((await response.json()) as { answer?: { status: number; body: Shown } }).answer
  }
  const stages = async () =>
    (
      await h.json<{ request: Shown }>(`${API}/workspaces/${key}/request`)
    ).request.workflows[0]?.stages.map((stage) => stage.state)

  const send = `workspaces/${key}/send`
  const sent = await ask(editor, send, 'sent-by-the-editor')
  expect(sent.status, await sent.clone().text()).toBe(201)
  const request = (await sent.json()) as Shown
  expect(await again(await ask(editor, send, 'sent-by-the-editor'))).toEqual({
    status: 201,
    body: request,
  })

  const approve = `approvals/workspace/${request.key}/approve`
  const approved = await ask(h, approve, 'the-first-stage')
  expect(approved.status, await approved.clone().text()).toBe(200)
  expect(await stages()).toEqual(['approved', 'waiting'])
  expect(await again(await ask(h, approve, 'the-first-stage'))).toEqual({
    status: 200,
    body: await approved.json(),
  })
  expect(await stages()).toEqual(['approved', 'waiting'])
})
