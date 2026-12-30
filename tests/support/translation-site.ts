/** A site with pages in English, French and German, and a translation service (stories 600 and 965). */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { TranslationConnector } from '@crombolo/core'
import { ContentTypeRepository, DbDate } from '@crombolo/data'
import type { JobDetail, Sent } from '@crombolo/server'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './harness.ts'
import { inMain } from './in-main.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

export const API = `${BACKOFFICE}/crombolo/api/translation`
export const MINUTE = 60_000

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
export const dirs: string[] = []
/** Closes the sites a test opened: each file gives it to its own `afterEach`. */
export async function closeSites(): Promise<void> {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

export async function site(
  translation?: TranslationConnector,
  config: Record<string, unknown> = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'translation-service-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    eachPublished: true,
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
    const created = await inMain(h, (main) =>
      send(
        'POST',
        `${V1}/document`,
        {
          documentType: { id: typeKey },
          template: null,
          parent: null,
          values: [
            { alias: 'title', culture: 'en-US', segment: null, value: title },
            { alias: 'summary', culture: 'en-US', segment: null, value: 'A summary' },
          ],
          variants: [{ culture: 'en-US', segment: null, name }],
        },
        main.workspace,
      ),
    )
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
