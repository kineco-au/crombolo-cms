/**
 * Story 600: a translation job sent to a service: queued, translated or submitted and collected by
 * the background job, and taken into a workspace as a file's is. A failing service leaves the job
 * waiting, says why, backs off, and stops after a day until it is tried again; a slow service's
 * "not yet" never stops it. With no service named, nothing of one is offered.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  boundedTranslation,
  type TranslationConnector,
  TranslationError,
  translationConnectorProblems,
} from '@crombolo/core'
import { ContentTypeRepository, DbDate } from '@crombolo/data'
import {
  type JobDetail,
  type JobList,
  loadConfig,
  type Sent,
  type ServiceLanguages,
  serviceRetryDelayMs,
} from '@crombolo/server'
import { sampleTranslated, sampleTranslation } from '@crombolo/translation-sample'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api/translation`
const MINUTE = 60_000

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/note.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    summary: { type: textstring, name: 'Summary', variesByCulture: true },
  },
})
`,
  'components/content-types/note.tsx': 'export default () => <main />\n',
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
  const root = mkdtempSync(join(process.cwd(), 'output', 'translation-service-'))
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
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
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
      send('POST', `${V1}/language`, {
        isoCode,
        name,
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('note'))?.key as string
  const page = async (name: string, title: string) => {
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [
        { alias: 'title', culture: 'en-US', segment: null, value: title },
        { alias: 'summary', culture: 'en-US', segment: null, value: 'A summary' },
      ],
      variants: [{ culture: 'en-US', segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const text = async (key: string, alias: string, culture: string, workspace?: string) =>
    (
      await ok<{ values: Array<{ alias: string; culture: string | null; value: unknown }> }>(
        send('GET', `${V1}/document/${key}`, undefined, workspace),
      )
    ).values.find((v) => v.alias === alias && v.culture === culture)?.value
  const order = (body: Record<string, unknown>) =>
    send('POST', `${API}/jobs`, { via: 'service', ...body })
  const sent = async (key: string, to = 'fr-FR') =>
    ((await ok<Sent>(order({ pages: [key], to: [to] }))).jobs[0] as { id: string }).id
  const show = (id: string) => ok<JobDetail>(send('GET', `${API}/jobs/${id}`))
  const db = h.server.db
  /**
   * Runs what is due until nothing is running or due: the site's own runner may have taken a
   * try already, as a send wakes it.
   */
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
  /** Every queued try made due now, as if its time had come, and run. */
  const due = async () => {
    await db.q
      .updateTable('job')
      .set({ next_attempt_at: DbDate.toDb(new Date(Date.now() - 1000)) })
      .where('state', '=', 'queued')
      .execute()
    await settle()
  }
  /** The job as if it had been failing since `hours` ago. */
  const failingFor = (id: string, hours: number) =>
    db.q
      .updateTable('translation_job')
      .set({ failing_since: DbDate.toDb(new Date(Date.now() - hours * 60 * MINUTE)) })
      .where('id', '=', id)
      .execute()
  return { h, send, ok, says, page, text, order, sent, show, settle, due, failingFor }
}

const near = (iso: string | null | undefined, ms: number) => {
  expect(iso).toBeString()
  expect(Math.abs(new Date(iso as string).getTime() - (Date.now() + ms))).toBeLessThan(30_000)
}

