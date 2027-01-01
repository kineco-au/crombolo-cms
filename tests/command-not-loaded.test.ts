/** Story 1317: a command whose file can't be read or parsed says what is wrong, and where. */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { unloadable, unreadIn } from '../packages/cli/src/unloadable.ts'
import { command } from './support/command.ts'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A folder with a plugin of the CLI beside it, which has these files. */
function withPlugin(files: Record<string, string>) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'crombolo-not-loaded-')))
  made.push(dir)
  const plugin = join(dir, 'node_modules', '@crombolo', 'cloud')
  const all = {
    'package.json': JSON.stringify({
      name: '@crombolo/cloud',
      version: '0.0.0',
      type: 'module',
      oclif: { commands: './src/commands', topicSeparator: ' ' },
    }),
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(plugin, path)), { recursive: true })
    writeFileSync(join(plugin, path), text)
  }
  return { dir, plugin }
}

describe('a command that can’t be loaded', () => {
  const CUT = "export const words = {\n  one: 'One',\n  two: 'Tw"
  const CASES = [
    [
      'its own file is cut short',
      { 'src/commands/cloud/hello.ts': CUT },
      'src/commands/cloud/hello.ts',
    ],
    [
      'a file it imports is',
      {
        'src/commands/cloud/hello.ts':
          "import { words } from '../../words.ts'\nexport default words\n",
        'src/words.ts': CUT,
      },
      'src/words.ts',
    ],
  ] as const
  for (const [says, files, at] of CASES)
    test(`says what is wrong where ${says}`, () => {
      const { dir, plugin } = withPlugin(files)
      const ran = command(['cloud', 'hello', '-o', 'json'], { cwd: dir, own: true })
      expect(ran.code).toBe(ERROR_KINDS.internal.exitCode)
      const message = `A command can’t be loaded. ${join(plugin, at)}, line 3: Unterminated string literal`
      expect(ran.err).toContain(message)
      expect(ran.err).not.toContain('readonly')
      expect(JSON.parse(ran.err.trim().split('\n').at(-1) ?? '{}').error).toMatchObject({
        kind: 'internal',
        message,
      })
    })
})

describe('which error it is, and what is said of it', () => {
  const cut = {
    name: 'BuildMessage',
    message: 'Unterminated string literal',
    position: { file: '/cli/list.ts', line: 3 },
  } as const
  const unreadable = {
    name: 'BuildMessage',
    message: 'EACCES reading "/cli/list.ts"',
    position: null,
  } as const
  const CASES = [
    ['a file cut short', cut, '/cli/list.ts, line 3: Unterminated string literal'],
    ['one that can’t be read', unreadable, 'EACCES reading "/cli/list.ts"'],
    [
      'the first of several',
      new AggregateError([cut, unreadable]),
      '/cli/list.ts, line 3: Unterminated string literal',
    ],
    ['an error of its own', new Error('Not here'), undefined],
    ['nothing', undefined, undefined],
  ] as const
  for (const [says, error, said] of CASES)
    test(says, () => {
      const found = unreadIn(error)
      expect(found && unloadable(found).message).toBe(said && `A command can’t be loaded. ${said}`)
    })
})
