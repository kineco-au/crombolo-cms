/**
 * The CLI as a script drives it (story 150): arguments parsed per command, help
 * that runs nothing, exit codes from one table, a JSON envelope on failure, and
 * `crombolo schema` valid against clispec v0.3.
 */

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { Writable } from 'node:stream'
import { ContentBusyError } from '@crombolo/data'
import { BackupRequiredError } from '@crombolo/server'
import Ajv2020 from 'ajv/dist/2020'
import { classify, retiredCommand } from '../packages/cli/src/classify.ts'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { drained } from '../packages/cli/src/main.ts'
import { buildManifest } from '../packages/cli/src/manifest.ts'
import { ROOT, sharedVersion } from '../scripts/packages.ts'
import type { RunOptions } from './support/command.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

// Each test starts the command line afresh, which a busy machine can hold up past 5 s.
setDefaultTimeout(30_000)

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crombolo-cli-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function run(
  args: string[],
  stdin?: string,
  env: Record<string, string> = {},
  options: Pick<RunOptions, 'own'> = {},
) {
  const proc = commandLive(args, {
    ...options,
    cwd: dir,
    stdin,
    env: {
      ...process.env,
      NO_COLOR: '1',
      CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
      CROMBOLO_COMPONENTS_DIR: join(dir, 'components'),
      ...env,
    },
  })
  const err = proc.err
  return {
    code: proc.code,
    out: proc.out,
    err,
    /** The JSON envelope: the last line of stderr. */
    envelope: () =>
      (JSON.parse(err.trim().split('\n').at(-1) ?? '{}') as { error?: Record<string, unknown> })
        .error ?? {},
  }
}

/** A site of the test's own in its folder, its compiled views where they find this package. */
const ownSite = () => ({
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: join(dir, 'site.db'),
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_COMPONENTS_CACHE_DIR: join(ROOT, 'output', 'cli-views', basename(dir)),
})
afterAll(() => rmSync(join(ROOT, 'output', 'cli-views'), { recursive: true, force: true }))

describe('arguments', () => {
  test('--help prints that command’s help and runs nothing', () => {
    const result = run(['upgrade', '--help'])
    expect(result.code).toBe(0)
    expect(result.out).toContain('--plan')
    expect(result.out).not.toContain('maintenance')
  })

  test('the root help lists the commands, schema among them', () => {
    const result = run(['--help'])
    expect(result.code).toBe(0)
    expect(result.out).toContain('schema')
    expect(result.out).toContain('types')
  })

  test('--version prints the version', () => {
    expect(run(['--version']).out).toContain(sharedVersion())
  })

  test('an unknown flag is a usage error, exit 2, before anything runs', () => {
    const result = run(['site', 'import', 'site.tgz', '--dyr-run'])
    expect(result.code).toBe(2)
    expect(result.err).toContain('--dyr-run')
  })

  test('an unknown command exits 2', () => {
    expect(run(['nonsense']).code).toBe(2)
  })

  test("a flag's value is never an argument", () => {
    // `json` belongs to -o; the URL is still the second argument, and the
    // failure is about reaching it.
    const result = run(['profile', 'add', '-o', 'json', 'origin', 'http://127.0.0.1:9'])
    expect(result.code).toBe(ERROR_KINDS.unavailable.exitCode)
    expect(result.envelope()).toMatchObject({ kind: 'unavailable' })
    expect(String(result.envelope().message)).toContain('127.0.0.1:9')
  })
})