describe(`a job sent to a translation service (${dialectUnderTest})`, () => {
  test('comes back by itself into a workspace, is reviewed there, and merged', async () => {
    const s = await site(sampleTranslation())
    const listed = await s.ok<JobList>(s.send('GET', `${API}/jobs`))
    expect(listed.service).toEqual({ name: 'Sample translation', to: ['fr-FR', 'de-DE'] })
    const key = await s.page('Ferries', 'Harbour')
    const id = await s.sent(key)
    expect((await s.show(id)).service?.name).toBe('Sample translation')
    expect(await s.text(key, 'title', 'fr-FR')).toBeUndefined()

    await s.settle()
    const came = await s.show(id)
    expect(came).toMatchObject({
      state: 'review',
      items: [{ texts: 3, returned: 3, problems: [] }],
    })
    const workspace = came.workspace?.key as string
    expect(await s.text(key, 'title', 'fr-FR', workspace)).toBe('[fr-FR] Harbour')
    expect(await s.text(key, 'title', 'fr-FR')).toBeUndefined()
    await s.ok(s.send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}/merge`, {}))
    expect(await s.text(key, 'summary', 'fr-FR')).toBe('[fr-FR] A summary')
    expect((await s.show(id)).state).toBe('done')
  }, 60_000)

  test('refuses at send a language the service does not offer', async () => {
    const s = await site(sampleTranslation({ languages: { from: ['en'], to: ['fr'] } }))
    const key = await s.page('Ferries', 'Harbour')
    expect(await s.says(400, s.order({ pages: [key], to: ['de-DE'] }))).toBe(
      'Sample translation does not translate into German.',
    )
    const listed = await s.ok<JobList>(s.send('GET', `${API}/jobs`))
    expect(listed.service?.to).toEqual(['fr-FR'])
    const languages = await s.ok<ServiceLanguages>(s.send('GET', `${API}/service`))
    expect(languages.site.find((l) => l.isoCode === 'de-DE')).toMatchObject({ to: false })
    expect(languages.site.find((l) => l.isoCode === 'en-US')).toMatchObject({ from: true })
    const de = await site(sampleTranslation({ languages: { from: ['de'], to: ['fr'] } }))
    const other = await de.page('Ferries', 'Harbour')
    expect(await de.says(400, de.order({ pages: [other], to: ['fr-FR'] }))).toBe(
      'Sample translation does not translate from English (United States).',
    )
  }, 60_000)

  test('a failing service leaves it waiting, backs off, stops after a day, and is tried again', async () => {
    let failing: string | undefined = 'The service is down.'
    // Its languages are asked at send, so only translating fails.
    const s = await site(
      sampleTranslation({ fail: (call) => (call === 'translate' ? failing : undefined) }),
    )
    const key = await s.page('Ferries', 'Harbour')
    const id = await s.sent(key)

    await s.settle()
    const once = await s.show(id)
    expect(once).toMatchObject({
      state: 'sent',
      service: { says: 'The service is down.', tries: 1, stopped: null },
    })
    expect(once.service?.failingSince).toBeString()
    near(once.service?.nextTry, serviceRetryDelayMs(1))
    expect(serviceRetryDelayMs(1)).toBe(MINUTE)

    await s.due()
    const twice = await s.show(id)
    expect(twice.service?.tries).toBe(2)
    near(twice.service?.nextTry, 5 * MINUTE)
    // The first failure's time is kept: the day runs from it.
    expect(twice.service?.failingSince).toBe(once.service?.failingSince ?? '')

    await s.failingFor(id, 25)
    await s.due()
    const stopped = await s.show(id)
    expect(stopped).toMatchObject({ state: 'sent', service: { tries: 3, nextTry: null } })
    expect(stopped.service?.says).toBe(
      'The service is down. It has failed for a day, so it is no longer tried.',
    )
    expect(stopped.service?.stopped).toBeString()
    await s.due()
    expect((await s.show(id)).service?.tries).toBe(3)

    failing = undefined
    const tried = await s.ok<JobDetail>(s.send('POST', `${API}/jobs/${id}/collect`))
    expect(tried).toMatchObject({ state: 'sent', service: { stopped: null, failingSince: null } })
    await s.settle()
    expect((await s.show(id)).state).toBe('review')
  }, 60_000)

  test('collected now, the request makes the try and answers what came of it', async () => {
    let failing: string | undefined = 'Busy.'
    const s = await site(
      sampleTranslation({ fail: (call) => (call === 'translate' ? failing : undefined) }),
    )
    const key = await s.page('Ferries', 'Harbour')
    const id = await s.sent(key)
    await s.settle()
    expect((await s.show(id)).service).toMatchObject({ says: 'Busy.', tries: 1 })
    const busy = await s.ok<JobDetail>(s.send('POST', `${API}/jobs/${id}/collect`, { wait: true }))
    expect(busy).toMatchObject({ state: 'sent', service: { says: 'Busy.', tries: 2 } })
    failing = undefined
    const back = await s.ok<JobDetail>(s.send('POST', `${API}/jobs/${id}/collect`, { wait: true }))
    expect(back.state).toBe('review')
    // The try queued after the first failure finds it taken and does nothing.
    await s.due()
    expect((await s.show(id)).state).toBe('review')
    expect(await s.says(409, s.send('POST', `${API}/jobs/${id}/collect`, {}))).toContain(
      'already in a workspace',
    )
  }, 60_000)

  test('a slow service is submitted once, asked again while it is not ready, and never stopped for that', async () => {
    let ready = false
    const s = await site(
      sampleTranslation({ submitted: { ready: () => ready, says: 'With the translator.' } }),
    )
    const key = await s.page('Ferries', 'Harbour')
    const id = await s.sent(key)
    await s.settle()
    expect(await s.show(id)).toMatchObject({
      state: 'sent',
      service: { says: 'With Sample translation.', tries: 1, failingSince: null },
    })
    await s.due()
    const asked = await s.show(id)
    expect(asked.service).toMatchObject({ says: 'With the translator.', tries: 2 })
    // Days of "not yet" are not failures: it is still asked.
    await s.h.server.db.q
      .updateTable('translation_job')
      .set({ failing_since: null, sent_at: DbDate.toDb(new Date(Date.now() - 30 * 86_400_000)) })
      .where('id', '=', id)
      .execute()
    await s.due()
    const later = await s.show(id)
    expect(later.service).toMatchObject({ tries: 3, stopped: null, failingSince: null })
    near(later.service?.nextTry, 30 * MINUTE)
    ready = true
    await s.due()
    const came = await s.show(id)
    expect(came.state).toBe('review')
    expect(await s.text(key, 'title', 'fr-FR', came.workspace?.key)).toBe('[fr-FR] Harbour')
  }, 60_000)

  test('cancelled while it waits, it is never taken back', async () => {
    const s = await site(sampleTranslation())
    const key = await s.page('Ferries', 'Harbour')
    const id = await s.sent(key)
    expect((await s.ok<JobDetail>(s.send('POST', `${API}/jobs/${id}/cancel`))).state).toBe(
      'cancelled',
    )
    await s.due()
    expect(await s.show(id)).toMatchObject({ state: 'cancelled', workspace: null })
    expect(await s.says(409, s.send('POST', `${API}/jobs/${id}/collect`, {}))).toBe(
      'This job is already closed.',
    )
  }, 60_000)

  test('discarding what came back leaves it waiting, saying so, until it is tried again', async () => {
    const s = await site(sampleTranslation())
    const key = await s.page('Ferries', 'Harbour')
    const id = await s.sent(key)
    await s.settle()
    const workspace = (await s.show(id)).workspace?.key as string
    await s.ok(s.send('DELETE', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}`))
    expect(await s.show(id)).toMatchObject({
      state: 'sent',
      service: { says: 'What came back was discarded.', nextTry: null },
    })
    await s.ok(s.send('POST', `${API}/jobs/${id}/collect`, { wait: true }))
    expect((await s.show(id)).state).toBe('review')
  }, 60_000)

  test('a job that went out as a file is not collected', async () => {
    const s = await site(sampleTranslation())
    const key = await s.page('Ferries', 'Harbour')
    const job = (await s.ok<Sent>(s.send('POST', `${API}/jobs`, { pages: [key], to: ['fr-FR'] })))
      .jobs[0]
    expect(job?.service).toBeNull()
    expect(await s.says(409, s.send('POST', `${API}/jobs/${job?.id}/collect`, {}))).toContain(
      'went out as a file',
    )
  }, 60_000)

  test('with no service named, none is offered and none is sent to', async () => {
    const s = await site()
    const key = await s.page('Ferries', 'Harbour')
    expect((await s.ok<JobList>(s.send('GET', `${API}/jobs`))).service).toBeNull()
    expect(await s.ok<ServiceLanguages>(s.send('GET', `${API}/service`))).toEqual({
      service: null,
      site: [],
    })
    expect(await s.says(409, s.order({ pages: [key], to: ['fr-FR'] }))).toBe(
      'No translation service is named on this site.',
    )
  }, 60_000)
})

