/**
 * Story 243: form entries from the command line, in a site folder, as the person signed in:
 * the forms counted, a form's entries listed and written as CSV, and entries deleted by
 * what a field holds across every form, a dry run first; and approved or rejected by id
 * (story 542).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, FormEntryRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ADMIN } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const KEY = '9c4a7d1e-2243-4b2a-9f31-6d8e2c5a7b40'
const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  key: '${KEY}',
  name: 'Contact us',
  pages: [
    {
      caption: 'Your details',
      groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email address' }] }],
    },
  ],
})
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

describe('form entries in a site folder (story 243)', () => {
  let here: LocalSite
  const run = (...args: string[]) => cli(here, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })

  beforeAll(async () => {
    here = localSite('form-entries-cli')
    writeFiles(here.dir, { 'components/forms/contactUs.form.ts': CONTACT })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    await withSiteDb(here, async (db) => {
      const entries = new FormEntryRepository(db)
      for (const email of ['jo@example.com', 'sam@example.com', 'Jo@Example.com '])
        await entries.create({
          formKey: KEY,
          formAlias: 'contactUs',
          culture: null,
          pageKey: null,
          ipHash: null,
          userAgent: null,
          values: [{ fieldAlias: 'email', values: [email] }],
        })
    })
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('counted, listed, written as CSV, and deleted by what a field holds', async () => {
    const listed = json<{ items: Array<{ alias: string; entries: number | null }> }>(
      cli(here, ['forms', 'list', '-o', 'json']),
    )
    expect(listed.items).toEqual([expect.objectContaining({ alias: 'contactUs', entries: 3 })])

    // Personal data: nobody signed in reads it.
    const nobody = run('forms', 'entries', 'contactUs')
    expect(nobody.code).toBe(ERROR_KINDS.auth.exitCode)
    await keepSignIn(here, await sessionFor(here, ADMIN.username))

    const entries = json<{ total: number }>(run('forms', 'entries', 'contactUs', '-o', 'json'))
    expect(entries.total).toBe(3)
    const file = join(here.dir, 'contact.csv')
    expect(run('forms', 'entries', 'contactUs', '--csv', file).code).toBe(0)
    expect(readFileSync(file, 'utf8').split('\r\n')).toHaveLength(4)

    const dry = json<{ dryRun: boolean; deleted: unknown[] }>(
      run(
        'forms',
        'entries',
        'delete',
        '--all-forms',
        '--where',
        'email=jo@example.com',
        '--dry-run',
        '-o',
        'json',
      ),
    )
    expect(dry).toMatchObject({ dryRun: true })
    expect(dry.deleted).toHaveLength(2)
    // Without a terminal, it asks for --yes rather than deleting.
    const asked = run('forms', 'entries', 'delete', 'contactUs', '--where', 'email=jo@example.com')
    expect(asked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    const done = json<{ deleted: unknown[] }>(
      run(
        'forms',
        'entries',
        'delete',
        'contactUs',
        '--where',
        'email=jo@example.com',
        '--yes',
        '-o',
        'json',
      ),
    )
    expect(done.deleted).toHaveLength(2)
    expect(json<{ total: number }>(run('forms', 'entries', 'contactUs', '-o', 'json')).total).toBe(
      1,
    )
    const usage = run('forms', 'entries', 'delete', 'contactUs')
    expect(usage.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 120_000)

  test('approved and rejected by id, each audited, and an id that names nothing refused', async () => {
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const ids = await withSiteDb(here, async (db) => {
      const entries = new FormEntryRepository(db)
      const made = []
      for (const email of ['ana@example.com', 'bo@example.com'])
        made.push(
          await entries.create({
            formKey: KEY,
            formAlias: 'contactUs',
            culture: null,
            pageKey: null,
            ipHash: null,
            userAgent: null,
            values: [{ fieldAlias: 'email', values: [email] }],
          }),
        )
      return made.map((entry) => entry.id)
    })
    const [first, second] = ids as [string, string]
    const gone = '11111111-1111-4111-8111-111111111111'

    const approved = json<{ decided: unknown[]; missing: string[] }>(
      run('forms', 'entries', 'approve', '--id', first, '--id', gone, '-o', 'json'),
    )
    expect(approved).toMatchObject({
      decided: [{ id: first, state: 'approved' }],
      missing: [gone],
    })
    const rejected = json<{ decided: unknown[] }>(
      run('forms', 'entries', 'reject', '--id', second, '-o', 'json'),
    )
    expect(rejected.decided).toEqual([{ id: second, state: 'rejected' }])

    const nothing = run('forms', 'entries', 'reject', '--id', gone)
    expect(nothing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run('forms', 'entries', 'approve').code).toBe(ERROR_KINDS.usage.exitCode)

    await withSiteDb(here, async (db) => {
      const entries = new FormEntryRepository(db)
      expect((await entries.byId(first))?.state).toBe('approved')
      expect((await entries.byId(second))?.state).toBe('rejected')
      const log = new AuditLog(db)
      const actions = async (key: string) =>
        (await log.query({ entityKey: key }, { skip: 0, take: 10 })).items.map((e) => e.action)
      expect(await actions(first)).toEqual(['Approved form entry'])
      expect(await actions(second)).toEqual(['Rejected form entry'])
    })
  }, 120_000)
})