describe('failures and outcomes', () => {
  test('in JSON mode a failure ends stderr with one envelope line, and stdout is empty', () => {
    const result = run(['site', 'revert', '-o', 'json'])
    expect(result.code).toBe(2)
    expect(result.out).toBe('')
    expect(result.envelope()).toMatchObject({ kind: 'usage' })
  })

  test('in text mode a failure says what to do, and a pipe still ends with the envelope', () => {
    const result = run(['site', 'revert'])
    expect(result.code).toBe(2)
    expect(result.err).toContain('site runs')
    expect(result.err).toContain('--help')
    expect(result.envelope()).toMatchObject({ kind: 'usage', exit_code: 2 })
  })

  test('site revert takes a run or --last, not both', () => {
    const result = run(['site', 'revert', 'some-run', '--last'])
    expect(result.code).toBe(2)
    expect(result.envelope()).toMatchObject({ kind: 'usage' })
  })

  test('site revert --last with nothing imported says so and changes nothing', () => {
    writeFiles(dir, { 'schema/schema.ts': SCHEMA_TS })
    const result = run(['site', 'revert', '--last'], undefined, {
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: join(dir, 'site.db'),
    })
    expect(result.code, result.err).toBe(0)
    expect(result.out).toContain('Nothing to revert.')
    expect(existsSync(join(dir, 'backups'))).toBe(false)
  })

  test('an unknown command fails the same way, before any command runs', () => {
    const result = run(['__nonexistent_command__'])
    expect(result.code).toBe(2)
    expect(result.envelope()).toMatchObject({ kind: 'usage' })
  })

  test('a different URL for a profile already named is a conflict, decided before any network', () => {
    writeFileSync(join(dir, 'profiles'), '[origin]\nurl = "https://one.example"\n')
    const result = run(['profile', 'add', 'origin', 'https://two.example', '--json'])
    expect(result.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(result.envelope()).toMatchObject({ kind: 'conflict' })
    expect(readFileSync(join(dir, 'profiles'), 'utf8')).toContain('one.example')
  })

  test('removing a profile that is not there changes nothing, and says so', () => {
    const result = run(['profile', 'remove', 'nowhere', '-o', 'json'])
    expect(result.code).toBe(0)
    expect(JSON.parse(result.out)).toEqual({ name: 'nowhere', changed: false })
  })

  test('a list is an items envelope', () => {
    const result = run(['profile', 'list', '-o', 'json'])
    expect(result.code).toBe(0)
    expect(JSON.parse(result.out)).toEqual({ items: [] })
  })

  test('a renamed command still runs under its old name, and says it is deprecated', () => {
    const result = run(['schema', 'check'])
    expect(result.err).toContain('types check')
    expect(result.code).toBe(ERROR_KINDS.not_found.exitCode)
  })

  // Story 167 broke the CLI on purpose: the old names are gone, not kept as aliases.
  test('the commands that became bundle commands are gone under their old names', () => {
    for (const old of [
      ['content', 'export'],
      ['content', 'import'],
      ['seed', 'apply'],
      // Story 241: `bundle install --code-into` does what it did.
      ['bundle', 'install-code', '.', 'out'],
    ])
      expect(run(old).code).toBe(ERROR_KINDS.usage.exitCode)
    // Four processes, on a runner busy with the Postgres shards beside it.
  }, 30_000)

  test('a command of the forms designer says what does its work now (story 752)', () => {
    const gone = run(['forms', 'field', 'add', 'contact', 'phone'])
    expect(gone.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(gone.err).toContain('`crombolo forms field')
    expect(gone.err).toContain('crombolo types property add|update|remove')
    for (const [command, says] of [
      ['forms:page:add', 'components/forms/<alias>.tsx'],
      ['forms:group:remove', 'components/forms/<alias>.tsx'],
      ['forms:handler:add', 'crombolo components new actions/<name>'],
      ['forms:workflow:add', 'crombolo components new actions/<name>'],
      ['forms:update', 'crombolo types update <type>'],
    ] as const)
      expect(retiredCommand(`command ${command} not found`)?.hint, command).toContain(says)
    expect(retiredCommand('command forms:nothing not found')).toBeUndefined()
  }, 30_000)

  test('bundle install refuses --wire with --profile, and --code-into with a grant', () => {
    const wired = run(['extension', 'install', '@acme/crm', '--wire', '--profile', 'production'])
    expect(wired.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(wired.err).toContain('--wire is gone')
    expect(
      run(['extension', 'install', '.', '--code-into', 'out', '--grant', 'documents.read']).code,
    ).toBe(ERROR_KINDS.usage.exitCode)
    // Two command lines started, each a few seconds on a loaded runner.
  }, 30_000)

  test('a check that finds problems exits with its outcome, its findings on stdout and no envelope', () => {
    // An empty folder has no database yet: status reports it as a problem.
    const result = run(['status', '-o', 'json'])
    const report = JSON.parse(result.out) as { problems: string[] }
    if (report.problems.length > 0) {
      expect(result.code).toBe(OUTCOMES.problems_found.code)
      expect(result.err).not.toContain('"kind"')
    } else expect(result.code).toBe(0)
  }, 30_000)

  test('a confirmation with no terminal refuses at once, naming the flag that answers it', () => {
    const result = run(['extension', 'purge', 'demo', '-o', 'json'], '')
    expect(result.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(result.envelope()).toMatchObject({ kind: 'confirmation_required' })
    expect(String(result.envelope().hint)).toContain('--yes')
  })

  test('Postgres with no backup taken is refused, saying how to take one', () => {
    const failure = classify(new BackupRequiredError())
    expect(failure.kind).toBe('refused')
    expect(failure.hint).toContain('--backup-taken')
    expect(failure.hint).toContain('CROMBOLO_PG_DUMP')
  })

  test('lock contention is a conflict to try again, whether the driver or a lock reports it', () => {
    for (const error of [
      new ContentBusyError('busy'),
      Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY_SNAPSHOT' }),
    ]) {
      const failure = classify(error)
      expect(failure.kind).toBe('conflict')
      expect(failure.message).toBe(error.message)
    }
  })

  test('--dry-run on a purge says what it would drop and drops nothing', () => {
    const result = run(['extension', 'purge', 'demo', '--dry-run', '-o', 'json'])
    expect(result.code).toBe(0)
    expect(JSON.parse(result.out)).toMatchObject({ id: 'demo', dropped: [], changed: false })
  })
})

describe('output on a slow pipe', () => {
  test('the CLI waits for what it wrote to drain before it ends', async () => {
    // A pipe that takes its time, as a busy CI runner's reader does: written
    // output queues, and a process ending now would lose what is queued.
    const taken: string[] = []
    const slow = new Writable({
      highWaterMark: 16,
      write(chunk, _encoding, done) {
        setTimeout(() => {
          taken.push(String(chunk))
          done()
        }, 5)
      },
    })
    for (let i = 0; i < 20; i++) slow.write(`line ${i}\n`)
    expect(taken.length).toBeLessThan(20)
    await drained([slow])
    expect(taken.join('')).toContain('line 19')
  })
})

describe('crombolo schema', () => {
  const schema = () => {
    const result = run(['schema'])
    expect(result.code).toBe(0)
    return JSON.parse(result.out) as {
      commands: Array<{ name: string; args?: Array<{ name: string }>; [key: string]: unknown }>
      errors: Array<{ kind: string; exit_code: number }>
      outcomes: Array<{ name: string; code: number }>
      global_args: Array<{ name: string }>
    }
  }

  test('describes the commands that write schema files (story 161)', () => {
    const names = schema().commands.map((c) => c.name)
    for (const name of ['languages add', 'languages list', 'forms new', 'workflows new'])
      expect(names, name).toContain(name)
  })

  test('validates against clispec v0.3, in a folder with no site', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false })
    const validate = ajv.compile(
      JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/clispec-v0.3.json'), 'utf8')),
    )
    const document = schema()
    expect(validate(document), JSON.stringify(validate.errors, null, 2)).toBe(true)
  })

  test('keeps the rules JSON Schema cannot: unique codes and names, and every reference declared', () => {
    const document = schema()
    const outcomeCodes = document.outcomes.map((o) => o.code)
    const errorCodes = document.errors.map((e) => e.exit_code)
    expect(outcomeCodes.filter((code) => errorCodes.includes(code))).toEqual([])
    expect(new Set(outcomeCodes).size).toBe(outcomeCodes.length)
    const names = document.commands.map((c) => c.name)
    expect(new Set(names).size).toBe(names.length)
    const kinds = new Set(document.errors.map((e) => e.kind))
    const outcomes = new Set(document.outcomes.map((o) => o.name))
    const globals = new Set(document.global_args.map((a) => a.name))
    for (const command of document.commands) {
      for (const kind of (command.errors as string[]) ?? [])
        expect(kinds.has(kind), `${command.name}: ${kind}`).toBe(true)
      for (const name of (command.outcomes as string[]) ?? []) expect(outcomes.has(name)).toBe(true)
      const declared = new Set([...(command.args ?? []).map((a) => a.name), ...globals])
      for (const key of ['confirmation_bypass_arg', 'fields_arg'])
        if (command[key])
          expect(declared.has(command[key] as string), `${command.name}: ${key}`).toBe(true)
      const pagination = command.pagination as Record<string, string> | undefined
      for (const arg of Object.entries(pagination ?? {}).filter(([k]) => k.endsWith('_arg')))
        expect(declared.has(arg[1]), `${command.name}: ${arg[0]}`).toBe(true)
      if (command.confirmation_bypass_arg)
        expect(command.errors as string[]).toContain('confirmation_required')
    }
  })

  test('declares an explicit JSON flag globally, and text as the piped default', () => {
    const document = schema() as unknown as {
      output: { piped: string }
      global_args: Array<{ name: string; enum?: string[] }>
    }
    expect(document.output.piped).toBe('text')
    expect(document.global_args.find((a) => a.name === '--output')?.enum).toContain('json')
  })

  test('narrows to a command path, and refuses one that is not there', () => {
    const narrowed = JSON.parse(run(['schema', 'site', 'apply']).out) as {
      commands: { name: string }[]
    }
    expect(narrowed.commands.map((c) => c.name)).toEqual(['site apply'])
    expect(run(['schema', 'nothing', 'here']).code).toBe(ERROR_KINDS.not_found.exitCode)
  })

  test('every command has a description and declares its effects', () => {
    for (const command of schema().commands) {
      expect(String(command.description).length, command.name).toBeGreaterThan(0)
      expect(['read_only', 'idempotent', 'non_idempotent']).toContain(command.effects as string)
    }
  })
})

describe('the oclif manifest', () => {
  test('caches every command with its clispec spec, at the package version', async () => {
    const manifest = await buildManifest()
    expect(manifest.version).toBe(sharedVersion())
    const ids = Object.keys(manifest.commands)
    for (const id of ['start', 'types:check', 'bundle:apply', 'push', 'schema'])
      expect(ids).toContain(id)
    for (const [id, command] of Object.entries(manifest.commands))
      expect((command as { spec?: { effects?: string } }).spec?.effects, id).toBeDefined()
  })
})

describe('init', () => {
  test('scaffolds into an empty directory, or one holding only a fresh repository', () => {
    mkdirSync(join(dir, '.git'))
    const result = run(['init', '--name', 'Empty'])
    expect(result.code, result.err).toBe(0)
    expect(existsSync(join(dir, 'package.json'))).toBe(true)
  })

  test('refuses a directory that is not empty, writing nothing, unless --force', () => {
    writeFileSync(join(dir, 'package.json'), '{"name":"mine"}')
    const refused = run(['init', '--template', 'basic', '--json'])
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.envelope()).toMatchObject({ kind: 'refused' })
    expect(String(refused.envelope().message)).toContain('package.json')
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toBe('{"name":"mine"}')
    expect(existsSync(join(dir, 'crombolo.config.ts'))).toBe(false)

    const forced = run(['init', '--name', 'Forced', '--force'])
    expect(forced.code, forced.err).toBe(0)
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).not.toBe('{"name":"mine"}')
  })

  test('refuses --next for a template with a Next.js version of its own, naming it', () => {
    const templates = mkdtempSync(join(tmpdir(), 'crombolo-templates-'))
    try {
      writeFiles(templates, {
        'demo/harbourstone/template.json': '{"name":"Harbourstone"}',
        'demo/harbourstone-next/template.json': '{"name":"Harbourstone (Next.js)","next":true}',
      })
      const refused = run(
        ['init', '--template', 'demo/harbourstone', '--next', '--json'],
        undefined,
        { CROMBOLO_TEMPLATES_DIR: templates },
      )
      expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(String(refused.envelope().message)).toContain(
        '"demo/harbourstone" has a Next.js version',
      )
      expect(String(refused.envelope().hint)).toContain(
        'crombolo init --template demo/harbourstone-next',
      )
      expect(readdirSync(dir)).toEqual([])
    } finally {
      rmSync(templates, { recursive: true, force: true })
    }
  })

  test('lists the templates in any directory', () => {
    writeFileSync(join(dir, 'notes.txt'), 'here')
    const result = run(['init', '--template', 'list'])
    expect(result.code, result.err).toBe(0)
    expect(result.out).toContain('basic')
  })
})

