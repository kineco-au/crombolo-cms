/**
 * Story 600: a job shared as it is sent. Whom it is shared with, people and user groups, are
 * members of its workspace from the start, from a file or a service; the last choice for each
 * language is offered, and used, next time. A job back for review is in the Inbox of its
 * sender and everyone it is shared with until it is merged, discarded or cancelled, then Done.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TranslationConnector } from '@crombolo/core'
import { ContentTypeRepository, DbDate, UserGroupRepository, UserRepository } from '@crombolo/data'
import type { JobDetail, JobList, Sent } from '@crombolo/server'
import { sampleTranslation } from '@crombolo/translation-sample'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api/translation`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/note.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
  },
})
`,
  'components/content-types/note.tsx': 'export default () => <main />\n',
}

interface Listed {
  total: number
  counts: Record<string, number>
  items: Array<{
    kind: string
    key: string
    name: string
    service: string | null
    state: string
    pages: number
    problems: number
    sharedWith: Array<{ kind: string; name: string }>
  }>
}

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function site(translation?: TranslationConnector, config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'translation-sharing-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
      ...(translation ? { translation } : {}),
      ...config,
    },
  })
  open.push(h)
  const db = h.server.db
  const as = (who: Harness) => ({
    send: (method: string, path: string, body?: unknown) =>
      who.call(path, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    inbox: async (query: string) => {
      const response = await who.call(`${INBOX}?${query}`)
      expect(response.status, await response.clone().text()).toBe(200)
      return (await response.json()) as Listed
    },
  })
  const admin = as(h)
  const ok = async <T>(answer: Promise<Response>): Promise<T> => {
    const response = await answer
    const text = await response.text()
    expect(response.status, text).toBeLessThan(300)
    return (text ? JSON.parse(text) : undefined) as T
  }
  const says = async (status: number, answer: Promise<Response>): Promise<string> => {
    const response = await answer
    const text = await response.text()
    expect(response.status, text).toBe(status)
    return (JSON.parse(text) as { message: string }).message
  }
  for (const [isoCode, name] of [
    ['fr-FR', 'French'],
    ['de-DE', 'German'],
  ])
    await ok(
      admin.send('POST', `${V1}/language`, {
        isoCode,
        name,
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
  const typeKey = (await new ContentTypeRepository(db).byAlias('note'))?.key as string
  const page = async (name: string) => {
    const created = await admin.send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: 'en-US', segment: null, value: 'Harbour' }],
      variants: [{ culture: 'en-US', segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const person = async (group: string, email: string) => {
    const signed = await signInAsGroup(h, group, email)
    open.push(signed)
    const key = (await new UserRepository(db).byEmail(email))?.key as string
    return { ...as(signed), key }
  }
  const groupKey = async (alias: string) =>
    (await new UserGroupRepository(db).byAlias(alias))?.key as string
  const show = (id: string) => ok<JobDetail>(admin.send('GET', `${API}/jobs/${id}`))
  const members = async (workspace: string) => {
    const id = Number(
      (
        await db.q
          .selectFrom('workspace')
          .select('id')
          .where('key', '=', workspace)
          .executeTakeFirstOrThrow()
      ).id,
    )
    const [people, groups] = await Promise.all([
      db.q
        .selectFrom('workspace_member')
        .select('user_key')
        .where('workspace_id', '=', id)
        .execute(),
      db.q
        .selectFrom('workspace_group')
        .select('group_key')
        .where('workspace_id', '=', id)
        .execute(),
    ])
    return {
      people: people.map((r) => String(r.user_key).toLowerCase()).sort(),
      groups: groups.map((r) => String(r.group_key).toLowerCase()),
    }
  }
  /** Gives a file job its file back, every text translated. */
  const giveBack = async (id: string) => {
    const file = await (await admin.send('GET', `${API}/jobs/${id}/file`)).text()
    const translated = file.replace(
      /<source[^>]*>([\s\S]*?)<\/source>/g,
      '$&<target>FR $1</target>',
    )
    return ok<JobDetail>(admin.send('POST', `${API}/jobs/${id}/file`, { file: translated }))
  }
  const settle = async () => {
    for (let round = 0; round < 250; round++) {
      await h.server.backgroundJobs.runDue()
      const busy = await db.q
        .selectFrom('job')
        .select('id')
        .where((eb) =>
          eb.or([
            eb('state', '=', 'running'),
            eb.and([
              eb('state', '=', 'queued'),
              eb('next_attempt_at', '<=', DbDate.toDb(new Date())),
            ]),
          ]),
        )
        .executeTakeFirst()
      if (!busy) return
      await Bun.sleep(20)
    }
    throw new Error('The background jobs did not settle.')
  }
  const told = async () =>
    (await db.q.selectFrom('cache_instruction').select('id').where('kind', '=', 'inbox').execute())
      .length
  return { h, db, admin, ok, says, page, person, groupKey, show, members, giveBack, settle, told }
}

