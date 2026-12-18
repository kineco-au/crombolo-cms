/**
 * Story 600: a translation service from the command line in a site folder: the service named, a
 * job sent to it and collected into a workspace, a site naming none refused, and `translation set`
 * writing DeepL's key into `.env` without ever printing it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Job, JobDetail } from '../packages/cli/src/support/translation.ts'
import { ROOT } from '../scripts/packages.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

const SAMPLE = `import { sampleTranslation } from '@crombolo/translation-sample'

export default { translation: sampleTranslation({ languages: { from: ['en'], to: ['fr'] } }) }
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

describe('a translation service in a site folder (story 600)', () => {
  let here: LocalSite
  const run = (...args: string[]) => cli(here, args, { CROMBOLO_WORKSPACES: 'true' })
  const translation = (...args: string[]) => run('translation', ...args)

  beforeAll(() => {
    here = localSite('translation-service-cli')
    writeFiles(here.dir, { 'components/content-types/note.type.ts': TYPE })
    for (const args of [
      ['types', 'sync'],
      ['languages', 'add', 'fr-FR'],
      ['languages', 'add', 'de-DE'],
      ['content', 'new', '/Plan', '--type', 'note', '--set', 'title=Harbour'],
    ]) {
      const done = run(...args)
      expect(done.code, done.err).toBe(0)
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('with none named, none is offered and nothing is sent to one', () => {
    const none = translation('connector')
    expect(none.code, none.err).toBe(0)
    expect(none.out).toContain('No translation service is named')
    expect(json<{ service: null }>(translation('connector', '-o', 'json')).service).toBeNull()
    const sent = translation('send', '/Plan', '--to', 'fr-FR', '--via', 'service')
    expect(sent.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(sent.err).toContain('No translation service is named on this site.')
  }, 60_000)

  test('a job sent to the service, collected, and waiting in a workspace', () => {
    writeFileSync(join(here.dir, 'crombolo.config.ts'), SAMPLE)
    try {
      const named = translation('connector')
      expect(named.out).toContain('Sample translation')
      expect(named.out).toContain('fr-FR  French (France): into only')
      expect(named.out).toContain('de-DE  German (Germany): not offered')
      const refused = translation('send', '/Plan', '--to', 'de-DE', '--via', 'service')
      expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)

      const { jobs } = json<{ jobs: Job[] }>(
        translation('send', '/Plan', '--to', 'fr-FR', '--via', 'service', '-o', 'json'),
      )
      const id = jobs[0]?.id as string
      // Nothing runs the jobs here: it waits until it is collected.
      expect(translation('show', id).out).toContain('waiting for Sample translation')
      const { job } = json<{ job: JobDetail }>(
        translation('collect', '/Plan', '--to', 'fr-FR', '-o', 'json'),
      )
      expect(job).toMatchObject({ id, state: 'review', items: [{ texts: 2, returned: 2 }] })
      const merged = run('workspace', 'merge', job.workspace?.key as string, '--yes')
      expect(merged.code, merged.out + merged.err).toBe(0)
      expect(translation('status', '/Plan').out).toContain('fr-FR  up to date')
    } finally {
      writeFileSync(join(here.dir, 'crombolo.config.ts'), 'export default {}\n')
    }
  }, 120_000)
})

describe('crombolo translation set', () => {
  const KEY = 'stand-in-key-0123456789:fx'
  let here: LocalSite
  beforeAll(() => {
    here = localSite('translation-set')
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  const withStdin = (args: string[], stdin: string, cwd = here.dir) => {
    const proc = Bun.spawnSync(['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), ...args], {
      cwd,
      env: here.env(),
      stdin: new TextEncoder().encode(stdin),
    })
    return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() }
  }

  test('writes the key into .env, keeping every other line, and never prints it', () => {
    writeFileSync(join(here.dir, '.env'), 'OTHER=kept\nDEEPL_API_KEY=old\n')
    const set = cli(here, ['translation', 'set', '--key', KEY])
    expect(set.code, set.err).toBe(0)
    expect(set.out.trim()).toBe('Set DEEPL_API_KEY in .env.')
    expect(readFileSync(join(here.dir, '.env'), 'utf8')).toBe(`OTHER=kept\nDEEPL_API_KEY=${KEY}\n`)
    const again = json<{ set: string[]; replaced: string[] }>(
      withStdin(
        ['translation', 'set', '--stdin', '-o', 'json'],
        `${KEY.replace('0123', '9999')}\n`,
      ),
    )
    expect(again).toMatchObject({ set: ['DEEPL_API_KEY'], replaced: ['DEEPL_API_KEY'] })
    expect(JSON.stringify(again)).not.toContain('9999')
    expect(readFileSync(join(here.dir, '.env'), 'utf8')).toContain('9999')
  })

  test('makes a new .env only its owner reads', () => {
    rmSync(join(here.dir, '.env'), { force: true })
    expect(cli(here, ['translation', 'set', '--key', KEY]).code).toBe(0)
    expect(statSync(join(here.dir, '.env')).mode & 0o777).toBe(0o600)
  })

  test('refuses what it cannot write, with its exit code', () => {
    const { usage, refused } = ERROR_KINDS
    expect(cli(here, ['translation', 'set']).code).toBe(usage.exitCode)
    expect(cli(here, ['translation', 'set', '--key', 'a b']).code).toBe(usage.exitCode)
    expect(withStdin(['translation', 'set', '--stdin', '--key', KEY], '').code).toBe(usage.exitCode)
    expect(withStdin(['translation', 'set', '--stdin'], 'one\ntwo\n').code).toBe(usage.exitCode)
    const nowhere = mkdtempSync(join(process.cwd(), 'output', 'translation-set-none-'))
    try {
      const outside = withStdin(['translation', 'set', '--key', KEY], '', nowhere)
      expect(outside.code).toBe(refused.exitCode)
      expect(outside.out + outside.err).not.toContain(KEY)
    } finally {
      rmSync(nowhere, { recursive: true, force: true })
    }
  })
})