describe('components new', () => {
  test('writes an e-mail template under emails/', () => {
    writeFiles(dir, { 'schema/schema.ts': SCHEMA_TS })
    const email = run(['components', 'new', 'emails/receipt', '-o', 'json'], undefined, ownSite())
    expect(email.code, email.err).toBe(0)
    const result = JSON.parse(email.out) as { created: string }
    expect(result).toMatchObject({ template: false, email: true })
    // Wherever the environment puts components/: the suite's own container moves it.
    expect(result.created).toEndWith('emails/receipt.tsx')
    const written = readFileSync(resolve(dir, result.created), 'utf8')
    expect(written).toContain("import type { EmailProps } from '@crombolo/crombolo'")
    expect(written).toContain('export default function Receipt(')

    const plain = run(['components', 'new', 'shared/header', '-o', 'json'], undefined, ownSite())
    expect(JSON.parse(plain.out)).toMatchObject({ template: false, email: false })
  }, 10_000)

  test('writes the markup shared by forms, and leaves a form to `forms new`', () => {
    writeFiles(dir, { 'schema/schema.ts': SCHEMA_TS })
    const any = run(['components', 'new', 'forms/default', '-o', 'json'], undefined, ownSite())
    expect(any.code, any.err).toBe(0)
    const { created } = JSON.parse(any.out) as { created: string }
    expect(created).toEndWith('forms/default.tsx')
    expect(readFileSync(resolve(dir, created), 'utf8')).toContain('{Object.values(fields)}')

    const one = run(['components', 'new', 'forms/contactUs', '-o', 'json'], undefined, ownSite())
    expect(one.code).not.toBe(0)
    expect(one.err + one.out).toContain('crombolo forms new contactUs --type <type>')
  }, 10_000)
})

