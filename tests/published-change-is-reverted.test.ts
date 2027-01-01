/**
 * Story 1325: a published change is reverted, and *undo* is a workspace's word. Every sentence of
 * the code that says *undo* is listed here with what it is about: one that is not fails.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { stateWords, undoWords } from '../packages/cli/src/support/change-states.ts'
import { wordsIn } from './support/words-in-code.ts'

const ROOT = join(import.meta.dir, '..')
const UNDO = /(?<![-\w.])und(?:o|one|oing|oes|id)(?![-\w])/i

/** What each is of, which is never a published change: by file, without `packages/`. */
const NOT_A_PUBLISHED_CHANGE: Record<string, Record<string, string[]>> = {
  'what a workspace holds (story 1324)': {
    'backoffice-host/plugin/type-save.js': [
      'Design has changes of its own. Save them or undo them first.',
    ],
    'backoffice-host/plugin/workspace-undo.js': ['Undo change', 'Undo … to …?'],
    'backoffice-host/plugin/workspaces.js': ['Crombolo Undo Change', 'Undo change'],
    'cli/src/commands/content/bring-back.ts': [
      'A page taken down stays down when its workspace is published, even when it is changed there: this makes it go live with it. It undoes `content unpublish --workspace` too.',
    ],
    'cli/src/commands/content/history/index.ts': [
      '<%= config.bin %> content history /Policies/Terms --workspace "Undo terms"',
    ],
    'cli/src/commands/content/rollback.ts': [
      '<%= config.bin %> content rollback /Policies/Terms 1040 --workspace "Undo terms"',
    ],
    'cli/src/commands/content/unpublish.ts': [
      'It is taken down once the workspace is published, now or at a time: `crombolo workspace publish`. `content bring-back` undoes it there. A page made there is deleted instead.',
    ],
    'cli/src/commands/workspace/copy.ts': [
      'undo it in the first workspace once it is in the second',
    ],
    'cli/src/commands/workspace/undo.ts': [
      '<%= config.bin %> workspace undo "Spring sale" /Home/Visit',
      '<%= config.bin %> workspace undo "Spring sale" stylesheets/site.css --json',
    ],
    'cli/src/support/upgrade-form-names.ts': [
      'the workspace "…" changes …, whose name Crombolo uses itself: publish it on the release before, or undo the change',
    ],
    'cli/src/support/upgrade-forms/plan.ts': [
      'the workspace "…" changes …: publish it on the release before, or undo the change',
    ],
    'data/src/repositories/workspace-files.ts': [
      "The text of … is lost. Save the file again, or undo its changes to have Main's.",
      "The text … had when the workspace opened is lost. Undo its changes to have Main's, then save the file again.",
    ],
    'mcp/src/tools.ts': ['workspace undo'],
    'server/src/adapters/health.ts': [
      'The text of … in the workspace "…" is lost. Save the file there again, or undo its changes to have Main\'s.',
    ],
    'server/src/workspaces.ts': [
      'Undo',
      'Undid the changes to "…"',
      'What "…" was in is deleted in this workspace. Undo that first.',
      'What "…" was in is inside it in this workspace. Undo that first.',
      "… is used by …, so its changes can't be undone.",
      "The changes to … can't be undone: …",
    ],
  },
  'all an extension does, in the words the maintainer gave its level (story 324)': {
    'backoffice-host/plugin/bundles-level-words.js': [
      'Works through the site with only the access below. You can see everything it does and undo it.',
    ],
    'backoffice-host/src/bundle-permissions.ts': [
      'Works through the site with only the access below. You can see everything it does and undo it.',
    ],
  },
  'a deletion that is for good': {
    'backoffice-host/plugin/inbox-item.js': ['It cannot be undone.'],
    'backoffice-host/plugin/trash-note.js': [
      "The … beneath it … deleted too. This can't be undone.",
    ],
    'backoffice-host/plugin/workspace-switch.js': [
      "The workspace… will be lost. This can't be undone",
    ],
  },
  'a file of members or users, hostnames or a backup, which no change holds': {
    'cli/src/commands/domains/undo.ts': ['There is nothing to undo.'],
    'cli/src/commands/members/import.ts': [
      '--dry-run says what it would do and changes nothing. --send-reset e-mails each new member who arrived without a password a link to set one. `crombolo members revert <run>` undoes an import.',
      'run … (undo with `crombolo members revert …`)',
    ],
    'cli/src/commands/members/revert.ts': [
      'undo a members file’s import: remove what it created',
      'Nothing was undone.',
    ],
    'cli/src/commands/restore.ts': [
      'Takes a backup of the site as it is first, so `crombolo restore --last` undoes a restore.',
      'Restored …. `crombolo restore --last` undoes it.',
    ],
    'cli/src/commands/site/revert.ts': ['… imported a … file, which is undone on its own.'],
    'cli/src/commands/users/import.ts': [
      '--dry-run says what it would do and changes nothing. `crombolo users revert <run>` undoes an import.',
      'run … (undo with `crombolo users revert …`)',
    ],
    'cli/src/commands/users/revert.ts': [
      'undo a users file’s import: remove what it created',
      'Nothing was undone.',
    ],
    'cli/src/support/domains.ts': ['(previous kept; `crombolo domains undo` puts it back)'],
    'server/src/people-file.ts': ["Run … is a … file's: undo it with `crombolo … revert`."],
    'server/src/remote.ts': ['It is undone on its own, with `crombolo … revert`.'],
  },
  'work that was stopped part way, or written over by a deployment': {
    'content/src/workspace-merge-run.ts': ['Publishing it was undone, so it writes nothing more.'],
    'remote-conformance/src/index.ts': [
      'media-library: a page of media, one item shown, and a change to its name undone',
    ],
    'schema/src/sync.ts': [
      "the definitions changed without a new version (still …); `crombolo site build` or `crombolo push` from the site gives them one, or deploy with a newer revision. If one was changed on the site itself, such as a type, a language or a workflow in Settings, bring its file into the site's code first, or it is undone",
    ],
    'server/src/change-transfer.ts': ['Staging {changes} stopped part way and was undone: {code}'],
    'server/src/schema.ts': [
      'The workflow "{name}" was changed in Settings and the site\'s files have it as it was. The one in Settings still applies. Bring {file} into the site\'s code: a deployment with a new version and the older file undoes the change.',
    ],
    'server/src/server.ts': [
      '{route} lost the {lock} lock after {seconds}s, so what it had not finished was undone',
      '{route} held the {lock} lock for {seconds}s, so its work was undone',
    ],
  },
  'the JSON, whose `state` is still `undone`': {
    'cli/src/commands/changes.ts': [
      'each change: `state` is open, scheduled, not-published, published, or undone for one that was reverted; `does`, what it does in a few words; `workspace`, its key and name, where it is one you may open; `goLive.at` when it has a time',
    ],
    'cli/src/commands/workspace/status.ts': [
      'its change: `id`, as `changes <id>` takes it, `key`, and `state`: open, scheduled, not-published, published, or undone for one that was reverted',
    ],
  },
}

