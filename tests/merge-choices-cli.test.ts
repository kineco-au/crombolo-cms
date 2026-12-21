/**
 * Story 696: an extension's choice on a merge from the command line: `workspace merge` and
 * `send` take `--choice <choice>=<option>`, the default where left out, and say what was
 * recorded; `approvals choose` changes it while the request waits, and says who did. Story 702:
 * the site's own, declared in `crombolo.config.ts`, the same, after the extension's.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { siteDeclaring } from './support/bundles.ts'
import { signInAsGroup, V1 } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const RELEASES = `export function releases() {
  return {
    id: 'releases',
    section: 'settings',
    capabilities: [],
    mergeChoices: [
      {
        key: 'release',
        label: 'Release',
        options: [{ key: 'now', label: 'Publish now' }, { key: 'wait', label: 'Wait for the next release' }],
        default: 'now',
      },
      {
        key: 'notify',
        label: 'Tell subscribers',
        options: [{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }],
        default: 'no',
      },
    ],
  }
}
`

const WHEN = {
  key: 'when',
  label: 'When',
  options: [
    { key: 'today', label: 'Today' },
    { key: 'later', label: 'Later' },
  ],
  default: 'today',
}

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

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const policySignOff = workflow({
  name: 'Policy sign-off',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], sendBack: 'editor' }],
})
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.out + run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface Recorded {
  key: string
  option: string
  default: boolean
}

describe("an extension's choice on a merge, from the command line (story 696)", () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const run = (...args: string[]) => cli(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  const changed = (workspace: string, page: string) => {
    for (const args of [
      ['workspace', 'open', workspace],
      ['content', 'update', `/${page}`, '--set', 'body=New', '--workspace', workspace, '--publish'],
    ]) {
      const done = run(...args)
      expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    }
  }

  beforeAll(async () => {
    const dir = siteDeclaring('merge-choices-cli', {
      '@acme/releases': {
        json: {
          exports: './index.js',
          crombolo: { id: 'releases', name: 'Releases', server: 'releases', permissions: {} },
        },
        files: { 'index.js': RELEASES },
      },
    })
    here = localSite('merge-choices-cli', dir)
    const extensions = { releases: { grant: [], timeoutMs: 5000 } }
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `export default { extensions: ${JSON.stringify(extensions)}, mergeChoices: [${JSON.stringify(WHEN)}] }\n`,
    )
    writeFiles(here.dir, {
      'components/content-types/policy.type.ts': type('policy', 'Policy'),
      'components/content-types/note.type.ts': type('note', 'Note'),
      'components/workflows/policySignOff.ts': WORKFLOW,
    })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    const h = await serveSite(
      here,
      { workspaces: true, extensions, mergeChoices: [WHEN] },
      { asBefore669: true },
    )
    try {
      const types = new ContentTypeRepository(h.server.db)
      for (const [alias, name] of [
        ['policy', 'Terms'],
        ['note', 'Blog'],
        ['note', 'News'],
      ]) {
        const made = await h.post(`${V1}/document`, {
          documentType: { id: (await types.byAlias(alias as string))?.key },
          template: null,
          parent: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'First' }],
          variants: [{ culture: null, segment: null, name }],
        })
        expect(made.status, await made.clone().text()).toBe(201)
      }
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
      for (const group of ['editor', 'legal']) await signInAsGroup(h, group, `${group}@example.com`)
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('workspace merge takes --choice, the default for the rest, and refuses one it does not know', async () => {
    await as('editor@example.com')
    changed('Blog post', 'Blog')
    const unknown = run(
      'workspace',
      'merge',
      'Blog post',
      '--yes',
      '--choice',
      'releases.colour=red',
    )
    expect(unknown.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(unknown.err).toContain('There is no choice called "releases.colour".')
    const bare = run('workspace', 'merge', 'Blog post', '--yes', '--choice', 'releases.release')
    expect(bare.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(bare.err).toContain('<choice>=<option>')
    const merged = json<{ choices: Recorded[] }>(
      run(
        'workspace',
        'merge',
        'Blog post',
        '--yes',
        '--choice',
        'releases.release=wait',
        '--choice',
        'site.when=later',
        '--accept-lossy',
        'publishes-shared-draft',
        '-o',
        'json',
      ),
    )
    expect(merged.choices.map((c) => [c.key, c.option, c.default])).toEqual([
      ['releases.release', 'wait', false],
      ['releases.notify', 'no', true],
      ['site.when', 'later', false],
    ])
    changed('News post', 'News')
    const said = run(
      'workspace',
      'merge',
      'News post',
      '--yes',
      '--accept-lossy',
      'publishes-shared-draft',
    )
    expect(said.code, said.err).toBe(0)
    expect(said.out).toContain('Release  Publish now (default)')
    expect(said.out).toContain('When  Today (default)')
  }, 120_000)

  test('workspace send takes --choice; approvals choose changes it, saying who; the approval merges with it', async () => {
    await as('editor@example.com')
    changed('Terms update', 'Terms')
    const send = (...args: string[]) =>
      run('workspace', 'send', 'Terms update', ...args, '--accept-lossy', 'publishes-shared-draft')
    const dry = send('--dry-run', '--choice', 'releases.notify=yes')
    expect(dry.code, dry.err).toBe(0)
    expect(dry.out).toContain('Tell subscribers  Yes')
    expect(send('--choice', 'releases.notify=yes').code).toBe(0)

    await as('legal@example.com')
    const chose = run(
      'approvals',
      'choose',
      'Terms update',
      '--choice',
      'releases.release=wait',
      '--choice',
      'site.when=later',
    )
    expect(chose.code, chose.err).toBe(0)
    expect(chose.out).toContain('Wait for the next release')
    expect(chose.out).toContain('Changed by legal@example.com')
    const wrong = run('approvals', 'choose', 'Terms update', '--choice', 'releases.release=later')
    expect(wrong.code).not.toBe(0)
    expect(wrong.err).toContain('"later" is not an option of "releases.release"')
    const shown = json<{ choices: Array<{ key: string; option: string }> }>(
      run('approvals', 'show', 'Terms update', '-o', 'json'),
    )
    expect(shown.choices.map((c) => [c.key, c.option])).toEqual([
      ['releases.release', 'wait'],
      ['releases.notify', 'yes'],
      ['site.when', 'later'],
    ])
    const approved = run('approvals', 'approve', 'Terms update')
    expect(approved.code, approved.err).toBe(0)
    expect(approved.out).toContain('approved and merged')
  }, 180_000)
})
