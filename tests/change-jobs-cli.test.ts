/**
 * What a command publishes, undoes and stages on a hosted site is waited for as a job (story
 * 1257): behind a proxy that gives up on a silent answer, and through the site's restart.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { answerOf } from '../packages/cli/src/support/change-jobs.ts'
import { dialectUnderTest } from './support/db.ts'
import { deviceToken } from './support/device-sign-in.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { workingFor } from './support/slow-work.ts'
import { undoneByCommand } from './support/undone.ts'

setDefaultTimeout(180_000)

const API = `${BACKOFFICE}/crombolo/api`
const closing: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

const LEGAL = {
  'components/workflows/legal.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'
export const legal = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: true,
  selfApproval: 'allowed',
  stages: [{ alias: 'legal', name: 'Legal stage', approvers: ['admin'], sendBack: 'editor' }],
})
`,
}

async function site(files?: Record<string, string>) {
  // On a file, so that a look at a job isn't held behind its work on SQLite.
  const folder = mkdtempSync(join(tmpdir(), 'change-jobs-cli-'))
  closing.push(() => rmSync(folder, { recursive: true, force: true }))
  const s = await hostedContent(
    { sqliteFile: join(folder, 'site.sqlite') },
    { access: 'all', ...(files ? { files } : {}) },
  )
  closing.push(s.close)
  const type = (await new ContentTypeRepository(s.db).byAlias('contentPage'))?.key
  const made = await s.h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: null,
    ...saved('Home'),
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const page = made.headers.get('umb-generated-resource') as string
  // Where a workflow covers it, it stays a draft.
  if (!files) {
    const live = await s.h.put(`${V1}/document/${page}/publish`, { publishSchedules: [] })
    expect(live.status, await live.clone().text()).toBe(200)
  }
  const workspace = async (name: string) => {
    const opened = await s.h.post(`${API}/workspaces`, { name })
    const { key } = (await opened.json()) as { key: string }
    const edited = await s.h.call(`${V1}/document/${page}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify(saved(name)),
    })
    expect(edited.status, await edited.clone().text()).toBe(200)
  }
  const title = async () =>
    (await s.h.json<{ variants: Array<{ name: string }> }>(`${V1}/document/${page}`)).variants[0]
      ?.name
  const changeId = async (name: string) =>
    (await s.h.json<{ items: Array<{ id: string; name: string }> }>(`${API}/changes`)).items.find(
      (one) => one.name === name,
    )?.id as string
  return { ...s, workspace, title, changeId }
}

/** Each publish stays this long before it commits, and each undo while its change is filled. */
const slow = (s: HostedContent, ms: number, over?: () => boolean) =>
  closing.push(
    atStopPoints((at) =>
      at === 'publish:all-written' || at === 'staging:part-written'
        ? workingFor(s.db, ms, over)
        : undefined,
    ),
  )

const isLook = (request: Request) => request.url.includes('/changes/jobs/')

/** A proxy that answers for a site which has said nothing for so long. */
const givesUpAfter = (s: HostedContent, ms: number) => {
  let gaveUp = 0
  s.between.before = async (request) => {
    const answered = await Promise.race([
      s.h.server.fetch(request.clone() as Request),
      Bun.sleep(ms).then(() => undefined),
    ])
    if (answered) return answered
    gaveUp++
    return new Response('<h1>Gateway Timeout</h1>', { status: 504 })
  }
  return () => gaveUp
}

/** What the site offers is asked of it once: on SQLite that waits for a publish under way. */
function offersKept(s: HostedContent) {
  let kept: Response | undefined
  s.between.before = async (request) => {
    if (new URL(request.url).pathname !== REMOTE_DISCOVERY_PATH) return undefined
    kept ??= await s.h.server.fetch(request.clone() as Request)
    return kept.clone() as Response
  }
}

/** A site from before jobs, by what it says that it offers. */
function withoutJobs(s: HostedContent) {
  s.between.before = async (request) => {
    if (new URL(request.url).pathname !== REMOTE_DISCOVERY_PATH) return undefined
    const found = (await (await s.h.server.fetch(request.clone() as Request)).json()) as {
      capabilities: string[]
    }
    return Response.json({
      ...found,
      capabilities: found.capabilities.filter((one) => one !== 'change-jobs'),
    })
  }
}

const json = ['-o', 'json']

