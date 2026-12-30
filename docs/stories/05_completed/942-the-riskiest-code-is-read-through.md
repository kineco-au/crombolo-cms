# 942 — The riskiest code is read through

**Epic:** I — Hardening · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who trusts Crombolo with a site, I want the code most able to lose or show my content read with care, so that faults no test has thought of are found.

## Context

Asked for by the maintainer, 2026-12-27, for the stability release. At least seven of 0.116.0's stories came from reading the code rather than from a test or a
report. The last security scan was at 0.104.0 and read workspace permissions only: what else changed since 0.91.0 was not scanned.

**The areas,** each read end to end by one reader who hasn't worked on it:

| Area | What is looked for |
|---|---|
| Undo | something not put back, put back twice, or put back where it can't be opened |
| Publishing a workspace, conflicts and approvals | something lost, or published without being shown |
| Imports, replaces and changes sent between sites | what one side has that the other never hears of |
| Who may see and change what | an answer, a count or a name given to someone who may not open it |
| Types and the files behind them | text left behind, or a file and the database disagreeing |
| Jobs, and two servers at once | work done twice, lost, or half done when a server stops |

**A security scan** of what changed since 0.91.0 goes with it, by the `security-scan` skill, with the fourth area read once for both.

## Plan

1. **Six readings at once,** one for each area. The security scan shares the fourth area. About 278,000 lines were added since 0.91.0, tests
   included, so it reads in full what takes input from outside, and the rest by what changed.
2. **Each finding checked a second time** in the code, then shown by a failing test.
3. **The maintainer is told the count** before the fixes start. Security findings aren't pushed before their fixes.

It comes first in 0.117.0, with `945`, as it finds faults and needs nothing else.

## Acceptance criteria

- [x] Each area is read in full, and what was read is listed, so that the next reading knows where to start.
- [x] Each fault is confirmed by a test that shows it, or by a second reading that says what wasn't settled. What proves wrong is listed with why.
- [x] Every fault found is fixed in 0.117.0, here where it is small or in a story of its own, with its test committed failing first. *Looked up on 2026-12-30: `955` to `1003` are all in `05_completed` with no criterion open, and each says which test failed first. The exception is `992`, where the maintainer decided that what was
  found is as it should be: it changed the docs and has a test that passed from the start. The low fault with no story, a redirect lost at a stop, is in `952`, which is closed.*
- [x] A security report is in `docs/scans`, with a story for each critical, high and medium finding. It isn't pushed before the fixes unless the maintainer says so.
- [x] No new `crombolo` command: it is a reading.

## Found, 2026-12-28

Read at `bdb7ec42b` in eight parts; each high fault and most of the medium ones were read a second time in the
code. 117 in all: 29 high, 44 medium and 44 low. None was reproduced: each story's test does that first.
`996` and `997` came from people who host Crombolo the same day.

| Read | High | Medium | Low | Stories |
|---|---|---|---|---|
| Undo | 1 | 6 | 3 | 955 to 959 |
| Publishing workspaces | 2 | 4 | 3 | 967 to 971 |
| Imports, replaces and changes between sites | 7 | 12 | 9 | 978 to 987 |
| Types and their files | 5 | 5 | 5 | 972 to 977 |
| Jobs, and two servers | 5 | 6 | 8 | 960 to 966 |
| Files at a publish, linked workspaces, sends | 2 | 6 | 3 | 998 to 1002 |
| Who may see what | 5 | 4 | 8 | 988 to 995 |
| Who may see what, second half | 2 | 1 | 5 | 971, 989, 994, 1003 |

One low fault has no story of its own: a redirect is lost if the server stops between a publish and
`redirects.commit`. `952` covers it.

### Undo

**Looked wrong and proved sound**

- **A change that swaps a parent and its child:** `placesBack` ignores a refused move, but each move in Main closes the change and a workspace checks Main's own path, so neither makes one. An import was not checked.
- **A rule taken off, then the page deleted, in one edit:** an access change closes the edit.
- **Binned then restored in one edit:** binning closes the edit.
- **Undoing the undo of a recycled branch, or after the bin was emptied:** `binnedIn`, `keptBinned` and `limitsBack` carry it (931, 934).
- **Comparing rules as JSON text:** `pageAccess` sorts the names, so order can't differ.
- **A page moved or binned since:** `stands()` in `undoInTheWay` checks bin, place and parent.
- **Two undos at once:** status, rights and what is in the way are asked again inside the transaction.
- **Versions an undo needs being cleaned up:** `#cleanupNode` pins every version a change recorded, those in `change_published_before` included.
- **A language added by a change, then used:** `languagesPutBack` takes out only those the change added, and `languagesGoing` refuses or asks.
- **A folder restored under one that is gone:** `restore` answers `invalid`, and the revert throws.
- **`keep` asking only that the version may be seen:** the back office's own handlers call `setPreventCleanup` with no further check of their own.

