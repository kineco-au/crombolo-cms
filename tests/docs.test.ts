/**
 * The README is an introduction plus getting started; `docs/development.md` is the way into
 * everything else, which lives in `docs/`.
 * That arrangement only works while the index is true, and an index is exactly the
 * thing nobody notices has gone stale — so it is checked rather than maintained by
 * good intentions.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listSites } from '../scripts/sites.ts'

const ROOT = join(import.meta.dir, '..')
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
const development = readFileSync(join(ROOT, 'docs', 'development.md'), 'utf8')

/** Generated rather than written, so it is reference material and not part of the index. */
const GENERATED = new Set(['api-coverage.md'])

const docs = readdirSync(join(ROOT, 'docs'))
  .filter((file) => file.endsWith('.md'))
  .sort()

/** An anchor as GitHub derives it from a heading. */
const slug = (heading: string) =>
  heading
    .replace(/^#+\s*/, '')
    .toLowerCase()
    .replace(/[^\w\- ]+/g, '')
    .replace(/ /g, '-')

/** The headings of a document, as GitHub's anchors for them. */
const anchorsOf = (text: string) => new Set((text.match(/^#{1,6} .*$/gm) ?? []).map(slug))

describe('the README', () => {
  test('stays short: an introduction, getting started and a way in', () => {
    // It was 1,538 lines once, then 489, before the detail moved out (story 536).
    expect(readme.split('\n').length).toBeLessThan(120)
    expect(readme).toContain('](docs/development.md)')
  })

  test('has no dead internal anchor', () => {
    const anchors = [...readme.matchAll(/\]\(#([\w-]+)\)/g)].map((m) => m[1] as string)
    const headings = anchorsOf(readme)
    expect([...new Set(anchors)].filter((anchor) => !headings.has(anchor))).toEqual([])
  })
})

describe('the development guide', () => {
  test('links every design document, so none is orphaned', () => {
    const missing = docs
      .filter((file) => !GENERATED.has(file) && file !== 'development.md')
      .filter((file) => !development.includes(`](${file}`))
    expect(missing).toEqual([])
  })

  test('has no dead anchor, in itself or into the README', () => {
    const own = [...development.matchAll(/\]\(#([\w-]+)\)/g)].map((m) => m[1] as string)
    const readmes = [...development.matchAll(/\]\(\.\.\/README\.md#([\w-]+)\)/g)].map(
      (m) => m[1] as string,
    )
    expect(own.filter((anchor) => !anchorsOf(development).has(anchor))).toEqual([])
    expect(readmes.filter((anchor) => !anchorsOf(readme).has(anchor))).toEqual([])
  })

  test('still tells a newcomer how to run it, both ways', () => {
    for (const command of ['bun run start:local', 'bun run docker:up', 'bun run db:up'])
      expect(development).toContain(command)
  })
})

/** A document from one `## ` heading to the next. */
function section(heading: string, text = readme): string {
  const start = text.indexOf(`\n${heading}\n`)
  if (start === -1) throw new Error(`there is no "${heading}"`)
  const end = text.indexOf('\n## ', start + heading.length + 1)
  return text.slice(start, end === -1 ? undefined : end)
}

/** Each step in a section's shell blocks: one per line and per `&&`, comments dropped. */
const stepsIn = (text: string): string[] =>
  [...text.matchAll(/```bash\n([\s\S]*?)```/g)]
    .flatMap((block) => (block[1] as string).split('\n'))
    .map((line) => line.replace(/\s+#.*$/, '').trim())
    .flatMap((line) => line.split('&&').map((step) => step.trim()))
    .filter((step) => step !== '')

const scriptsOf = (json: string): string[] =>
  Object.keys((JSON.parse(json) as { scripts?: Record<string, string> }).scripts ?? {})

describe('the README’s commands', () => {
  // A step that fails where the README says to run it is the first thing a
  // newcomer meets. `bun run site …`, a script of this repository's, once sat
  // among the steps for a new site, which has no such script. That the steps work end to
  // end, from the packages a release publishes, is from-packages.integration.ts (story 536).
  test('every step for a new site is one a new site can run', () => {
    const commands = new Set(
      readdirSync(join(ROOT, 'packages/cli/src/commands')).map((name) => name.replace(/\.ts$/, '')),
    )
    const templates = new Set(['list', ...listSites().map((site) => site.id), 'basic', 'next'])
    const unrunnable: string[] = []
    const steps = stepsIn(section('## Getting started'))
    expect(steps.length).toBeGreaterThan(5)
    for (const step of steps) {
      if (/^(mkdir|cd|curl) /.test(step) || step === 'bun add -g @crombolo/cli') continue
      const cli = /^crombolo (\S+)(.*)$/.exec(step)
      if (cli) {
        if (!commands.has(cli[1] as string)) unrunnable.push(`${step}: no such command`)
        const template = /--template (\S+)/.exec(cli[2] as string)?.[1]
        if (template && !templates.has(template)) unrunnable.push(`${step}: no such template`)
        continue
      }
      unrunnable.push(`${step}: not a step this test knows how to check`)
    }
    expect(unrunnable).toEqual([])
  })

  test('every command for crombolo development is a script of this repository', () => {
    const scripts = new Set(scriptsOf(readFileSync(join(ROOT, 'package.json'), 'utf8')))
    const missing = stepsIn(section('## Crombolo development', development))
      .map((step) => /^bun run (\S+)/.exec(step)?.[1])
      .filter((script): script is string => script !== undefined && !scripts.has(script))
    expect(missing).toEqual([])
  })
})

describe('every design document', () => {
  for (const file of docs) {
    test(`${file} links nothing in docs/ that is missing`, () => {
      const text = readFileSync(join(ROOT, 'docs', file), 'utf8')
      const linked = [...text.matchAll(/\]\(([\w.-]+\.md)[^)]*\)/g)].map((m) => m[1] as string)
      const dangling = [...new Set(linked)].filter(
        (path) => !existsSync(join(ROOT, 'docs', path)) && !existsSync(join(ROOT, path)),
      )
      expect(dangling).toEqual([])
    })
  }
})