describe(`a command that waits for a job (${dialectUnderTest}, story 1257)`, () => {
  test('behind a proxy that gives up, a publish and an undo end as they do without one', async () => {
    const s = await site()
    await s.workspace('Spring')
    const plain = await s.ok('workspace', 'publish', 'Spring', '--yes')
    await undoneByCommand((args) => s.run(...args), await s.changeId('Spring'))
    expect(await s.title()).toBe('Home')

    await s.workspace('Summer')
    slow(s, 4000)
    const gaveUp = givesUpAfter(s, 2500)
    const ran = await s.run('workspace', 'publish', 'Summer', '--yes')
    expect(ran.code, ran.err).toBe(0)
    expect(ran.out).toBe(plain.out.replaceAll('Spring', 'Summer'))
    expect(ran.err).toContain('publishing…')
    expect(await s.title()).toBe('Summer')
    const undone = await s.run('revert', await s.changeId('Summer'), '--yes', ...json)
    expect(undone.code, undone.err).toBe(0)
    expect(undone.err).toContain('reverting…')
    expect(await s.title()).toBe('Summer')
    const { undoWorkspace } = JSON.parse(undone.out) as { undoWorkspace: string }
    const back = await s.run('changes', 'publish', undoWorkspace, '--yes')
    expect(back.code, back.err).toBe(0)
    expect(back.err).toContain('publishing…')
    expect(await s.title()).toBe('Home')
    expect(gaveUp()).toBe(0)
  })

  test('so do a last approval and a send past every approval (story 1262)', async () => {
    const s = await site(LEGAL)
    const past = ['--without-approval', 'legal']
    const me = await deviceToken(s.h)
    await s.workspace('Spring')
    const sent = await s.ok('workspace', 'send', 'Spring', ...past)
    await s.workspace('Summer')
    await s.ok('workspace', 'send', 'Summer')
    const unattended = await s.run('approvals', 'approve', 'Summer')
    expect(unattended.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(unattended.err).not.toContain('publishing…')
    const approved = await s.runAs(me, 'approvals', 'approve', 'Summer')
    expect(approved.code, approved.err).toBe(0)
    expect(await s.title()).toBe('Summer')

    slow(s, 4000)
    const gaveUp = givesUpAfter(s, 2500)
    const untimed = (out: string) => out.replace(/\d{4}-\d\d-\d\d \d\d:\d\d/g, 'then')
    await s.workspace('Autumn')
    const sending = await s.run('workspace', 'send', 'Autumn', ...past)
    expect(sending.code, sending.err).toBe(0)
    expect(untimed(sending.out)).toBe(untimed(sent.out).replaceAll('Spring', 'Autumn'))
    expect(sending.err).toContain('publishing…')
    await s.workspace('Winter')
    await s.ok('workspace', 'send', 'Winter')
    const approving = await s.runAs(me, 'approvals', 'approve', 'Winter')
    expect(approving.code, approving.err).toBe(0)
    expect(untimed(approving.out)).toBe(untimed(approved.out).replaceAll('Summer', 'Winter'))
    expect(approving.err).toContain('publishing…')
    expect(await s.title()).toBe('Winter')
    expect(gaveUp()).toBe(0)
  })

  test('answers lost on the way are asked for again, and the work is done once', async () => {
    const s = await site()
    await s.workspace('Spring')
    slow(s, 8000)
    let begun = 0
    let looks = 0
    s.between.before = async (request) => {
      if (isLook(request))
        // As the site restarts: nothing it knows, then nobody there, then it answers.
        return ++looks === 1
          ? Response.json({ status: 404, title: 'There is no such job' }, { status: 404 })
          : looks === 2
            ? new Response('Bad gateway', { status: 502 })
            : undefined
      if (!request.url.endsWith('/publish') || request.method !== 'POST') return undefined
      const answered = await s.h.server.fetch(request.clone() as Request)
      return ++begun === 1 ? new Response('', { status: 504 }) : answered
    }
    const ran = await s.run('workspace', 'publish', 'Spring', '--yes', ...json)
    expect(ran.code, ran.err).toBe(0)
    expect(ran.err).toContain('The connection was lost. Trying to reconnect…')
    expect(begun).toBe(2)
    expect(looks).toBeGreaterThan(2)
    expect(JSON.parse(ran.out)).toMatchObject({
      published: true,
      changeId: await s.changeId('Spring'),
    })
    const { items } = await s.h.json<{ items: Array<{ name: string }> }>(`${API}/changes`)
    expect(items.filter(({ name }) => name === 'Spring')).toHaveLength(1)
  })

  test('past its limit it says that the work goes on, and `jobs` shows how it went', async () => {
    const s = await site()
    await s.workspace('Spring')
    offersKept(s)
    let seen = false
    slow(s, 60_000, () => seen)
    const ran = await s.run('workspace', 'publish', 'Spring', '--yes', '--timeout', '1')
    expect(ran.code).toBe(ERROR_KINDS.timeout.exitCode)
    const id = /crombolo jobs show ([0-9a-f]{8}) --profile prod/.exec(ran.err)?.[1] as string
    expect(ran.err).toContain('Still running on prod › production (main).')
    const running = await s.ok('jobs', 'show', id, ...json)
    expect(JSON.parse(running.out)).toMatchObject({ name: 'changes.publish', state: 'running' })
    seen = true
    while (JSON.parse((await s.ok('jobs', 'show', id, ...json)).out).state === 'running')
      await Bun.sleep(200)
    expect(await s.title()).toBe('Spring')
    const ended = JSON.parse((await s.ok('jobs', 'show', id, ...json)).out)
    expect(ended).toMatchObject({ state: 'succeeded', change: await s.changeId('Spring') })
    const listed = JSON.parse((await s.ok('jobs', 'list', '--limit', '1', ...json)).out)
    expect(listed.items).toHaveLength(1)
    expect(listed.items[0].id).toBe(ended.id)
    expect((await s.ok('jobs', 'list')).out).toContain('changes.publish')

    const again = await s.run('jobs', 'retry', id)
    expect(again.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(again.err).toContain('is not run again as a job')
    const dropped = await s.run('jobs', 'drop', id)
    expect(dropped.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(dropped.err).toContain('cannot be dropped')
  })

  test('a site without jobs is waited for as before, and an undo cut off says so', async () => {
    const s = await site()
    await s.workspace('Spring')
    await s.ok('workspace', 'publish', 'Spring', '--yes')
    let asked = ''
    s.between.after = (request, answer) => {
      asked = request.headers.get('prefer') ?? asked
      return request.method === 'POST' && request.url.endsWith('/revert')
        ? new Response('', { status: 504 })
        : answer
    }
    withoutJobs(s)
    const ran = await s.run('revert', await s.changeId('Spring'), '--yes')
    expect(ran.code).toBe(ERROR_KINDS.timeout.exitCode)
    expect(ran.err).toContain('It may still be reverting the change there.')
    expect(ran.err).toContain('crombolo changes --profile prod')
    expect(asked).toBe('')
  })

  test('one that fails with nothing to say is said to have failed', async () => {
    const s = await site()
    await s.workspace('Spring')
    closing.push(
      atStopPoints((at) => {
        if (at === 'publish:all-written') throw new Error('Stopped by the test')
      }),
    )
    const ran = await s.run('workspace', 'publish', 'Spring', '--yes')
    expect(ran.code, ran.err).toBe(ERROR_KINDS.unavailable.exitCode)
    expect(ran.err).toContain('The job failed')
    expect(await s.title()).toBe('Home')
  })

  test('what the site refuses is refused as before', async () => {
    const s = await site()
    await s.workspace('Spring')
    await s.workspace('Summer')
    await s.ok('workspace', 'publish', 'Summer', '--yes')
    const ran = await s.run('workspace', 'publish', 'Spring', '--yes')
    withoutJobs(s)
    const before = await s.run('workspace', 'publish', 'Spring', '--yes')
    expect(before.code).toBeGreaterThan(0)
    expect({ code: ran.code, out: ran.out }).toEqual({ code: before.code, out: before.out })
    expect(await s.title()).toBe('Summer')
  })
})

test('a job’s answer with no body is read as an empty one (story 1257)', async () => {
  const job = { id: 'a', kind: 'publish', stage: null, progress: null } as const
  const read = (state: 'done' | 'refused', status: number) =>
    answerOf(
      { ...job, state, requestedBy: 'A', createdAt: '', answer: { status, body: null } },
      async () => '',
    )
  for (const [state, status] of [
    ['done', 200],
    ['done', 204],
    ['refused', 401],
  ] as const) {
    const answer = await read(state, status)
    expect([answer.status, await answer.text()]).toEqual([status, ''])
  }
})
