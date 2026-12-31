/**
 * Story 585: translation from the command line, in a site folder: a job sent, its file out and
 * back, its workspace merged, and what each command refuses, with its exit code. Story 640: a
 * job named by its page and language, and a file taken back by the job it names.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Job, JobDetail, PageStatus } from '../packages/cli/src/support/translation.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

describe('translation in a site folder (story 585)', () => {
  let here: LocalSite
  const run = (...args: string[]) => cliLive(here, args, { CROMBOLO_WORKSPACES: 'true' })
  const translation = (...args: string[]) => run('translation', ...args)

  beforeAll(() => {
    here = localSite('translation-cli')
    writeFiles(here.dir, { 'components/content-types/note.type.ts': TYPE })
    const synced = run('types', 'sync')
    expect(synced.code, synced.err).toBe(0)
    const added = run('languages', 'add', 'fr-FR')
    expect(added.code, added.err).toBe(0)
    const made = run('content', 'new', '/Plan', '--type', 'note', '--set', 'title=Harbour')
    expect(made.code, made.err).toBe(0)
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('a job out, back, merged and up to date', () => {
    expect(translation('status', '/Plan').out).toContain('fr-FR  not translated')
    expect(translation('list').out).toContain('No translation jobs.')
    const { jobs } = json<{ jobs: Job[] }>(
      translation('send', '/Plan', '--to', 'fr-FR', '-o', 'json'),
    )
    const id = jobs[0]?.id as string
    expect(translation('list', '--open').out).toContain('waiting for its translation')
    const file = join(here.dir, 'plan.xlf')
    expect(translation('export', id, '--out', file).code).toBe(0)
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        /<source[^>]*>([\s\S]*?)<\/source>/g,
        '$&<target>FR $1</target>',
      ),
    )
    const { job } = json<{ job: JobDetail }>(translation('import', id, file, '-o', 'json'))
    expect(job).toMatchObject({ state: 'review', items: [{ texts: 2, returned: 2 }] })
    expect(translation('show', id).out).toContain('in review in the workspace')
    const merged = run('workspace', 'publish', job.workspace?.key as string, '--yes')
    expect(merged.code, merged.out + merged.err).toBe(0)
    expect(translation('status', '/Plan').out).toContain('fr-FR  up to date')
    const marked = json<PageStatus>(
      translation('mark', '/Plan', '--language', 'fr-FR', '-o', 'json'),
    )
    expect(marked.languages.find((l) => l.language === 'fr-FR')?.state).toBe('current')
  }, 180_000)

  test('a French draft made in a workspace goes live with it', () => {
    const ok = (...args: string[]) => {
      const done = run(...args)
      expect(done.code, done.out + done.err).toBe(0)
      return done.out
    }
    ok('content', 'new', '/Port', '--type', 'note', '--set', 'title=Port')
    ok('workspace', 'open', 'French')
    const IN = ['--workspace', 'French']
    ok(
      'content',
      'update',
      '/Port',
      '--culture',
      'fr-FR',
      '--name',
      'Accueil',
      '--set',
      'title=Accueil',
      ...IN,
    )
    expect(ok('workspace', 'publish', 'French', '--yes')).toMatch(/goes live +.*\(fr-FR\)/)
  }, 120_000)

  test('a job named by its page and language, its file read back alone (story 640)', () => {
    const { usage, not_found, conflict } = ERROR_KINDS
    const made = run('content', 'new', '/Dock', '--type', 'note', '--set', 'title=Dock')
    expect(made.code, made.err).toBe(0)
    expect(translation('show', '/Dock', '--to', 'fr-FR').code).toBe(not_found.exitCode)
    expect(translation('show', '/Dock').code).toBe(usage.exitCode)
    expect(
      translation('send', '/Dock', '--to', 'fr-FR', '--to', 'de-DE', '--out', 'x.xlf').code,
    ).toBe(usage.exitCode)

    const file = join(here.dir, 'dock.xlf')
    const sent = json<{ jobs: Job[]; wrote: string }>(
      translation('send', '/Dock', '--to', 'fr-FR', '--out', file, '-o', 'json'),
    )
    const id = sent.jobs[0]?.id as string
    expect(readFileSync(file, 'utf8')).toContain(`original="crombolo:${id}/`)
    const shown = json<{ job: JobDetail }>(
      translation('show', '/Dock', '--to', 'fr-FR', '-o', 'json'),
    )
    expect(shown.job.id).toBe(id)
    const again = join(here.dir, 'dock-again.xlf')
    expect(translation('export', '/Dock', '--to', 'fr-FR', '--out', again).code).toBe(0)
    expect(readFileSync(again, 'utf8')).toBe(readFileSync(file, 'utf8'))
    expect(translation('merge', '/Dock', '--to', 'fr-FR').code).toBe(conflict.exitCode)

    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        /<source[^>]*>([\s\S]*?)<\/source>/g,
        '$&<target>FR $1</target>',
      ),
    )
    const { job } = json<{ job: JobDetail }>(translation('import', file, '-o', 'json'))
    expect(job).toMatchObject({ id, state: 'review', items: [{ texts: 2, returned: 2 }] })
    expect(translation('import', file).code).toBe(conflict.exitCode)
    expect(translation('merge', '/Dock', '--to', 'fr-FR').out).toContain('--yes publishes it')
    expect(translation('show', id).out).toContain('in review')
    const merged = json<{ merged: boolean }>(
      translation('merge', '/Dock', '--to', 'fr-FR', '--yes', '-o', 'json'),
    )
    expect(merged.merged).toBe(true)
    expect(translation('show', id).out).toContain('done')
    expect(translation('status', '/Dock').out).toContain('fr-FR  up to date')
    const closed = translation('import', file)
    expect(closed.code).toBe(conflict.exitCode)
    expect(closed.err).toContain('which is done')
    expect(translation('merge', id).code).toBe(conflict.exitCode)

    const { jobs } = json<{ jobs: Job[] }>(
      translation('send', '/Dock', '--to', 'fr-FR', '--all', '-o', 'json'),
    )
    expect(translation('import', '/Dock', file, '--to', 'fr-FR').code).toBe(
      ERROR_KINDS.refused.exitCode,
    )
    const cancelled = json<{ job: JobDetail }>(
      translation('cancel', '/Dock', '--to', 'fr-FR', '-o', 'json'),
    )
    expect(cancelled.job).toMatchObject({ id: jobs[0]?.id, state: 'cancelled' })
  }, 180_000)

  test('refuses what it cannot do, with its exit code', () => {
    const { usage, not_found, conflict } = ERROR_KINDS
    expect(translation('send', '--to', 'fr-FR').code).toBe(usage.exitCode)
    expect(translation('send', '/Nowhere', '--to', 'fr-FR').code).toBe(not_found.exitCode)
    expect(translation('send', '/Plan', '--to', 'fr-FR').code).toBe(conflict.exitCode)
    expect(translation('show', crypto.randomUUID()).code).toBe(not_found.exitCode)
    expect(translation('import', 'x', 'missing.xlf').code).toBe(not_found.exitCode)
    const { jobs } = json<{ jobs: Job[] }>(
      translation('send', '/Plan', '--to', 'fr-FR', '--all', '-o', 'json'),
    )
    const id = jobs[0]?.id as string
    expect(translation('cancel', id).out).toContain('cancelled')
    expect(translation('cancel', id).code).toBe(conflict.exitCode)
    expect(translation('export', id, '--out', join(here.dir, 'x.xlf')).code).toBe(conflict.exitCode)
  }, 120_000)
})