describe('writing schema from the command line (story 161)', () => {
  test('types, data types, languages, forms, workflows and webhooks, each refusing what would not apply', () => {
    // In here, where its form finds this package.
    rmSync(dir, { recursive: true, force: true })
    dir = mkdtempSync(join(ROOT, 'output', 'cli-'))
    writeFiles(dir, {
      'schema/schema.ts': SCHEMA_TS,
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ESNext',
          module: 'ESNext',
          moduleResolution: 'bundler',
          jsx: 'react-jsx',
          jsxImportSource: '@crombolo/crombolo',
          strict: true,
          skipLibCheck: true,
          allowImportingTsExtensions: true,
          noEmit: true,
          types: ['bun'],
        },
      }),
      'components/content-types/home.type.ts': `import { pageType } from '@crombolo/crombolo/schema'\n\nexport const home = pageType({ name: 'Home', allowAtRoot: true })\n`,
    })
    // A database of this test's own, whichever dialect the suite runs on; the suite keeps
    // its components elsewhere, and this site's are beside its schema.
    const env = ownSite()
    const cli = (...args: string[]) => run([...args, '-o', 'json'], undefined, env)
    const ok = (...args: string[]) => {
      const result = cli(...args)
      expect(result.code, `${args.join(' ')}\n${result.out}${result.err}`).toBe(0)
      return JSON.parse(result.out) as Record<string, unknown>
    }
    const refused = (kind: string, ...args: string[]) => {
      const result = cli(...args)
      expect(result.envelope(), args.join(' ')).toMatchObject({ kind })
      return result
    }
    const file = (path: string) => readFileSync(join(dir, path), 'utf8')

    ok('types', 'new', 'content-type', 'feature', '--element')
    expect(
      ok('types', 'new', 'data-type', 'pageBlocks', '--editor', 'block-list', '--block', 'feature')
        .created,
    ).toEqual(['components/data-types/pageBlocks.type.ts'])
    expect(file('components/data-types/pageBlocks.type.ts')).toContain(
      'blocks: [{ element: feature }]',
    )
    refused('conflict', 'types', 'new', 'data-type', 'pageBlocks', '--editor', 'block-list')
    refused(
      'refused',
      'types',
      'new',
      'data-type',
      'flag',
      '--editor',
      'toggle',
      '--max-chars',
      '3',
    )
    refused(
      'refused',
      'types',
      'new',
      'data-type',
      'picker',
      '--editor',
      'element-picker',
      '--allow',
      'nothing',
    )

    // An alias that names nothing is refused before anything is written.
    refused('refused', 'types', 'new', 'content-type', 'contentPage', '--compose', 'nothing')
    expect(existsSync(join(dir, 'components', 'content-types', 'contentPage.type.ts'))).toBe(false)
    ok(
      'types',
      'new',
      'content-type',
      'contentPage',
      '--at-root',
      '--allow-child',
      'contentPage',
      '--list-view',
      '--vary-by-culture',
    )
    const page = file('components/content-types/contentPage.type.ts')
    expect(page).toContain('collection: listViewContent')
    expect(page).toContain('return [contentPage]')
    expect(page).not.toContain('key:')

    ok('languages', 'add', 'fr-FR', '--fallback', 'en-US')
    expect(ok('languages', 'list').languages).toEqual([
      {
        iso: 'en-US',
        name: 'English (United States)',
        default: true,
        mandatory: false,
        fallback: null,
      },
      {
        iso: 'fr-FR',
        name: 'French (France)',
        default: false,
        mandatory: false,
        fallback: 'en-US',
      },
    ])
    refused('conflict', 'languages', 'add', 'fr-FR')
    refused('refused', 'languages', 'add', 'de-DE', '--fallback', 'it-IT')

    ok('types', 'new', 'enquiry', '--kind', 'form')
    // In a process of its own: Bun takes its JSX from the tsconfig.json of the first site it reads.
    const form = ['forms', 'new', 'contact', '--type', 'enquiry']
    const drawn = run(form, undefined, env, { own: true })
    expect(drawn.code, drawn.out + drawn.err).toBe(0)
    expect(file('components/forms/contact.tsx')).toContain('type: enquiry')
    refused('conflict', 'forms', 'new', 'contact', '--type', 'enquiry')

    ok('workflows', 'new', 'signOff', '--content-type', 'contentPage')
    refused('refused', 'workflows', 'new', 'other', '--content-type', 'nothing')

    // Story 708: the command works on the running site, which imports its views.
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'))
    ok(
      'webhooks',
      'new',
      'searchIndex',
      '--url',
      'https://search.example/hook',
      '--event',
      'Crombolo.ContentPublish',
      '--content-type',
      'contentPage',
    )
    // Story 708: made on the site, not in its files.
    expect(existsSync(join(dir, 'schema', 'webhooks'))).toBe(false)
    expect(JSON.parse(cli('webhooks', 'show', 'searchIndex').out)).toMatchObject({
      contentTypes: ['contentPage'],
    })
    refused(
      'conflict',
      'webhooks',
      'new',
      'searchIndex',
      '--url',
      'https://x.example/',
      '--event',
      'Crombolo.ContentPublish',
    )
    refused('refused', 'webhooks', 'new', 'bad', '--url', 'ftp://x', '--event', 'Nope')

    ok('types', 'check', '--static')
  }, 120_000)
})