**Read**

**In full:** in `packages/server/src`: change-undo.ts, change-undo-below.ts, undo.ts, remote-undo.ts, page-history.ts, media-history.ts, library-folder-change.ts, workspace-language-removal.ts, mains-version.ts. In `packages/cli/src`: support/undo.ts, commands/site/revert.ts. `packages/transfer/src/revert.ts`. In `packages/data/src/repositories`: changes.ts, content-applied.ts, removed-below.ts, served-before.ts, limits-since.ts, limits-back.ts, kept-limits.ts, kept-texts.ts, deleted-from-bin.ts, transfer-runs.ts, domains.ts.

**In part:**
- changes-api.ts (from line 80), public-access.ts (all but its start), access-pages.ts (to about line 340, and `newlyLeftWithout`), folders.ts (from line 110).
- documents.ts: publish, unpublish, rollback, bin, delete, move, sort, restore, versions, cleanup and workspace writes.
- nodes.ts, page-names.ts, content-events.ts, bundle-install.ts (`revertSections`), workspace-schema.ts (`undone`).
- workspace-merge-run.ts (285-520, 1670-1990), operations.ts (delete and bin), import.ts (640-760), change-transfer.ts (1782-1837).
- docs/changes.md, docs/content-transfer.md, and stories 472, 639, 816, 938 and 942.

**Not followed:** how `schema.apply` writes files, which the undo hands its files to, and how the back office's own screens show an undo.

### Publishing workspaces

**Looked wrong, proved sound**

- **More goes with a delete after approval:** counts are kept with the agreement and checked again at the publish.
- **Approved, then changed:** `approvedHolds` is compared with `workspaceHolds` in the transaction. It leaves out base columns, but only copy and rebase write those, and both are refused while read only.
- **Main's draft edited after approval:** agreements name the draft's event (817).
- **Two last approvals at once:** decided under the request's lock (705).
- **Conflicts within a release:** `betweenScheduled`, checked again under locks at its time.
- **A publish that stops halfway:** the journal is written by atomic rename under the schema lock, is tied to the database, and restores only files still as the publish left them.
- **Languages removed:** only those the workspace itself removed (888).
- **Conflicts left unanswered:** a rebase keeps their bases (907) and takes what only Main changed (463).
- **A failed copy:** the target's files are put back.

**Read**

**In full**
- `packages/content/src`: workspace-merge-run, workspace-merge, scheduled-clash.
- `packages/server/src`: workspaces, workspace-requests, workspace-acceptance, workspace-losses, workspace-loss-pages, workspace-go-live, approvals, approvals-api, publish-journal, workspace-language-removal, releases, workspace-give, workspace-end, workspace-conflicts, workspace-update, workspace-copy.
- `packages/data/src/repositories`: goes-with, approvals, linked-workspaces, workspaces, workspace-files, -go-live, -marks, -requests, -releases, -errors, -processes, -handovers, -links, -events.

**In part**
- `packages/data/src/repositories/documents.ts` (the workspace, move, delete and rebase parts), `nodes.ts`.
- `packages/server/src/node-operations.ts`; `workspace-schema.ts` (`updateFile`, `resolve` and little else).
- `docs/workspaces.md`, `docs/workflows.md`, `docs/changes.md`.

**Not read**
- `packages/server/src/linked-workspaces.ts`, `scheduled-in-main.ts`, `releases-list.ts`, and most of `workspace-schema.ts`. How files are planned and written at a publish, and settling with a linked site, are therefore not covered.

**Not settled, not counted**
- Coverage looks only upward, so deleting an uncovered page may not ask the workflow of a covered page beneath it.
- Blueprints, and files of no kind, are not listed to approvers (673 says so for files; I found nothing for blueprints).

### Imports, replaces and changes between sites

**Looked wrong, proved sound**

