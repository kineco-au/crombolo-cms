/**
 * Story 671: skipping a workflow from the command line. `workspace send --without-approval
 * <workflow>` skips that workflow alone, or merges at once with every one skipped; the
 * commands that change content in Main take `--without-approval`; each is refused, naming why,
 * where the skip is not allowed.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { UserGroupRepository } from '@crombolo/data'
import { SKIP_WORDS } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { signInAsGroup } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const type = (
  alias: string,
  name: string,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

const workflow = (
  alias: string,
  name: string,
  typeAlias: string,
  skip: boolean,
) => `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  publishersMaySkip: ${skip},
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], sendBack: 'editor' }],
})
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.out + run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface Shown {
  state: string
  workflows: Array<{ workflow: { name: string }; state: string }>
}

describe('skipping a workflow from the command line (story 671)', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const run = (...args: string[]) => cli(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  /** A page made and published in the workspace, opened by the first page made in it. */
  const made = (workspace: string, typeAlias: string, page: string) => {
    for (const args of [
      [
        'content',
        'new',
        `/${page}`,
        '--type',
        typeAlias,
        '--set',
        'body=New',
        '--workspace',
        workspace,
        '--publish',
      ],
    ]) {
      const done = run(...args)
      expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    }
  }

  beforeAll(async () => {
    here = localSite('workflow-skip-cli')
    writeFiles(here.dir, {
      'components/content-types/policy.type.ts': type('policy', 'Policy'),
      'components/content-types/notice.type.ts': type('notice', 'Notice'),
      'components/workflows/editorial.ts': workflow('editorial', 'Editorial', 'policy', true),
      'components/workflows/legalReview.ts': workflow('legalReview', 'Legal', 'notice', false),
    })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    const h = await serveSite(here, { workspaces: true })
    try {
      const groups = new UserGroupRepository(h.server.db)
      const writer = (await groups.byAlias('writer')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias: 'legal',
        name: 'legal',
        sections: [...writer.sections, 'approvals'],
      })
      for (const group of ['editor', 'writer', 'legal'])
        await signInAsGroup(h, group, `${group}@example.com`)
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('workspace send --without-approval skips that workflow alone', async () => {
    await as('editor@example.com')
    made('Launch', 'policy', 'Privacy')
    made('Launch', 'notice', 'Banner')
    const dry = run('workspace', 'send', 'Launch', '--without-approval', 'Editorial', '--dry-run')
    expect(dry.code, dry.out + dry.err).toBe(0)
    expect(dry.out).toContain('Launch  would be sent to Legal')
    expect(dry.out).toContain('Editorial  skipped')
    const sent = json<Shown>(
      run('workspace', 'send', 'Launch', '--without-approval', 'editorial', '-o', 'json'),
    )
    expect(sent.state).toBe('waiting')
    expect(sent.workflows.map((w) => [w.workflow.name, w.state]).sort()).toEqual([
      ['Editorial', 'skipped'],
      ['Legal', 'waiting'],
    ])
  }, 120_000)

  test('with every workflow skipped it merges at once; refused where the skip is not allowed', async () => {
    await as('editor@example.com')
    made('Quick', 'policy', 'Terms')
    const merged = run('workspace', 'send', 'Quick', '--without-approval', 'Editorial')
    expect(merged.code, merged.out + merged.err).toBe(0)
    expect(merged.out).toContain('Quick  merged')
    expect(merged.out).toContain('Editorial  skipped')

    made('Notices', 'notice', 'Hours')
    const refused = run('workspace', 'send', 'Notices', '--without-approval', 'Legal')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain(SKIP_WORDS.notAllowed('Legal'))
  }, 120_000)

  test('content new and publish --without-approval change Main where the workflow lets them', async () => {
    await as('editor@example.com')
    const plain = run('content', 'new', '/Cookies', '--type', 'policy', '--set', 'body=A')
    expect(plain.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(plain.err).toContain('Editorial covers "Cookies"')
    const done = run(
      'content',
      'new',
      '/Cookies',
      '--type',
      'policy',
      '--set',
      'body=A',
      '--without-approval',
    )
    expect(done.code, done.out + done.err).toBe(0)
    const published = run('content', 'publish', '/Cookies', '--without-approval')
    expect(published.code, published.out + published.err).toBe(0)
    const notice = run(
      'content',
      'new',
      '/Notice',
      '--type',
      'notice',
      '--set',
      'body=A',
      '--without-approval',
    )
    expect(notice.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(notice.err).toContain(SKIP_WORDS.notAllowed('Legal'))

    await as('writer@example.com')
    const writer = run('content', 'update', '/Cookies', '--set', 'body=B', '--without-approval')
    expect(writer.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(writer.err).toContain(SKIP_WORDS.mayNotPublish('Editorial'))
  }, 120_000)
})