describe('a type written in TypeScript (story 496)', () => {
  test('is checked with its file and line, and a command changes it where it differs (497)', () => {
    mkdirSync(join(dir, 'components', 'content-types'), { recursive: true })
    writeFiles(dir, { 'schema/schema.ts': SCHEMA_TS })
    const file = join(dir, 'components', 'content-types', 'landing.type.ts')
    const text =
      "// The front door.\nimport { pageType } from '@crombolo/crombolo/schema'\n\nexport const landing = pageType({\n  name: 'Landing', // as editors see it\n})\n"
    writeFileSync(file, text)
    // The suite keeps its components elsewhere; this site's are beside its schema.
    const env = ownSite()
    const cli = (...args: string[]) => run([...args, '-o', 'json'], undefined, env)

    expect(cli('types', 'check', '--static').code).toBe(0)
    expect(cli('types', 'update', 'landing', '--name', 'Landing page').code).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(text.replace("'Landing',", "'Landing page',"))

    // A new type is written the way the site's others are, and a rename takes the file.
    expect(cli('types', 'new', 'content-type', 'promo', '--name', 'Promo').code).toBe(0)
    expect(
      readFileSync(join(dir, 'components', 'content-types', 'promo.type.ts'), 'utf8'),
    ).toContain('export const promo = pageType({')
    expect(cli('types', 'rename', 'promo', 'offer').code).toBe(0)
    expect(existsSync(join(dir, 'components', 'content-types', 'promo.type.ts'))).toBe(false)
    expect(
      readFileSync(join(dir, 'components', 'content-types', 'offer.type.ts'), 'utf8'),
    ).toContain('export const offer = pageType({')
    expect(cli('types', 'remove', 'offer').code).toBe(0)
    expect(existsSync(join(dir, 'components', 'content-types', 'offer.type.ts'))).toBe(false)

    writeFileSync(file, text.replace("'Landing',", "'Landing' + 1,"))
    const broken = cli('types', 'check', '--static')
    expect(broken.code).not.toBe(0)
    expect(`${broken.out}${broken.err}`).toContain('components/content-types/landing.type.ts')
    expect(`${broken.out}${broken.err}`).toContain('`+` is not allowed')
  }, 60_000)
})

