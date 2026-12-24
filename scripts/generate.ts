#!/usr/bin/env bun
/**
 * Brings every generated file in the repository up to date (story 798,
 * `docs/development.md`, "Generated files"):
 *
 *   bun run generate           write them, and name each file changed
 *   bun run generate --check   write nothing; exit 1 naming each file out of date
 */
import { existsSync, rmSync } from 'node:fs'
import { relative } from 'node:path'
import { MANIFEST_FILE } from '../packages/cli/src/manifest.ts'
import { type Change, changeLine, type Report } from './generated.ts'
import { ROOT } from './packages.ts'

/** The package scripts it runs, in the order what they write depends on each other. */
export const STEPS = [
  'editors:table',
  'localizations:build',
  'api:snapshot',
  'cli:spec',
  'docs:config',
  'build:template',
] as const

/** The report a step ends with, or undefined when it did not get that far. */
function reportIn(stdout: string): Report | undefined {
  try {
    const report = JSON.parse(stdout.trimEnd().split('\n').at(-1) ?? '')
    return Array.isArray(report?.changes) ? report : undefined
  } catch {
    return undefined
  }
}

async function run(check: boolean): Promise<number> {
  const changes: Change[] = []
  // A manifest left by a pack is read in place of the commands, so what they say now is missed.
  if (existsSync(MANIFEST_FILE)) {
    if (!check) rmSync(MANIFEST_FILE)
    const change: Change = { path: relative(ROOT, MANIFEST_FILE), change: 'removed' }
    console.log(`  cli:manifest\n    ${changeLine(change, check)}`)
    changes.push(change)
  }
  for (const step of STEPS) {
    const child = Bun.spawn(
      [process.execPath, 'run', '--silent', step, '--json', ...(check ? ['--check'] : [])],
      { cwd: ROOT, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' },
    )
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])
    const report = reportIn(stdout)
    const stale = check && code === 1 && (report?.changes.length ?? 0) > 0
    if (!report || (code !== 0 && !stale)) {
      console.error(`${stdout}${stderr}`.trimEnd())
      console.error(`\n${step} failed, so nothing after it was ${check ? 'checked' : 'run'}.`)
      if (check && changes.length > 0)
        console.error('A file out of date above may be why: run `bun run generate`.')
      return 1
    }
    changes.push(...report.changes)
    console.log(`  ${step}${report.changes.length === 0 ? ': up to date' : ''}`)
    for (const change of report.changes) console.log(`    ${changeLine(change, check)}`)
    for (const note of report.notes) console.log(`    ${note}`)
  }
  const files = `${changes.length} file${changes.length === 1 ? '' : 's'}`
  if (changes.length === 0) console.log('\nEvery generated file is up to date: none changed.')
  else if (!check) console.log(`\n${files} changed.`)
  else console.error(`\n${files} out of date: run \`bun run generate\`.`)
  return check && changes.length > 0 ? 1 : 0
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const unknown = args.find((arg) => arg !== '--check')
  if (unknown) {
    console.error(`generate takes only --check, not ${unknown}`)
    process.exit(1)
  }
  process.exitCode = await run(args.includes('--check'))
}