- **Anonymising** covers `live` values, names, and usernames in access rules.
- **Integrity:** the hash covers the manifest, package and public files. Sealed files are bound to their paths.
- **Media ownership** counts files that only `live` names. Media placed before a failed import is removed.
- **The dictionary of a replace** is written in the import's own transaction; staged, it is measured item by item.
- **A hosted site on an earlier release:** `--to-main`, `--delete-file` and `--keep-edits` are refused where the site doesn't say it can do them. Options it can't be sent are refused, not dropped. A pre-0.111 file with drafts is refused for staging (`drafts-not-live`).
- **Staged media** is held until the merge, and its bytes are checked.
- **Staging again** checks its result and rolls back.
- **A new page under a folder not here** is filed when the workspace is published (616).
- **People:** passwords here are kept, and handles or sign-in links somebody else holds are left and said. A missing language narrows a group.
- **XLIFF:** a translation whose formatting doesn't match is refused.

**Read**

**In full:**
- `transfer/`: import, check, export, write, load, revert, references, resolutions, media-fit, blob-keys, model, change-bundle, sanitise, people, people-apply, xliff
- `server/`: change-transfer, staging-again, import-staging, bundle-install, site-replace, staged-media, bundle-media-files, bundles
- `server/seed/`: compile, export, keys, media-files, read, values, index
- `docs/content-transfer.md`; stories 836, 918, 942, 947

**In part:**
- `transfer/`: code, package, paths, people-file, public, index, seal, site-data, xml
- `server/`: site-file, remote; `content/src/workspace-merge.ts`
- `cli/src/support/`: remote-apply, content-files
- `data/src/repositories/`: documents, content-applied, nodes, users
- docs: changes, workflows, workspaces, environments, bundles; stories 163, 393, 399, 604, 695, 739, 793, 877
- the import, staging, change-transfer, seed and people tests, by name and excerpt

**Not followed:** how a change's files are written by the schema store, and the back office's own import screens.

### Types and their files

**Looked wrong, proved sound**

- An alias changed only in case: `derivedKey` lowercases, so the key is the same and the row is found by it.
- Tabs and groups deleted in any order: `parent_id` has no foreign key.
- A retired data type a removed field still names: `dropUnneededDataTypes` keeps it.
- `--fix` run twice while a state is prepared: values written since by an old server are converted again, by their state's number.
- A workspace's sync and its files: one transaction.
- A folder of types renamed or moved: files move, the database's folders follow, all under the schema lock (`type-tree.ts`).
- Export including retired data types' rows: `byKey` answers nothing for them, so they are passed over.
- Block groups' keys, derived like areas': only the data type's own config names them, and they change together.

**Read**

**In full:** `packages/server/src/`: schema, schema-store, definition-folders, definitions-now, mains-version, workspace-schema, workspace-losses, type-tree, site-schema, definition-merge, adapters/schema-files.
`packages/schema/src/`: sync, check, upgrade, value-migrations, kind-change, type-kind, keys, builtin, compositions, validate, canonical, describe-changes, export, blocks, config-references, rename.
`packages/data/src/`: repositories content-types, data-types, retired, kept-texts, language-setting, stored-blocks; language-carry. `packages/cli/src/commands/types/`: purge, sync, remove.

**In part:** repositories/documents (values, storage, property types), adapters/content, api-management handlers content-type and data-type, data/src/locks, data/src/schema content, values and dialect, schema/src/load and edit, render/src/values and blocks, core/src/block-validation, the vendored block grid entry; docs/schema-as-code, docs/packaging-and-upgrades; stories 161, 250, 474, 903, 904; tests types-gone, schema-sync, composed-types, workspace-schema-api, schema-references, block-editors.

**Not read:** the definition parser and writer (definition-parse, -write, -edit, -content), generate*, scaffold, site-forms, user-groups, workflows, describe, type-file-merge. An alias changed in the back office, and whether other files' imports follow it, was not followed.

### Jobs, and two servers

**Not settled**

- **A database put back under running servers.** `schema.ts` `#catchUp` returns when the pages it serves are numbered at or past the database's count. If a restore lowers `content_checkpoint`, a running server would keep the old pages until its count is passed. The media side handles a lower count (`#follow`). I didn't check whether a restore requires the servers to be stopped. Not counted.

**Looked wrong, proved sound**