describe('block components (story 184)', () => {
  test('components new --block writes a typed block component for an element type only', () => {
    writeFiles(dir, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  properties: { said: { type: textstring, name: 'Said' } },
})
`,
      'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`,
    })
    // The suite keeps its components elsewhere; this site's are beside its schema.
    const env = ownSite()
    const made = run(['components', 'new', '--block', 'quote', '-o', 'json'], undefined, env)
    expect(made.code, made.err).toBe(0)
    const result = JSON.parse(made.out) as { created: string; block: boolean }
    expect(result.block).toBe(true)
    expect(result.created).toEndWith('content-types/quote.tsx')
    const written = readFileSync(resolve(dir, result.created), 'utf8')
    expect(written).toContain("import type { BlockProps } from '@crombolo/crombolo'")
    expect(written).toContain("import type { quote } from './quote.type.ts'")
    expect(written).toContain("content.text('said')")

    expect(
      run(['components', 'new', '--block', 'contentPage'], undefined, env).envelope(),
    ).toMatchObject({
      kind: 'usage',
    })
    expect(
      run(['components', 'new', '--block', 'nothing'], undefined, env).envelope(),
    ).toMatchObject({
      kind: 'usage',
    })
    expect(run(['components', 'new', '--block', 'quote'], undefined, env).envelope()).toMatchObject(
      {
        kind: 'conflict',
      },
    )

    // A template that names no type is reported, and breaks nothing (story 520).
    writeFileSync(resolve(dir, result.created, '..', 'ghost.tsx'), 'export default () => <p />\n')
    const checked = JSON.parse(run(['components', 'check', '-o', 'json'], undefined, env).out) as {
      strayTemplates: string[]
    }
    expect(checked.strayTemplates).toEqual(['content-types/ghost'])
  }, 60_000)

  test('components check names a public file at a reserved address (story 284)', () => {
    mkdirSync(join(dir, 'public', 'css'), { recursive: true })
    writeFileSync(join(dir, 'public', 'css', 'site.css'), '')
    writeFileSync(join(dir, 'public', 'robots.txt'), '')
    const result = run(['components', 'check', '-o', 'json'])
    expect(JSON.parse(result.out).publicClashes).toEqual([
      { file: 'css/site.css', kind: 'reserved', address: '/css/site.css' },
      { file: 'robots.txt', kind: 'generated', address: '/robots.txt' },
    ])
    expect(run(['components', 'check']).out).toContain('public/css/site.css never answers')
  }, 60_000)
})