const lower = (key: string) => key.toLowerCase()

describe(`a job shared as it is sent (${dialectUnderTest})`, () => {
  test('from a service: members of its workspace from the start, and in their Inbox until merged', async () => {
    const s = await site(sampleTranslation())
    const grace = await s.person('writer', 'grace@example.com')
    const ed = await s.person('editor', 'ed@example.com')
    const tom = await s.person('translator', 'tom@example.com')
    const editors = await s.groupKey('editor')
    const key = await s.page('Ferries')

    const sent = await s.ok<Sent>(
      s.admin.send('POST', `${API}/jobs`, {
        pages: [key],
        to: ['fr-FR'],
        via: 'service',
        share: [{ user: grace.key }, 'editor'],
      }),
    )
    const id = sent.jobs[0]?.id as string
    expect(sent.jobs[0]?.sharedWith.map((s) => [s.kind, s.name])).toEqual([
      ['user', 'grace@example.com'],
      ['group', 'Editors'],
    ])
    expect(sent.jobs[0]?.returnedAt).toBeNull()
    expect((await grace.inbox('kind=translation&show=you')).total).toBe(0)

    const before = await s.told()
    await s.settle()
    expect(await s.told()).toBeGreaterThan(before)
    const came = await s.show(id)
    expect(came.state).toBe('review')
    expect(came.returnedAt).toBeString()
    expect(await s.members(came.workspace?.key as string)).toEqual({
      people: [lower(grace.key)],
      groups: [lower(editors)],
    })

    for (const who of [s.admin, grace, ed]) {
      const listed = await who.inbox('kind=translation&show=you')
      expect(listed.items).toEqual([
        expect.objectContaining({
          kind: 'translation',
          key: id,
          service: 'Sample translation',
          state: 'review',
          pages: 1,
          problems: 0,
        }),
      ])
      expect(listed.counts.translation).toBe(1)
    }
    expect((await tom.inbox('kind=translation&show=you')).total).toBe(0)
    // The count on the Inbox's tab, and its first page, hold it too.
    const waiting = await grace.inbox('skip=0&take=25')
    expect(waiting.items.map((item) => item.kind)).toContain('translation')
    // Grace sees the job she is shared with, though she could not have sent it.
    expect((await grace.send('GET', `${API}/jobs/${id}`)).status).toBe(200)

    const merging = await s.told()
    await s.ok(s.admin.send('POST', `${WORKSPACES}/${came.workspace?.key}/merge`, {}))
    expect(await s.told()).toBeGreaterThan(merging)
    expect((await grace.inbox('kind=translation&show=you')).total).toBe(0)
    const done = await grace.inbox('kind=translation&show=done')
    expect(done.items).toEqual([expect.objectContaining({ key: id, state: 'done' })])
    expect((await tom.inbox('kind=translation&show=done')).total).toBe(0)
    // Everything is every job that came back that the reader may open.
    expect(
      (await s.admin.inbox('kind=translation&show=everything')).items.map((i) => i.key),
    ).toEqual([id])
  }, 90_000)

  test('from a file: the last choice for each language is offered and used next time', async () => {
    const s = await site()
    const grace = await s.person('writer', 'grace@example.com')
    const [first, second, third] = [
      await s.page('Ferries'),
      await s.page('Harbour'),
      await s.page('Quay'),
    ]
    const send = (body: Record<string, unknown>) =>
      s.ok<Sent>(s.admin.send('POST', `${API}/jobs`, body))

    const one = (await send({ pages: [first], to: ['fr-FR'], share: ['grace@example.com'] }))
      .jobs[0] as JobDetail
    const listed = await s.ok<JobList>(s.admin.send('GET', `${API}/jobs`))
    expect(listed.sharing).toEqual({
      'fr-FR': [{ kind: 'user', key: lower(grace.key), name: 'grace@example.com' }],
    })
    const again = await send({ pages: [second], to: ['fr-FR', 'de-DE'] })
    const into = (iso: string) => again.jobs.find((job) => job.language === iso)
    expect(into('fr-FR')?.sharedWith.map((s) => s.name)).toEqual(['grace@example.com'])
    expect(into('de-DE')?.sharedWith).toEqual([])
    // Shared with nobody, it is remembered so.
    await send({ pages: [third], to: ['fr-FR'], share: [] })
    expect((await s.ok<JobList>(s.admin.send('GET', `${API}/jobs`))).sharing['fr-FR']).toEqual([])

    const came = await s.giveBack(one.id)
    expect(came.state).toBe('review')
    expect((await s.members(came.workspace?.key as string)).people).toEqual([lower(grace.key)])
    const back = await grace.inbox('kind=translation&show=you')
    expect(back.items).toEqual([
      expect.objectContaining({ key: one.id, service: null, pages: 1, problems: 0 }),
    ])

    await s.ok(s.admin.send('DELETE', `${WORKSPACES}/${came.workspace?.key}`))
    expect((await grace.inbox('kind=translation&show=you')).total).toBe(0)
    expect((await grace.inbox('kind=translation&show=done')).items).toEqual([
      expect.objectContaining({ key: one.id, state: 'sent' }),
    ])
    await s.ok(s.admin.send('POST', `${API}/jobs/${one.id}/cancel`))
    expect((await grace.inbox('kind=translation&show=done')).items).toEqual([
      expect.objectContaining({ key: one.id, state: 'cancelled' }),
    ])
  }, 90_000)

  test('refuses whom it cannot find, or cannot tell apart', async () => {
    const s = await site()
    const key = await s.page('Ferries')
    const send = (share: unknown) =>
      s.admin.send('POST', `${API}/jobs`, { pages: [key], to: ['fr-FR'], share })
    expect(await s.says(404, send(['nobody@example.com']))).toBe(
      'There is no user or user group "nobody@example.com".',
    )
    expect(await s.says(404, send([{ group: crypto.randomUUID() }]))).toContain(
      'There is no user group',
    )
    expect(await s.says(400, send('editor'))).toBe(
      'share must be a list of people and user groups.',
    )
    expect(await s.says(400, send([{ user: 'a', group: 'b' }]))).toBe(
      'share must be a list of people and user groups.',
    )
    // A person called what a group is.
    await s.person('writer', 'namesake@example.com')
    await s.db.q
      .updateTable('user_account')
      .set({ user_name: 'Editors' })
      .where('email', '=', 'namesake@example.com')
      .execute()
    expect(await s.says(400, send(['Editors']))).toContain('names more than one')
  }, 60_000)
})