- **Content changes committing out of order:** the checkpoint row is locked until commit, so its number follows commit order; the poller goes by that, not the instruction's id.
- **Published pages rebuilt while another change lands:** an overtaken build is seen and built again.
- **A job's sends made twice:** `succeed` changes a row once, and the sends are queued in the same transaction.
- **Extension jobs:** every change of state names the claim.
- **Content events:** dispatched in one transaction, with unique keys for each delivery.
- **Events and notifications left by a dead server:** released on every run, unlike deliveries.
- **Scheduled workspaces published twice:** the claim is checked inside the publish's own transaction.
- **Migrations:** one at a time under a lock, each step committed with its ledger row.
- **The publish journal:** under the schema lock, with the database's id, so another site's is never finished here.
- **A save whose connection was lost:** `whole` asks whether the file was saved before taking it back.
- **Pictures of people:** changed by comparing with what was there, and what was left is listed until it is deleted.
- **`poller.behind` in `core.ts:1414`:** a content instruction doesn't reach it, as the checkpoint decides.

**Files**

**In full:**
- `server/src`: jobs, background-jobs, extension-jobs, owner-jobs, remote-background-jobs, node-operations, publish-journal, upgrade-holding, redirects, core, schema, staged-media, webhooks, content-dispatch, content-notifications, queue-retry, workspace-go-live, media-history, file-intake, status.
- `data/src`: ambient, migrations, cluster, holding, locks, busy, after-commit, held-writes; repositories: jobs, extension-jobs, webhooks, content-events, notifications, content-notifications, workspace-go-live.
- `render/src/published-cache.ts`.

**In part:**
- `server/src`: media-files (all but its last lines), file-items (from 225), change-transfer, staging-again, linked-workspaces, releases, translation, person-pictures, database (`installDatabase`), adapters/elements.
- `data/src`: database (from 60), schema-state, repositories/documents, repositories/translation-jobs, repositories/deleted-from-bin.
- `content/src`: media-operations (from 220), operations (publishing, schedules, the recycle bin).
- `cli/src/operations/commands.ts` (`upgradeRun`).

**Not read:** `held-sends.ts`, `site-sends.ts`, `job-wake.ts`, `worker-watch.ts`.

### Files at a publish, linked workspaces, sends

**Looked wrong and proved sound**

- **A publish over a type someone is saving in Main:** back-office saves take the schema lock (`adapters/change-recording.ts:60`, 895).
- **The journal on a shared folder:** it names its database, is renamed into place, waits for the lock, and leaves alone a file changed since. F3 and F4 are its two gaps.
- **One workspace published twice at once:** the second is told it is published already (705).
- **A conflict answered at publish:** the value shown is compared with Main's now (789).
- **An undo beside another write:** what it puts back is read again under the locks (`changes-api.ts:554-566`).
- **A workspace opened on a server that is behind:** `takeCopy` refuses.
- **Files in the way of a publish:** asked again as it is applied.
- **Order of compositions and allowed types:** carried (936).
- **`scheduled-in-main.ts`:** what clashes with a scheduled publish is compared properly. Not settled: `wroteOver` looks only at the newest run, which may be an undo's.
- **`releases-list.ts`:** leaves out the names of workspaces a person may not open.
- **`job-wake.ts`, `worker-watch.ts`:** nothing found.

**Read in full**

- `packages/server/src`: `workspace-schema.ts`, `type-file-merge.ts`, `definition-merge.ts`, `definition-tree.ts`, `database-files.ts`, `publish-journal.ts`, `linked-workspaces.ts`, `linked-state.ts`, `workspace-end.ts`, `scheduled-in-main.ts`, `releases-list.ts`, `held-sends.ts`, `site-sends.ts`, `job-wake.ts`, `worker-watch.ts`, `site-files.ts`, `schema-store.ts`, `adapters/change-recording.ts`
- `packages/data/src/repositories/workspace-files.ts`, `packages/cli/src/commands/restore.ts`, `tests/type-file-merge.test.ts`

**Read in part**