describe('components gaps (story 281)', () => {
  test('lists the gaps in a site, and check lists them without failing', () => {
    // The suite's own container moves components/, so this states where it is.
    const gaps = (...args: string[]) =>
      run(['components', ...args], undefined, { CROMBOLO_COMPONENTS_DIR: 'components' })
    const empty = gaps('gaps')
    expect(empty.code, empty.err).toBe(0)
    expect(empty.out).toContain('No gaps.')

    mkdirSync(join(dir, 'components'), { recursive: true })
    writeFileSync(
      join(dir, 'components', 'home.tsx'),
      `import { Gap } from '@crombolo/crombolo'
export default () => (
  <main>
    <Gap reason="The shop" was="Basket()" />
    <Gap reason={why()} />
  </main>
)
const why = () => 'later'
export const Title = ({ model }) => <h1>{model.text('title').toUpperCase()}</h1>
`,
    )
    const text = gaps('gaps')
    expect(text.code, text.err).toBe(0)
    expect(text.out).toContain('components/home.tsx:4  The shop (was: Basket())')
    expect(text.out).toContain('components/home.tsx:5  (set in code)')

    const listed = JSON.parse(gaps('gaps', '-o', 'json').out) as {
      items: unknown[]
    }
    expect(listed.items).toEqual([
      { file: 'components/home.tsx', line: 4, reason: 'The shop', was: 'Basket()' },
      { file: 'components/home.tsx', line: 5, reason: null, was: null },
    ])

    // So that the template imports, as it would on a site.
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'))
    const checked = gaps('check', '-o', 'json')
    expect(checked.code, checked.err).toBe(0)
    expect(JSON.parse(checked.out)).toMatchObject({
      gaps: listed.items,
      // Story 582: what a click in the preview does not find.
      altered: [{ file: 'components/home.tsx', line: 9, field: 'title' }],
    })
  }, 60_000)
})