describe(`sharing and the Inbox from the command line, with --profile (${dialectUnderTest})`, () => {
  test('send --share shares it, show says with whom, and inbox --kind translation lists it', async () => {
    const s = await site(sampleTranslation(), {
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'all',
      },
    })
    await s.person('writer', 'grace@example.com')
    const key = await s.page('Ferries')
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'translation-sharing-hosted-'))
    dirs.push(dir)
    try {
      writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
      const { token } = await s.ok<{ token: string }>(
        s.admin.send('POST', `${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'sharing' }),
      )
      const run = async (...args: string[]) => {
        const proc = Bun.spawn(
          [
            ...['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), ...args],
            ...['--profile', 'prod', '-o', 'json'],
          ],
          {
            cwd: dir,
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
            env: {
              ...(process.env as Record<string, string>),
              CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
              CROMBOLO_TOKEN: token,
            },
          },
        )
        const [out, err, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        return { out, err, code }
      }
      const json = async (...args: string[]) => {
        const ran = await run(...args)
        expect(ran.code, ran.err).toBe(0)
        return JSON.parse(ran.out)
      }

      const missing = await run('translation', 'send', key, '--to', 'fr-FR', '--share', 'nobody')
      expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
      const { jobs } = await json(
        ...['translation', 'send', key, '--to', 'fr-FR', '--via', 'service'],
        ...['--share', 'grace@example.com', '--share', 'editor'],
      )
      const id = jobs[0].id as string
      expect(jobs[0].sharedWith.map((s: { name: string }) => s.name)).toEqual([
        'grace@example.com',
        'Editors',
      ])
      await s.settle()
      expect((await json('translation', 'show', id)).job.sharedWith).toHaveLength(2)

      const inbox = await json('inbox', '--kind', 'translation')
      expect(inbox.items).toEqual([
        expect.objectContaining({ kind: 'translation', key: id, service: 'Sample translation' }),
      ])
      expect((await json('inbox')).items.map((i: { kind: string }) => i.kind)).toContain(
        'translation',
      )
      expect((await run('inbox', '--kind', 'parcel')).code).toBe(ERROR_KINDS.usage.exitCode)
    } finally {
      listening.stop(true)
    }
  }, 120_000)
})
