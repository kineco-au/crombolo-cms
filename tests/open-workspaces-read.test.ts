/**
 * Story 1148: every place that reads workspaces, and what it does with a change that has none. One
 * new to the list, or reading them once more, fails here until it is said which it is.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Glob } from 'bun'
import { workspacesOnly } from '../packages/backoffice-host/plugin/workspace-client.js'

const ROOT = join(import.meta.dir, '..')
const READS =
  /(?:selectFrom|[jJ]oin)\(\s*'workspace(?: as \w+)?'|(?:\bworkspaces|WorkspaceRepository\([^()]*\))\s*\.(?:all|allNamed|forUser|openNamed|drafts|touching|timed|holdingPages)\(|\bworkspacesApi\.(?:every|list)\(|\bopenPlaces\(/g

type Kind = 'leaves them out' | 'sees them'
/** How often each reads them, which it does, and why. */
const READERS: Record<string, readonly [reads: number, Kind, why: string]> = {
  'backoffice-host/plugin/workspace-client.js': [1, 'leaves them out', 'the list itself: `list`'],
  'backoffice-host/plugin/workspace-copy.js': [1, 'leaves them out', 'where a change is copied to'],
  'backoffice-host/plugin/workspace-switch.js': [
    2,
    'leaves them out',
    'the menu; one looked at is found by its key',
  ],
  'backoffice-host/plugin/workspaces-list.js': [1, 'leaves them out', 'the list of workspaces'],
  'backoffice-host/plugin/workspaces-page.js': [
    1,
    'leaves them out',
    'the menu; one looked at is found by its key',
  ],
  'backoffice-host/plugin/workspaces.js': [1, 'leaves them out', 'where an item can be edited'],
  'cli/src/support/change-commands.ts': [
    3,
    'sees them',
    '`changes publish`, `revert` by its name and the rest act on one',
  ],
  'cli/src/support/upgrade-layout.ts': [
    2,
    'sees them',
    'the files of each are moved at an upgrade',
  ],
  'cli/src/support/upgrade-workspaces.ts': [1, 'sees them', 'the types of each are upgraded'],
  'cli/src/support/work-site.ts': [
    2,
    'leaves them out',
    '`--workspace`; one staged is found by `workspace publish`',
  ],
  'data/src/rejection-notes.ts': [1, 'sees them', 'why one sent was rejected'],
  'data/src/repositories/binned-types.ts': [1, 'sees them', 'it may use what a type goes with'],
  'data/src/repositories/change-sources.ts': [
    3,
    'sees them',
    'where one staged came from, and the change an undo undoes',
  ],
  'data/src/repositories/content-types.ts': [1, 'sees them', 'it may use a type that goes'],
  'data/src/repositories/documents.ts': [1, 'sees them', 'it may change the item'],
  'data/src/repositories/kept-texts.ts': [1, 'sees them', 'its texts are kept'],
  'data/src/repositories/language-removal.ts': [2, 'sees them', 'it may use a language that goes'],
  'data/src/repositories/language-use.ts': [2, 'sees them', 'it may use a language that goes'],
  'data/src/repositories/main-drafts.ts': [1, 'sees them', 'it began from a draft in Main'],
  'data/src/repositories/media-access.ts': [2, 'sees them', 'it may change who sees a file'],
  'data/src/repositories/page-comments.ts': [1, 'sees them', 'the notes on one sent for approval'],
  'data/src/repositories/page-times.ts': [1, 'sees them', 'its pages may have times of their own'],
  'data/src/repositories/recast-fields.ts': [2, 'sees them', 'its values change with a field'],
  'data/src/repositories/shared-places.ts': [1, 'sees them', 'it may give two items one place'],
  'data/src/repositories/stored-damage.ts': [2, 'sees them', 'what is damaged in one'],
  'data/src/repositories/type-uses.ts': [2, 'sees them', 'it may use a type that goes'],
  'data/src/repositories/workspace-files.ts': [
    3,
    'sees them',
    'the files it changes, and those of one that is gone',
  ],
  'data/src/repositories/workspace-go-live.ts': [
    9,
    'sees them',
    'it is given a time and published',
  ],
  'data/src/repositories/workspace-handovers.ts': [1, 'sees them', 'it is handed over'],
  'data/src/repositories/workspace-releases.ts': [4, 'sees them', 'a release may hold one'],
  'data/src/repositories/workspace-requests.ts': [3, 'sees them', 'it is sent for approval'],
  'data/src/repositories/workspace-until.ts': [
    4,
    'sees them',
    'it is given a time to unpublish, and is what takes the pages down; one read is of those alone',
  ],
  'data/src/repositories/workspaces.ts': [
    22,
    'leaves them out',
    'for a name; the rest reads either kind and says `changeOnly`',
  ],
  'data/src/workspace-open.ts': [1, 'sees them', 'published, it takes nothing more either'],
  'server/src/approvals.ts': [1, 'sees them', 'it is sent for approval'],
  'server/src/change-transfer.ts': [
    4,
    'leaves them out',
    'for the name one is staged into, but for one staged; the rest see them',
  ],
  'server/src/command-place.ts': [
    1,
    'leaves them out',
    '`--workspace`: an ordinary one comes first, and a change is only read',
  ],
  'server/src/content-commands/check.ts': [1, 'sees them', 'what is wrong with one'],
  'server/src/forms-before.ts': [1, 'sees them', 'a form as one has it'],
  'server/src/import-staging.ts': [
    5,
    'leaves them out',
    'for the name an import goes into, but for one staged',
  ],
  'server/src/linked-workspaces.ts': [1, 'sees them', 'one linked is a workspace'],
  'server/src/live-published.ts': [1, 'sees them', 'it holds the page'],
  'server/src/member-group-names.ts': [3, 'sees them', 'it may name a group'],
  'server/src/page-comments.ts': [1, 'sees them', 'why one sent was rejected'],
  'server/src/publish-journal.ts': [1, 'sees them', 'its publish may be stopped halfway'],
  'server/src/releases-list.ts': [2, 'sees them', '*Releases* lists all that has a time'],
  'server/src/releases.ts': [1, 'sees them', 'a release may hold one'],
  'server/src/scheduled-in-main.ts': [
    2,
    'sees them',
    'one scheduled is in the way of what it changes',
  ],
  'server/src/server.ts': [2, 'leaves them out', 'for a name; a preview link opens one by its id'],
  'server/src/times-settled.ts': [1, 'sees them', 'the times of its pages are taken off'],
  'server/src/waiting-changes.ts': [1, 'sees them', 'the changes not published yet'],
  'server/src/workspace-conflicts.ts': [2, 'sees them', 'it may conflict with Main'],
  'server/src/workspace-handover.ts': [2, 'sees them', 'it is handed over'],
  'server/src/workspace-remembered.ts': [1, 'sees them', 'what is remembered of each'],
  'server/src/workspace-requests.ts': [3, 'sees them', '*Approvals* lists it'],
  'server/src/workspace-schema.ts': [2, 'sees them', 'its types follow Main’s'],
  'server/src/workspace-sites.ts': [1, 'sees them', 'its preview'],
  'server/src/workspaces.ts': [
    7,
    'sees them',
    '`GET workspaces` answers them, marked `changeOnly`',
  ],
}

describe('who reads open workspaces (story 1148)', () => {
  test('each is listed, with whether it leaves out a change with no workspace', () => {
    const found: Record<string, number> = {}
    for (const file of new Glob('packages/*/{src,plugin}/**/*.{ts,js}').scanSync(ROOT)) {
      const name = file.replace(/^packages\//, '')
      if (/\/(dist|node_modules)\/|\.d\.ts$|^data\/src\/schema\//.test(name)) continue
      const reads = readFileSync(join(ROOT, file), 'utf8').match(READS)?.length ?? 0
      if (reads > 0) found[name] = reads
    }
    expect(found).toEqual(
      Object.fromEntries(Object.entries(READERS).map(([file, [reads]]) => [file, reads])),
    )
  })

  test('the back office’s lists have the workspaces alone', () => {
    const all = [
      { key: 'one', changeOnly: false },
      { key: 'two', changeOnly: true },
      { key: 'old' },
    ]
    expect(workspacesOnly(all).map(({ key }: { key: string }) => key)).toEqual(['one', 'old'])
  })
})
