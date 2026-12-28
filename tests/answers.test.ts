/**
 * Story 948: a test can't pass by doing nothing. A change refused that it never looks at, or a
 * server error it does not say it is about, fails it; and no test goes round what notes them.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..')

test('what a test leaves unsaid fails it, and what it says does not', async () => {
  const run = Bun.spawn(
    ['bun', 'test', './tests/fixtures/answers-cases.ts', '--timeout', '20000'],
    {
      cwd: ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, CI: '', GITHUB_ACTIONS: '' },
    },
  )
  const [out, err] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ])
  const output = out + err
  const ended = [...output.matchAll(/^\((pass|fail)\) (fails|passes) > (.+?)(?: \[[^\]]+\])?$/gm)]
  // Bun lists each failure again at the end of a long run.
  const wrong = ended.filter(([, how, meant]) => how !== meant?.slice(0, 4))
  expect(wrong.map(([line]) => line)).toEqual([])
  expect(new Set(ended.map(([, , meant, name]) => `${meant} ${name}`)).size, output).toBe(16)

  // Each says which call, how it was answered and where it was sent from.
  expect(output).toMatch(/DELETE \S+\/document\/\S+948 was refused with 404, and the test never/)
  expect(output).toMatch(/sent from tests\/fixtures\/answers-cases\.ts:\d+/)
  // A server error says what was logged, or thrown.
  expect(output).toContain('GET / was answered 500')
  expect(output).toMatch(/logged:\n[^\n]*the oven is out/)
  expect(output).toMatch(/threw: Error: the disk is gone/)
}, 60_000)

function files(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    // The browser suite is Playwright's, with servers of its own.
    if (entry.isDirectory()) {
      if (!['browser', 'node_modules'].includes(entry.name)) files(path, out)
    } else if (/\.tsx?$/.test(entry.name)) out.push(path)
  }
  return out
}

/** Docker's shared folder on macOS now and then says a file it has just listed isn't there. */
function textOf(path: string, tries = 5): string {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (tries === 0) throw error
    Bun.sleepSync(100)
    return textOf(path, tries - 1)
  }
}

const sources = files(join(ROOT, 'tests')).map((path) => ({
  file: relative(ROOT, path).split('\\').join('/'),
  text: textOf(path),
}))

test('every test starts its servers from the harness, which watches them', () => {
  const round = sources.filter(
    ({ file, text }) =>
      file !== 'tests/support/harness.ts' &&
      (/import \{[^}]*\bcreateServer\b[^}]*\} from '@crombolo\/server'/.test(text) ||
        /\{[^}]*\bcreateServer\b[^}]*\} = await import\('@crombolo\/server'\)/.test(text)),
  )
  expect(
    round.map(({ file }) => file),
    "take createServer from './support/harness.ts'",
  ).toEqual([])
})

test('every test about a server error is listed in docs/testing.md, with why', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'testing.md'), 'utf8')
  const start = doc.indexOf('### Tests about server errors')
  const section = doc.slice(start, doc.indexOf('\n## ', start + 1))
  const listed: string[] = []
  for (const line of section.split('\n')) {
    const row = /^\| `([^`]+)` \| (.+?) \| (.+) \|$/.exec(line)
    if (!row) continue
    expect(row[3]?.trim().length, `${row[1]}: ${row[2]} says why`).toBeGreaterThan(10)
    listed.push(`${row[1]} | ${row[2]}`)
  }
  const found = new Set<string>()
  for (const { file, text } of sources) {
    if (['tests/answers.test.ts', 'tests/fixtures/answers-cases.ts'].includes(file)) continue
    for (const { index } of text.matchAll(/\bexpectServerError\(/g)) {
      if (file === 'tests/support/answers.ts') continue
      const before = text.slice(0, index)
      const title = [
        ...before.matchAll(/^\s*(?:test|it)(?:\.\w+\([^\n]*\))?\(\s*(['"`])((?:(?!\1).)+)\1/gm),
      ].at(-1)?.[2]
      // A title made as it runs is listed by its start.
      found.add(`${file} | ${title?.replace(/ *\$\{.*/, ' …') ?? 'outside a test'}`)
    }
  }
  expect([...found].sort(), 'docs/testing.md: a row for each, and none for a test gone').toEqual(
    listed.sort(),
  )
})