/** Read as words: more than one, or one that begins as a label does. */
const isSaid = (text: string) => /\s\S/.test(text) || /^[A-Z]/.test(text)

function sayingUndo(): string[] {
  const found = new Set<string>()
  const files = new Bun.Glob('packages/*/{src,plugin,assets}/**/*.{ts,tsx,js}')
  for (const file of files.scanSync(ROOT)) {
    if (/node_modules|\/dist\/|\/generated\/|packages\/backoffice-dist\//.test(file)) continue
    for (const text of wordsIn(readFileSync(join(ROOT, file), 'utf8'))) {
      const said = text.replace(/\s+/g, ' ').trim()
      if (UNDO.test(said) && isSaid(said)) found.add(`${file.slice('packages/'.length)}: ${said}`)
    }
  }
  return [...found].sort()
}

test('a sentence of the code says undo only of what is not a published change', () => {
  const listed = Object.values(NOT_A_PUBLISHED_CHANGE).flatMap((files) =>
    Object.entries(files).flatMap(([file, says]) => says.map((one) => `${file}: ${one}`)),
  )
  expect(sayingUndo()).toEqual(listed.sort())
})

test('the command line says reverted of a change whose state is undone', () => {
  const one = { id: 'a', name: 'Spring' }
  expect(stateWords({ state: 'undone' })).toBe('reverted')
  expect(undoWords({ undoes: one, undoneBy: { id: 'b', name: 'Revert of Spring' } })).toEqual([
    'reverts "Spring"  a',
    'reverted by "Revert of Spring"  b',
  ])
})

test('the words are read from strings, templates and markup, and not from comments or code', () => {
  const code = [
    '// Undo a',
    "const undo = /Undo 'b'/ /* Undo c */",
    "const d = `Undo §{x ? 'e' : `f §{g}`}?`",
    'html`<b title="Undo h">i</b>`',
  ].join('\n')
  expect(wordsIn(code.replaceAll('§', '$')).map((text) => text.trim())).toEqual([
    'e',
    'f …',
    'Undo …?',
    '',
    'b title=',
    'Undo h',
    '',
    'i',
    '/b',
    '',
  ])
})

/** How often each doc says *undo* outside its code, each time of a workspace or of work cut off. */
const IN_DOCS: Record<string, number> = {
  'content-transfer.md': 3,
  'workflows.md': 3,
  'permissions.md': 2,
  'architecture.md': 3,
  'operations.md': 3,
  'extensions.md': 1,
  'mcp.md': 3,
  'workspaces.md': 63,
  'comments.md': 1,
  'remote-protocol.md': 3,
  'schema-as-code.md': 2,
  'bundles.md': 5,
  'rendering.md': 4,
  'packaging-and-upgrades.md': 1,
  'data-model.md': 1,
  'changes.md': 5,
  'features.md': 1,
}

test('the docs say revert of a published change', () => {
  const counted = Object.fromEntries(
    readdirSync(join(ROOT, 'docs'))
      .filter((file) => file.endsWith('.md') && !/^(?:release-notes|testing)\.md$/.test(file))
      .map((file) => {
        const text = readFileSync(join(ROOT, 'docs', file), 'utf8').replace(
          /^ *```[\s\S]*?^ *```|`[^`\n]*`/gm,
          '',
        )
        return [file, [...text.matchAll(new RegExp(UNDO, 'gi'))].length] as const
      })
      .filter(([, times]) => times > 0),
  )
  expect(counted, 'say revert, or count one that is about a workspace').toEqual(IN_DOCS)
})
