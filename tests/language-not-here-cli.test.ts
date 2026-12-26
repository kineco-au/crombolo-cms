/**
 * Story 897 from the command line and through an agent: a page is not written in a language that
 * the site lacks, or that only the workspace has, in a site's own folder and with `--profile`.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { DE, EN } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const FR = 'fr-FR'
const BIN = join(import.meta.dir, '..', 'packages', 'cli', 'bin', 'crombolo.ts')
const FRENCH = `import { language } from '@crombolo/crombolo/schema'
export const frFR = language({ iso: '${FR}', name: 'French' })
`
const PAGE = `/Bulletin ${EN}`
const LACKS = `The site has no language "${FR}".`
const ADDED = `${FR} is only in this workspace. You can write in it once the workspace is published.`
const french = [
  'content',
  'update',
  PAGE,
  '--culture',
  FR,
  '--set',
  'title=Salut',
  '--name',
  'Bulletin',
]

for (const [where, open] of Object.entries({
  'in this folder': folderSite,
  'with --profile': hostedSite,
}))
  test(`a language that isn't there is refused ${where} (${dialectUnderTest})`, async () => {
    const { run, draft, inDb } = await open(cleanup, {})
    const before = await draft()
    const refused = await run('admin', ...french)
    expect(refused.code, refused.out).not.toBe(0)
    expect(refused.err).toContain(LACKS)

    for (const args of [
      ['content', 'publish', PAGE],
      ['content', 'publish', PAGE, '--at', '2099-01-01T09:00:00Z'],
      ['content', 'publish', PAGE, '--descendants'],
      ['content', 'unpublish', PAGE],
      ['content', 'unpublish', PAGE, '--at', '2099-01-01T09:00:00Z'],
      ['content', 'unschedule', PAGE],
    ]) {
      const act = await run('admin', ...args, '--culture', FR)
      expect(act.code, args.join(' ') + act.out).not.toBe(0)
      expect(act.err, args.join(' ')).toContain(LACKS)
    }

    const there = ['--workspace', 'French']
    const made = await run('admin', 'workspace', 'open', 'French')
    expect(made.code, made.err).toBe(0)
    await inDb(async (db) => {
      const [workspace] = await new WorkspaceRepository(db).allNamed('French')
      await new WorkspaceFileRepository(db).write(workspace?.id ?? 0, 'schema/languages.ts', FRENCH)
    })
    const inWorkspace = await run('admin', ...french, ...there)
    expect(inWorkspace.code, inWorkspace.out).not.toBe(0)
    expect(inWorkspace.err).toContain(ADDED)
    const back = await run('admin', 'content', 'bring-back', PAGE, '--culture', FR, ...there)
    expect(back.code, back.out).not.toBe(0)
    expect(back.err).toContain(ADDED)
    const german = ['content', 'update', PAGE, '--culture', DE, '--set', 'title=Neu', ...there]
    const saved = await run('admin', ...german)
    expect(saved.code, saved.err).toBe(0)
    expect(await draft()).toEqual(before)
  })

describe('an agent', () => {
  test('is refused the same', async () => {
    const { here, draft } = await folderSite(cleanup, {})
    const before = await draft()
    const client = new Client({ name: 'a test agent', version: '1.0.0' })
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [BIN, 'mcp'],
        cwd: here.dir,
        env: here.env(),
        stderr: 'ignore',
      }),
    )
    try {
      const answer = await client.callTool({
        name: 'content_update',
        arguments: { page: PAGE, culture: FR, name: 'Bulletin', set: ['title=Salut'] },
      })
      expect(answer.isError).toBe(true)
      expect(JSON.stringify(answer.content)).toContain('The site has no language')
    } finally {
      await client.close()
    }
    expect(await draft()).toEqual(before)
  })
})