describe('generate --delivery (story 052)', () => {
  test('needs --out, because the types belong in the app', () => {
    const result = run(['generate', '--delivery'])
    expect(result.code).toBe(2)
    expect(result.envelope()).toMatchObject({ kind: 'usage' })
    expect(result.err).toContain('--out')
  })

  test('writes the Delivery API types from another schema directory', () => {
    const schema = join(ROOT, 'sites/harbourstone/schema')
    const result = run(['generate', '--delivery', '--schema', schema, '--out', 'app/cms-types.ts'])
    expect(result.code).toBe(0)
    const written = readFileSync(join(dir, 'app/cms-types.ts'), 'utf8')
    expect(written).toContain('export interface DeliveryTypes {')
    expect(written).toContain("from '@crombolo/delivery-client'")
    // Its contact form is a component since story 751.
    expect(written).toContain('contactEnquiry: ContactEnquiryForm')
  })

  test('and what each form asks, as the single-page Harbourstone keeps them (story 748)', () => {
    const site = join(ROOT, 'sites/harbourstone-spa')
    const schema = join(site, 'schema')
    const result = run(['generate', '--delivery', '--schema', schema, '--out', 'app/cms-types.ts'])
    expect(result.code, result.err).toBe(0)
    const written = readFileSync(join(dir, 'app/cms-types.ts'), 'utf8')
    expect(written).toContain('contactEnquiry: ContactEnquiryForm')
    expect(written).toBe(readFileSync(join(site, 'web/lib/cms-types.gen.ts'), 'utf8'))
  })

  test('is refused, naming the line, where a form cannot be read', () => {
    const type =
      "import { formType, textstring } from '@crombolo/crombolo/schema'\nexport const visit = formType({ name: 'Visit', properties: { a: { type: textstring, name: 'A' } } })\n"
    const form =
      "import { defineForm } from '@crombolo/crombolo'\nimport { visit } from '../content-types/visit.type.ts'\nexport const Visits = defineForm({ name: 'Vis'.concat('its'), type: visit })\n"
    writeFiles(dir, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/visit.type.ts': type,
      'components/forms/visits.tsx': form,
    })
    const result = run(['generate', '--delivery', '--schema', join(dir, 'schema'), '--out', 'x.ts'])
    expect(result.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(result.err).toContain('components/forms/visits.tsx:3')
    expect(existsSync(join(dir, 'x.ts'))).toBe(false)
  })
})

describe('types purge (story 382)', () => {
  test('is refused sooner than the site allows after a retirement, saying how long', () => {
    mkdirSync(join(dir, 'schema'), { recursive: true })
    const result = run(
      ['types', 'purge', '--older-than', '3', '--backup-taken', '-o', 'json'],
      undefined,
      { CROMBOLO_PURGE_AFTER_DAYS: '30' },
    )
    expect(result.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(result.envelope().message).toContain('at least 30 day(s) ago')
  })
})