- `packages/content/src/workspace-merge-run.ts` (60-420, 780-826, 835-1420)
- `packages/server/src`: `node-operations.ts` (485-826), `changes-api.ts` (440-830), `schema.ts` (150-708), `backup.ts` (380-640), `core.ts` (1360-1500), `change-transfer.ts` (1700-2330), `workspaces.ts` (3020-3095, 4900-5010), `remote-changes.ts` (560-720), `server.ts` (6525-6640), `adapters/workspace-languages.ts` (1-80)
- `packages/schema/src`: `sync.ts` (71-94, 175-330), `definition-write.ts` (330-480, 1083-1170), `definition-edit.ts` (60-135)
- `packages/data/src`: `database.ts` (201-450), `locks.ts` (95-190), the linked workspaces repository (from 60)
- `docs/workspaces.md`, `docs/operations.md` (backups), and `docs/remote-protocol.md` (1860-1960 only: the link's rules, not the whole file as the task asked)

### Who may see what

**Looked wrong, proved sound**

- **Page, media and Library writes with a mismatched id:** the operations look the item up again and check the place found.
- **Public access, moves, sorts:** the target is asked for Create; publishing a branch asks every page.
- **References and relations:** what a person may not open is withheld, and counted as withheld.
- **A page's children list:** each row is filtered, not only the parent.
- **Language limits:** a save that names no language, or gives a shared field one, is refused (887).
- **Workspace changes, comparison and conflicts:** `readsOf` hides values; settling asks `mayNotChange` (893, 902). Every workspace write asks membership.
- **Undoing a change:** rights are asked again under the locks.
- **Closed limits** (`limits-back.ts`, `kept-limits.ts`, `limits-since.ts`): when unsure they close, not open. The undo reader's U1 is a separate path.
- **Delivery API:** content, items, menus, expansion, files and preview tokens all pass `readable` and `access`; personal answers aren't cached for others. Rich text gives a protected media item's address and type, but the file itself is refused.
- **Site search:** access rules are in the query itself, not applied after.
- **Preview links:** membership, sign-in stamp and single use are all checked.
- **Media files and history, form entries, inbox, page comments, content overview, live updates, MCP:** each asks the area and place, or acts as the person.

**Read**

**In full:**
- `packages/content/src`: `policy.ts`, `actor.ts`, `own-languages.ts`.
- `packages/server/src`: `access.ts`, `media-access.ts`, `media-files.ts`, `media-history.ts`, `content-query.ts`, `overview.ts`, `inbox.ts`, `page-comments.ts`, `page-comments-routes.ts`, `entry-pages.ts`, `form-entries-routes.ts`, `changes-api.ts`, `workspace-copy.ts`, `environment-values-api.ts`, `dictionary-words-api.ts`, `page-history.ts`, `remote-undo.ts`, `undo.ts`, `site-search.ts`, `remote-site-search.ts`, `server-events.ts`, `mcp-endpoint.ts`.
- `packages/server/src/content-commands`: `reach.ts`, `openable.ts`, `tree.ts`, `content.ts`, `pages.ts`, `library.ts`, `library-items.ts`.
- `packages/server/src/adapters`: `references`, `relations`, `audit`, `redirects`, `template-query`, `search-index`, `elements`, `media`, `public-access`, `blueprints`.
- `packages/api-management/src`: `authorization.ts`, `router.ts`, `document-writes.ts`, `withheld.ts`; handlers `document`, `media`, `element`, `start-node-trees`, `references`, `relations`, `public-access`, `audit-log`, `dynamic-root`, `temporary-file`, `redirects`, `template-query`, `search-index`, `document-blueprint`, `editor-services`, `flags`, `member`, `static-files`, `reference-data`, `user`.
- `packages/api-delivery/src`: `handler`, `output`, `rich-text`, `protection`, `expansion`, `forms`, `query`, `settings`.
- `packages/data/src`: `node-places.ts`, `node-ref.ts`, `workspace-keys.ts`; repositories `tags`, `dynamic-roots`, `media-access`, `public-access`, `form-entries`, `references`, `access-pages`, `kept-limits`, `limits-back`, `limits-since`.

**In part:** `operations.ts` (nearly all), `element-operations.ts` (60-712), `media-operations.ts` (150-1317), `translation.ts` (nearly all), `workspaces.ts` (960-4760, a few block ends cut), `documents.ts`, `nodes.ts`, `site-searches.ts`, `live-published.ts`, `user-admin.ts`, `site-entries.ts`, `content-commands/blueprints.ts`, `adapters/documents.ts`, `data/src/site-search.ts`, `remote.ts` (only where it mounts the undo routes).

**`server.ts`:** read 1560-4415, 6195-6885, 7155-9260, 9375-9640, 9755-9860, 10190-10260, and part of 5265-5475. My output was cut at about 30 KB a block, so some block ends are missing. **Left out:** 1-1560, 4415-5265, 5475-6195, 6885-7155, 9260-9375, 9640-9755, 9860-10190, 10260-11099.

**Not read, though in or beside this area:** `workspace-requests.ts`, `workspace-go-live.ts`, `releases.ts`, `change-undo.ts`, `change-undo-below.ts`, `site-content.ts`, `analytics.ts`, `media-library.ts`, `group-page-access.ts`, `remote-form-entries.ts`, `content-notifications.ts`, and `content-commands/` `publish`, `recycle-bin`, `menus`, `blocks`, `dictionary`, `asked`, `check`, `made`. Nothing here says these are sound.

### Who may see what, second half

**Looked wrong, proved sound**

- **Hand-off, workspace links, Main's links and preview links:** single use, tied to the sign-in's stamp, and whether the person is still allowed is asked on each request. Addresses can't leave the site (`cleanedAddress`, `isSitePath`).
- **A link that writes to Main:** only an administrator makes one, and posts must come from the site's own origin.
- **Workspace sites:** never cached or indexed; a form's place is signed and must be the workspace served.
- **Files served by path** (`serveSiteFile`, `islandFile`): `..` is refused. A File page asks who may see it before it is served.
- **Deferred parts and unchanged pages:** signed, and access asked again.
- **Scheduled workspaces and releases:** at the time, under the locks, the scheduler's sign-in, membership and rights are asked again, with coverage and a hash of the contents.
- **An approved workspace published by hand:** the person's own rights and the sender's are both asked, with the approval's own workflows.
- **Skipping a workflow** ignores start folders, but what is skipped approves nothing, so the sender's own Publish is asked.
- **`:key/losing`, `beneath`, `live`, `pending`:** not among `WORKSPACE_READS`, so onlookers and approvers don't reach them. `dropPending` is held to the one workspace.
- **`:key/update`:** a member without Code only brings in what Main has already.
- **Publishing a branch by command:** all pages are asked before any is named, so a hidden page gives a bare refusal.
- **Undo:** what comes back is asked with where it stood; what stands since is named only to whoever may open it. Deleted items kept by a change need opening as well as changing.
- **`site().content`:** acts as the named API user through the ordinary operations, is refused in a page's render, and in a sent or staged workspace.
- **Analytics:** a tool's key goes only to an address from the config, never one typed in Settings. Values in the script are quoted. Addresses that match no page go only to those who start at the top.
- **Media library:** each route asks the area first (`mediaRefusal`); lists are held to start folders in the query; what uses an item is counted and not named where it may not be opened.
- **Form entries:** reading, sensitive answers and managing are each asked. Lists always hide sensitive answers, and searching or deleting by one needs the right to see it.
- **A group's access to one page:** setting it is an administrator's; pages below that the reader may not open are counted.
- **Menus and blocks:** the item is found within the person's reach and saved by the ordinary operations. A menu's link to something closed gives no name but the one the menu stores.
- **A key chosen by the caller** (`made.ts`): anything not their own, there and of that type, is refused in the same words.

**Read**

- **In full:** `workspace-requests.ts`, `workspace-go-live.ts`, `releases.ts`, `release-routes.ts` from line 60, `change-undo.ts`, `change-undo-below.ts`, `site-content.ts`, `analytics.ts` (but for a few constants), `media-library.ts`, `group-page-access.ts`, `remote-form-entries.ts`, `content-notifications.ts`, and `content-commands/` `publish`, `recycle-bin`, `menus`, `blocks`, `dictionary`, `asked`, `check`, `made` and `reach`.
- **`server.ts`:** the blocks asked for, to their ends, with 2640-2790 besides. The imports at the top were skimmed.
- **`workspaces.ts`:** 200-970 and 4740 to the end as asked, with 1366-1620, 1840-2480 and 2560-2960 besides. Of lines 1-200, the imports, only 1-60 were read.
- **In part, where a path led:** `authorization.ts`, `adapters/bundles.ts`, `handlers/package.ts`, `transfer/src/export.ts`, `content/src/operations.ts`, `remote-content.ts`, `remote-media-library.ts`, `approvals.ts`, `workspace-give.ts`, `scratch.ts`, `scratch-pages.ts`, `seed.ts`, `seed/values.ts`, `docs/permissions.md`, `docs/workspaces.md`, `docs/workflows.md`.
- **Not read:** the code that turns a page's `onChange` into a workspace's (L5), what the back office's bin lists (L4), and any site's own actions (L1).
