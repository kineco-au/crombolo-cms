/**
 * The examples in docs/actions.md, run: every block that begins with its file's name is
 * written into a site, type-checked as a site would be, checked as `crombolo components check`
 * does, and the guide's own `bun test` run there.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { generateTypes, loadSchemaDirectory } from '@crombolo/schema'
import { ROOT } from '../scripts/packages.ts'
import { commandLines } from './support/doc-commands.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

const GUIDE = readFileSync(join(ROOT, 'docs', 'actions.md'), 'utf8')

const TYPES = {
  'components/content-types/profilePage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const profilePage = pageType({ name: 'Profile page', allowAtRoot: true })
`,
}

/** Each fenced block whose first line names its file. */
function examples(): Map<string, string> {
  const files = new Map<string, string>()
  for (const [, indent, text] of GUIDE.matchAll(/^( *)```tsx?\n([\s\S]*?)^\1```/gm)) {
    const block = (text as string).replaceAll(new RegExp(`^${indent}`, 'gm'), '')
    const named = /^\/\/ ((?:components|tests)\/\S+|crombolo\.config\.ts)/.exec(block)
    if (named) files.set(named[1] as string, block)
  }
  return files
}

let site: LocalSite

beforeAll(() => {
  site = localSite('docs-actions')
  for (const [file, text] of [
    ...Object.entries(TYPES),
    ...examples(),
    ['package.json', '{ "name": "site", "type": "module" }\n'] as const,
  ]) {
    mkdirSync(dirname(join(site.dir, file)), { recursive: true })
    writeFileSync(join(site.dir, file), text)
  }
  writeFileSync(
    join(site.dir, 'schema', 'content-types.d.ts'),
    generateTypes(loadSchemaDirectory(join(site.dir, 'schema')).set),
  )
})
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

describe('docs/actions.md', () => {
  test('has the files it names', () => {
    expect([...examples().keys()].sort()).toEqual([
      'components/actions/account.ts',
      'components/actions/feedback.ts',
      'components/actions/newsletter.ts',
      'components/actions/profile.ts',
      'components/content-types/profilePage.tsx',
      'components/lib/mail.ts',
      'components/lib/payments.ts',
      'components/lib/photos.ts',
      'components/lib/where.ts',
      'crombolo.config.ts',
      'tests/account.test.ts',
    ])
  })

  test('type-checks, as a site’s own tsconfig would check it', async () => {
    const own = (await Bun.file(join(ROOT, 'apps/site/tsconfig.json')).json()) as {
      compilerOptions: Record<string, unknown>
    }
    writeFileSync(
      join(site.dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: own.compilerOptions,
        include: ['components', 'schema', 'tests', 'crombolo.config.ts'],
      }),
    )
    const tsc = Bun.spawnSync(['bun', 'node_modules/typescript/bin/tsc', '-p', site.dir], {
      cwd: ROOT,
    })
    expect(tsc.stdout.toString().trim()).toBe('')
    expect(tsc.exitCode).toBe(0)
  }, 60_000)

  test('its own test passes, with nothing sent', () => {
    const run = Bun.spawnSync(['bun', 'test', './tests/account.test.ts'], {
      cwd: site.dir,
      env: site.env(),
      stdin: 'ignore',
    })
    expect(run.exitCode, run.stdout.toString() + run.stderr.toString()).toBe(0)
  }, 60_000)

  test('its `components intercept` lines run in order, and print what it says', () => {
    const runs = commandLines(GUIDE).filter(([, second]) => second === 'intercept')
    expect(runs).toHaveLength(2)
    const printed = runs.map((args) => {
      const run = cli(site, args)
      expect(run.code, run.out + run.err).toBe(0)
      return run.out
    })
    expect(GUIDE).toContain(`\`\`\`\n${printed[0]}\`\`\``)
    expect(printed[1]).toStartWith('Change a member')
  }, 120_000)

  test('its list of what each action has intercepted is the site’s', () => {
    const listed = cli(site, ['components', 'list', '--actions'])
    expect(listed.code, listed.err).toBe(0)
    expect(GUIDE).toContain(`\`\`\`\n${listed.out}\`\`\``)
  }, 60_000)
})
