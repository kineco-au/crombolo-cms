/**
 * An approval, or a send, whose answer was lost and that is sent again with its key (story 1262):
 * it is the one there is, and decides nothing more. One not asked for so is answered as ever.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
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

/** A workspace with a page, an editor who may send it, and ways to ask. */
async function site() {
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
  return { h, editor, ask, again, stages, send: `workspaces/${key}/send` }
}

describe(`sent again with its key (${dialectUnderTest}, story 1262)`, () => {
  test('a workspace is sent once, and both are answered the same', async () => {
    const { editor, ask, again, send } = await site()
    const sent = await ask(editor, send, 'sent-by-the-editor')
    expect(sent.status, await sent.clone().text()).toBe(201)
    expect(await again(await ask(editor, send, 'sent-by-the-editor'))).toEqual({
      status: 201,
      body: await sent.json(),
    })
  })

  test('an approval doesn’t approve the next stage', async () => {
    const { h, editor, ask, again, send, stages } = await site()
    const sent = await editor.post(`${API}/${send}`, {})
    expect(sent.status, await sent.clone().text()).toBe(201)
    const approve = `approvals/workspace/${((await sent.json()) as Shown).key}/approve`
    const approved = await ask(h, approve, 'the-first-stage')
    expect(approved.status, await approved.clone().text()).toBe(200)
    expect(await stages()).toEqual(['approved', 'waiting'])
    const second = await ask(h, approve, 'the-first-stage')
    expect(await stages()).toEqual(['approved', 'waiting'])
    expect(await again(second)).toEqual({ status: 200, body: await approved.json() })
  })
})