describe(`a translation service from the command line, with --profile (${dialectUnderTest})`, () => {
  test('connector, send --via service and collect answer, and refuse with their exit codes', async () => {
    let failing: string | undefined = 'The service is down.'
    const s = await site(
      sampleTranslation({
        languages: { from: ['en'], to: ['fr'] },
        fail: (call) => (call === 'translate' ? failing : undefined),
      }),
      {
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          access: 'all',
        },
      },
    )
    const key = await s.page('Ferries', 'Harbour')
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'translation-service-hosted-'))
    dirs.push(dir)
    try {
      writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
      const { token } = await s.ok<{ token: string }>(
        s.send('POST', `${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'translation' }),
      )
      const run = async (...args: string[]) => {
        const proc = Bun.spawn(
          [
            ...['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), 'translation', ...args],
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
      const connector = await json('connector')
      expect(connector.service).toMatchObject({ name: 'Sample translation', to: ['fr-FR'] })
      expect(connector.site).toContainEqual({
        isoCode: 'de-DE',
        name: 'German',
        from: false,
        to: false,
      })

      const refused = await run('send', key, '--to', 'de-DE', '--via', 'service')
      expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err).toContain('Sample translation does not translate into German.')
      expect(
        (await run('send', key, '--to', 'fr-FR', '--via', 'service', '--out', 'x.xlf')).code,
      ).toBe(ERROR_KINDS.usage.exitCode)
      expect((await run('send', key, '--to', 'fr-FR', '--via', 'post')).code).toBe(
        ERROR_KINDS.usage.exitCode,
      )

      const { jobs } = await json('send', key, '--to', 'fr-FR', '--via', 'service')
      const id = jobs[0].id as string
      expect(jobs[0].service).toMatchObject({ name: 'Sample translation' })
      await s.settle()
      const down = await run('collect', key, '--to', 'fr-FR')
      expect(down.code).toBe(ERROR_KINDS.unavailable.exitCode)
      expect(down.err).toContain('The service is down.')
      expect((await json('show', id)).job.service).toMatchObject({ says: 'The service is down.' })

      failing = undefined
      const { job } = await json('collect', id)
      expect(job).toMatchObject({ id, state: 'review', items: [{ texts: 3, returned: 3 }] })
      expect((await run('collect', id)).code).toBe(ERROR_KINDS.conflict.exitCode)
      expect((await run('collect', crypto.randomUUID())).code).toBe(ERROR_KINDS.not_found.exitCode)
      expect((await run('collect', '/Ferries')).code).toBe(ERROR_KINDS.usage.exitCode)
    } finally {
      listening.stop(true)
    }
  }, 120_000)
})

describe('a translation connector', () => {
  test('is checked at boot', () => {
    expect(translationConnectorProblems(sampleTranslation())).toEqual([])
    expect(translationConnectorProblems(sampleTranslation({ submitted: {} }))).toEqual([])
    expect(translationConnectorProblems(null)).toEqual(['it is not an object'])
    expect(translationConnectorProblems({ name: 'X', languages: () => {} })).toEqual([
      'it has neither translate() nor submit() and collect()',
    ])
    expect(
      translationConnectorProblems({
        name: '',
        translate: () => {},
        submit: () => {},
        timeoutMs: -1,
      }),
    ).toEqual([
      'it has no name',
      'it has no languages()',
      'it has both translate() and submit()/collect(): give one way',
      'its timeoutMs is not a number of milliseconds',
    ])
    expect(
      translationConnectorProblems({ name: 'X', languages: () => {}, submit: () => {} }),
    ).toEqual(['it has submit() without collect()'])
    expect(() => loadConfig({ translation: { name: 'Nobody' } as never })).toThrow(
      'translation in crombolo.config.ts is not a translation connector: it has no languages()',
    )
  })

  test('has every call bounded, a failure a TranslationError naming the service', async () => {
    const call = { signal: new AbortController().signal }
    const slow = boundedTranslation(
      sampleTranslation({ name: 'Slow', timeoutMs: 50, slow: () => 5_000 }),
    )
    await expect(slow.languages(call)).rejects.toThrow('Slow did not answer within 50 ms.')
    const broken = boundedTranslation({
      name: 'Broken',
      languages: async () => {
        throw new Error('no route')
      },
      translate: async () => ({ texts: [] }),
    })
    const error = await broken.languages(call).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TranslationError)
    expect(error).toMatchObject({ service: 'Broken', call: 'languages', message: 'no route' })
  })

  test('the sample marks each text, keeping the tags of rich text', () => {
    expect(sampleTranslated('Harbour', 'text', 'de-DE')).toBe('[de-DE] Harbour')
    expect(sampleTranslated('<p>Sail <strong>out</strong></p>', 'html', 'de-DE')).toBe(
      '<p>[de-DE] Sail <strong>[de-DE] out</strong></p>',
    )
  })
})
