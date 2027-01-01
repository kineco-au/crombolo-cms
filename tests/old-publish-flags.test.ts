/**
 * Story 1120: a command never publishes by itself, so nothing that tells somebody what to type
 * names a flag that did, and each command it gives names the workspace its change is made in.
 */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { commandLines } from './support/doc-commands.ts'
import { changesWhatAWorkspaceHolds } from './support/published.ts'

const GONE = /--(publish|to-main|skip-workflows)(?![-\w])/

/** The flag of `workspace open` and `pull --from`, which publishes the changes taken from another site. */
const TAKEN_FROM =
  /workspace (open|pull)\b|publish (the changes it takes|each change) here|--publish is for the changes|run (it|this) again with --publish|name": "--publish"|--publish they are published here too|as they are taken with --publish/

/** What records what was so, runs an earlier release, or refuses the flags. */
const LEFT_OUT =
  /^(docs\/(stories|proposals|scans)\/|tests\/|scripts\/(lived-in-site|release-beside|release-lived-in)\.ts$|packages\/cli\/src\/support\/gone-flags\.ts$|packages\/server\/src\/remote\.ts$|packages\/backoffice-dist\/)/

/** A sentence of a guide whose new words the maintainer has still to approve. */
const TO_REWORD = 'Rolling back makes a draft and publishes nothing unless you say'

/** A line of a command to publish, by itself or at the end of a page's code. */
const TYPED_PUBLISH = /^[ \t]*(bunx )?crombolo (workspace|changes) publish [^`<\n]*(?=<\/code>|$)/gm

/** What `.gitignore` leaves out, and git's own; by name wherever it is, or by where it is. */
const NOT_KEPT_NAMED =
  /^(node_modules|dist|output|backups|logs|\.git|\.crombolo|\.scaffolds|\.next|\.env.*|settings\.local\.json)$/
const NOT_KEPT_AT =
  /^(vendor|docs\/internal|docker\/image\/local|apps\/site\/media|packages\/contracts\/generated|sites\/[^/]+\/media|packages\/cli\/templates\/(?!(basic|next)$)[^/]+|packages\/cli\/oclif\.manifest\.json)$/

/** Walked, not asked of git, which can't be asked in a worktree's container. */
const filesIn = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = dir ? `${dir}/${entry.name}` : entry.name
    if (NOT_KEPT_NAMED.test(entry.name) || NOT_KEPT_AT.test(file)) return []
    return entry.isDirectory() ? filesIn(file) : entry.isFile() ? [file] : []
  })

const files = filesIn('')
  .filter((file) => /\.(md|ts|tsx|js|json|ya?ml|sh)$|(^|\/)Dockerfile/.test(file))
  .filter((file) => !LEFT_OUT.test(file))

const textOf = (file: string): string => {
  const text = readFileSync(join(ROOT, file), 'utf8')
  // A release's own notes say what it had; what is not released yet says what has gone.
  return file === 'docs/release-notes.md' ? '' : text
}

describe('what tells somebody what to type', () => {
  test('names no flag that published by itself', () => {
    expect(files.length).toBeGreaterThan(500)
    const found = files.flatMap((file) =>
      textOf(file)
        .split('\n')
        .flatMap((line, at) =>
          GONE.test(line) && !line.includes(TO_REWORD) && !TAKEN_FROM.test(line)
            ? [`${file}:${at + 1}: ${line.trim()}`]
            : [],
        ),
    )
    expect(found).toEqual([])
  })

  test('names a workspace for each change in a guide', () => {
    let checked = 0
    const without = files
      .filter((file) => file.endsWith('.md'))
      .flatMap((file) =>
        commandLines(textOf(file)).flatMap((parts) => {
          if (!changesWhatAWorkspaceHolds(parts) || parts.includes('--help')) return []
          checked += 1
          return parts.some((part) => /^--workspace(=|$)/.test(part))
            ? []
            : [`${file}: crombolo ${parts.join(' ')}`]
        }),
      )
    expect(checked).toBeGreaterThan(100)
    expect(without).toEqual([])
  })

  test('opens a workspace before a change is made in it in a guide', () => {
    const unopened = files
      .filter((file) => file.endsWith('.md'))
      .flatMap((file) => {
        const open = new Set<string>()
        return commandLines(textOf(file)).flatMap((parts) => {
          const at = parts.indexOf('--workspace') + 1
          const named = at > 0 ? (parts[at] as string) : undefined
          if (parts[0] === 'workspace') {
            const names = (parts[2] ?? '').split(',').map((name) => name.trim())
            if (parts[1] === 'open') open.add(names[0] as string)
            if (/^(publish|discard)$/.test(parts[1] ?? '') && !parts.includes('--at'))
              for (const name of names) open.delete(name)
          } else if (parts.includes('--new') && named) open.add(named)
          else if (named && named !== 'main' && !open.has(named))
            return [`${file}: crombolo ${parts.join(' ')}`]
          return []
        })
      })
    expect(unopened).toEqual([])
  })

  // Without it the command only says what it would do.
  test('publishes with --yes in a guide', () => {
    const publishes = files
      .filter((file) => file.endsWith('.md') || file.includes('/getting-started/'))
      .flatMap((file) =>
        [...textOf(file).matchAll(TYPED_PUBLISH)].map(([typed]) => `${file}: ${typed.trim()}`),
      )
    expect(publishes.length).toBeGreaterThan(50)
    expect(publishes.filter((line) => !/--(yes|dry-run)\b/.test(line))).toEqual([])
  })
})
