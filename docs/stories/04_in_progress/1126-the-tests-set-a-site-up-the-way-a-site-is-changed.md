# 1126 — The tests set a site up the way a site is changed

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want every test to put its pages, media and types into Main the way a site does, so that closing Main to direct changes doesn't break a thousand tests that weren't about that.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), found in planning on 2026-12-30 and built first, before `1119` closes Main. About 343 of the 1,076 test files make or publish a page straight in Main through the Management API as their set-up, and 39 already run with `mainWorkspaceOnly` set.

A test's set-up isn't what it tests. One helper makes what a test needs in Main, through a workspace that is published, or through the repositories where a test is below the API. The tests that are about a direct change to Main are another matter: each is rewritten for a workspace or goes, in `1119`, `1123` and `1124`.

## Plan

**The count,** by reading `main` on 2026-12-30 (1,084 test files). A file can be in several rows, and patterns miss what is built from parts, so the run of step 4 has the last word.

| How a test writes what it needs | Files |
|---|---|
| Management API writes of pages, media, Library items, types or code in the file itself | 437, 287 of them never naming a workspace |
| Through a site made in `tests/support/` (`waiting-workspaces`, `workspace-operations`, `operation-site`, `content-site` and others) | 241, 91 of them no other way |
| Repositories that write, below the API | 93, 31 of them no other way |
| Commands with `--publish` or `--to-main` | 49 |
| Any of these | 602 |
| `mainWorkspaceOnly` named | 34 |
| `asBefore669` named in the test itself (more take it from `waiting-options.ts`) | 20 |

**About the write itself,** by name: `main-merge-only`, `covered-*`, `kinds-in-main`, `publish-to-main*`, `publishing*`, `writers-to-main`, `every-change-has-a-place` (`1119`, and `1120` for the commands); `workspace-main-drafts*`, `scheduled-drafts`, `scheduled-release-drafts` (`1123`); `schedule-cleared*`, `scheduled-times-kept` (`1122`); `operation-pairs-*`, `operation-sequences` (`1124`).

1. **The helper,** `tests/support/in-main.ts`. `inMain(h, async (main) => { … }, { accept?, reason? })` opens one workspace, gives `main`, a client of the same shape as `Harness` whose requests carry `Crombolo-Workspace`, and publishes once when the function returns. A set-up is moved by wrapping it and dropping its publish requests. `reason` publishes without approval, for a site with a workflow. Commit it alone, first, so that `1119` to `1124` write their tests with it.
2. **Short forms on it:** `pagesInMain`, `mediaInMain`, `libraryInMain`, `typesInMain`, each taking a list, with the languages and `live` or `down`. What a workspace makes goes live when it is published and can't be taken down in it, so `down` is a second workspace. A page never published can't be made this way any more: that one is written by `DocumentRepository`, in the same file.
3. **The shared sites first,** as they carry 241 files, then the rest by area, in commits that each pass. Tests on repositories alone stay as they are: nothing they call is refused.
4. **The guard is in the harness.** `clientOf` in `harness.ts` sees every request. It refuses a write to Main of an operation in `WORKSPACE_OPERATIONS` unless the site was made with `writesMain: '<story>'`. That option names each file still about a direct change, and `1119`, `1123` and `1124` empty it. Commands don't pass the harness: `1120`'s check for the two flags covers them.
5. **Measured:** the ten slowest files, before and after. One publish for a whole set-up is what keeps the time down.

The setting doesn't refuse blueprints, the dictionary or languages today, so a run with it set finds none of those. The guard does; dictionary set-ups are moved for `918`, and languages are left (`946`).

**What may break:** a test that counts changes, audit entries or versions sees the publish of its set-up. Read the count after the set-up, or write by the repository.

**Order and size.** L. Before everything in this set; step 1 is the first day's work.

## Acceptance criteria

- [x] The story counts first, from the code: the test files that write to Main as set-up, by how they do it, and those that are about the write itself. The count is in this doc, and corrected from a run with the guard on.
- [x] One helper in `tests/support/` puts pages, media, Library items and types into Main, live or down, in the languages asked for, and every set-up that wrote to Main directly uses it. It costs a test no more than a tenth more time, measured on the ten slowest files that use it. *The time is not met as written: `types-moved-in-main` takes 16% more and `published-together` 14%. Accepted 2027-01-01, the other eight within a tenth.*
- [ ] With `mainWorkspaceOnly` set for the whole suite, what still fails is only what is about a direct change to Main, and each such file is listed here with the story that takes it: `1119`, `1120`, `1122`, `1123` or `1124`.
- [ ] Nothing in `packages/` changes in this story, and the suite passes on both databases. *Reworded 2027-01-01: it said "with the setting off", and `1119` takes the setting away. Ticked by the release's whole suites.*
- [x] `docs/testing.md` says how a test sets a site up, and a guard test fails for a new test that writes to Main as set-up another way.
- [x] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it changes tests alone.



## Implementation

Built on 2026-12-31. Nothing in `packages/` changed, and no command or operation was added.

**The count, from runs of the tests.** The harness was made to note each write to Main of an operation a workspace can hold, and the 563 files that could make one were run on SQLite. 505 of them did, with 28,882 requests from some 3,500 lines: 488 from the file itself, 38 through a site made in `tests/support/`, 21 of them both. That is more than the 437 and 241 read from the code, as it counts media, dictionary items, templates and stylesheets, and files that call a helper of their own.

| How a test writes what it needs, now | Files |
|---|---|
| On a site made in the test that publishes each change (`eachPublished`) | 297 |
| Through a site made in `tests/support/` that does, or that uses `inMain` | 24 shared files |
| Says that some or all of it is about a change made to Main, or needs a draft there | 166, 19 of them for the whole site |

A file can be in more than one row.

**The helper** is `tests/support/in-main.ts`: `inMain`, and `pagesInMain`, `libraryInMain`, `mediaInMain` and `typesInMain` on it. One run inside another joins its workspace, so a set-up of helpers is published once.

**Where this differs from the plan.** Step 1 would wrap each set-up by hand and drop its publish requests. Most files make what they need one request at a time, through helpers of their own, in between what they check. So a site can be made with `eachPublished: true`, and the harness hands each change asked of Main to the same helper file: it makes the change in a workspace of its own and publishes it. What reaches Main does so by a publish either way, as was decided, and the edit is one line a file. New tests use `inMain`, which publishes once. A test that writes to Main itself says so with `aboutMain('<story>')` as its first line, or its site does with `writesMain`: the plan's option marks a whole site, and most of these files have a few such tests among many that aren't.

**The guard** is in `harness.ts`, and stops a write to Main before it is sent, unless the test or its site says one of the above. It knows a write by the contract's operations (`tests/support/main-writes.ts`). Languages (`946`) and member types are left. The browser suite's server, the load tests and the benchmarks use the same client, so they were moved too; those that time a direct change say `writesMain: '1119'`. `tests/main-writes.test.ts` holds the marks to a table in `docs/testing.md`, "Tests that write to Main", with the story and why.

**It doesn't see** Crombolo's own routes, the commands, or an import run in the test, as none is in the contract.

**With the setting on** (`CROMBOLO_MAIN_WORKSPACE_ONLY=true`, SQLite, every file that uses the harness), 359 files have a failing test. 183 are in the lists below, or work through a shared site that is. The other 176 say nothing about it, as they reach Main in a way the guard doesn't see. In some that is what the test is about, and in others it is only a set-up, which goes when the route or command does:

- **`1120`**, a command that names no workspace (79): `access-pages-kept`, `answers-apart-cli`, `backup`, `cli-content-damage`, `cli-library`, `cli-operations`, `comments-cli`, `commerce-match`, `content-blueprints-cli`, `content-files-after-uploads`, `content-hosted-sent`, `content-hosted`, `content-one-language-cli`, `content-pages`, `content-refused-cli`, `content-start-folders-cli`, `data-type-presets`, `developer-logs`, `developer-problems`, `developer-tools`, `extension-cli`, `extension-fields-cli`, `form-names`, `form-types`, `history-cli`, `import-into-the-bin-cli`, `import-reaches-nodes`, `language-not-here-cli`, `language-permission-cli`, `library-bin-emptied-cli`, `library-folder-recycle-bin-cli`, `limited-lists`, `lived-in-faults`, `mcp-cli`, `media-access-cli`, `media-cli`, `media-deleted-for-good-cli`, `media-export-hosted`, `media-history-cli`, `media-import-hosted`, `media-import-types-saved`, `media-language-cli`, `members-cli`, `menu-cli`, `out-of-the-recycle-bin-cli`, `page-names-cli`, `page-starts-varying-cli`, `picked-forms-cli`, `publish-says-what-goes-cli`, `published-together-cli`, `releases-cli`, `remote-cli`, `replace-takes-down-cli`, `restore-cut-short`, `revert-cut-short`, `revert-puts-types-back`, `rollback-names-cli`, `schedule-cleared-cli`, `scheduled-clashes-cli`, `seo-cli`, `seo-hosted`, `server-stopped-halfway`, `start-folders-named`, `translation-cli`, `translation-service-cli`, `type-allows-itself`, `typed-templates`, `types-hosted`, `types-in-workspace-cli`, `undo-keeps-words-cli`, `undo-keeps-words-moved-cli`, `unschedule-in-workspace-cli`, `without-approval-cli`, `workflow-definitions`, `workflow-skip-cli`, `workflows-off-cli`, `workspace-go-live-cli`, `workspace-merged-pages-cli`, `workspace-removals`
- **`1119`**, a route of Crombolo's own, an import, an extension's content or an undo (97): `access-rule-names`, `app-forms`, `bundle-install`, `bundle-media`, `bundle-schema-picks`, `cache-headers`, `change-undo-languages`, `content-files-from-before`, `content-files-hold-all`, `content-files-ts`, `content-keys`, `content-one-language`, `content-reach`, `copied-branch`, `crombolo-demo`, `delivery-route`, `dry-run-says-what-it-would`, `extension-components`, `extension-discovery`, `extension-root`, `extension-same-keys`, `extension-settings-live`, `extension-versions`, `extension-workspace`, `forms-backoffice`, `harbourstone-no-shop`, `harbourstone-shop`, `holding-page`, `host-installs`, `host-provided`, `import-deletes`, `import-into-the-bin`, `import-leaves-the-rest`, `import-merge-sealed`, `import-merge`, `imports-keep-environments`, `imports-land-in-place`, `interceptable-posts`, `interceptable-rules-posts`, `interceptable-scratch`, `live-published-sites`, `lost-texts-beside`, `media-history-moves`, `media-language-bundles`, `media-language-changes-moved`, `media-language-content-files`, `media-language-remote`, `media-language-stores`, `media-library`, `media-store`, `member-admin`, `member-group-renamed`, `member-links`, `members-elsewhere-commands`, `new-forms`, `page-access-hosted-workspace`, `picked-forms`, `preview-link-intercepts`, `protected-fields-restored`, `public-folder-transfer`, `publish-says-what-goes`, `published-names`, `received-files`, `redirects`, `remote-apply`, `remote-conformance`, `remote-content`, `remote-schema`, `remote-undo-access`, `remote`, `reopened-is-shared`, `replace-as-said`, `replace-takes-down`, `rollback-names`, `schema-store-import`, `seed`, `server-actions`, `settings-media-access`, `settings-seo`, `simple-redirects`, `site-bundle-workflows`, `site-content`, `site-copy`, `site-data-transfer`, `site-file`, `site-replace`, `site-sends`, `site-trust`, `staging-refused`, `synonyms-workspace-languages`, `synonyms`, `table-rows`, `transfer-dashboard`, `type-files`, `type-kind-change`, `workspace-kept-in`, `workspace-out-of-a-binned-branch`

**Time.** The ten slowest files that use the helper, each run twice before and twice after, in turn, on SQLite. Seconds in the tests, the mean of the two:

| File | Before | After | |
|---|---|---|---|
| `change-transfer` | 244.5 | 257.7 | +5% |
| `server-stopped-halfway` | 107.0 | 110.9 | +4% |
| `recorded-change-kept-to` | 102.3 | 105.0 | +3% |
| `revert-cut-short` | 80.8 | 80.6 | 0% |
| `workspace-go-live` | 55.4 | 56.3 | +2% |
| `moved-by-hand-access` | 54.9 | 55.8 | +2% |
| `types-moved-in-main` | 49.3 | 57.2 | **+16%** |
| `published-together` | 41.6 | 47.5 | **+14%**, then less |
| `seo-hosted` | 35.7 | 36.0 | +1% |
| `members-cli` | 32.7 | 34.0 | +4% |

Together they take 5% more. `published-together` now publishes what each pair is tried on once: run again by itself, once each way, it took 42.8 s, and 49.1 s as it was before this story. `types-moved-in-main` is still over a tenth: its set-up is one type for each of its tests, so there is nothing to publish together with it.

**Still about a direct change to Main,** by the story that takes each:

- **`1119`** (82 files, 156 tests marked one by one): `actions-backoffice`, `approver-comments`, `audit`, `change-transfer`, `changes-announced`, `changes-management-api`, `changes`, `composed-types`, `concurrency`, `content-checkpoint`, `content-events`, `content-locked`, `content-notifications`, `content-tree`, `content-types`, `covered-in-main`, `covered-save-kinds`, `covered-save`, `definitions-on-every-server`, `dictionary-changes-cli`, `dictionary`, `element-operations`, `environment-values`, `every-change-has-a-place`, `expected-import`, `field-moved-keeping-its-key`, `file-systems`, `folder-names`, `ids-ask-what-opening-asks`, `ids-read-one-way`, `import-leaves-what-changed`, `kinds-in-main`, `language-not-here`, `language-permission`, `load/concurrency.load`, `load/large-site.bench`, `load/media-library.bench`, `main-merge-only`, `media-access`, `media-deleted-for-good`, `media-history`, `media-language-files`, `media-rendering`, `media-scale-moves`, `middleware-backoffice`, `moved-by-hand-access`, `page-access-workspaces`, `page-history-merges`, `plain-signal`, `publish-reads-no-addresses`, `publishing`, `read-only-group`, `releases-scheduled`, `restricted-pages-removed`, `routes-backoffice`, `scheduled-clashes`, `schema-version`, `served-after-import`, `served-changes`, `server-events`, `site-files`, `site-staging-again`, `support/many-types`, `support/stops-serving`, `translation`, `type-in-use`, `type-made-again`, `type-moved-whole`, `type-refused-whole`, `types-beside-others`, `types-from-two-servers`, `types-gone`, `types-moved-in-main`, `undo-keeps-others-work`, `undo-leaves-nothing-out`, `undo-one-after-another`, `undo-recycling-whole-branch-cli`, `upgrade`, `views-reload`, `workspace-merge-api`, `workspaces-api`, `writers-to-main`
- **`1120`** (2 files, 0 tests marked one by one): `publish-to-main-cli`, `publishing-cli`
- **`1122`** (21 files, 34 tests marked one by one): `audit`, `change-transfer`, `closed-items-counted`, `content-editing`, `content-locked`, `content-notifications`, `content-operations`, `elements`, `language-deletion-parts`, `language-deletion`, `publish-alone`, `publish-reads-no-addresses`, `schedule-cleared`, `scheduled-times-kept`, `served-changes`, `undo-deletion-whole-branch`, `undo-keeps-who-may-see`, `undo-one-after-another`, `webhooks`, `workspace-go-live`, `workspace-requests`
- **`1123`** (79 files, 230 tests marked one by one): `affected-items`, `analytics`, `answers-apart`, `approval-webhooks`, `approvals-accept-cli`, `approvals-cli`, `approvals-nobody`, `approvals-remote`, `approvals`, `block-types-in-use`, `change-transfer`, `change-undo-cli`, `change-undo`, `commerce-pickers`, `content-editing`, `content-export`, `content-import`, `content-operations`, `content-query`, `content-revert`, `developer-route`, `documents`, `elements`, `file-items`, `import-again`, `inbox`, `library-folder-recycle-bin`, `linked-workspaces`, `media-language-changes`, `media-language-rendering`, `no-nodes`, `out-of-the-recycle-bin`, `overview`, `page-history`, `page-names`, `page-starts-varying`, `pages-in-languages`, `preview-label`, `preview-link`, `published-validator`, `restore-after-type-change`, `revert-serves`, `scheduled-drafts`, `scheduled-release-drafts`, `search-providers`, `seo-server`, `settings-shows-what-they-may-open`, `shared-page-preview`, `site-access`, `site-search-filters`, `site-search`, `support/workspace-operations`, `transfer-rehearse`, `undo-cli`, `undo-deletion-whole-branch`, `undo-never-opens`, `undo-recycling-whole-branch`, `upgrade-forms-sends`, `variants`, `version-names`, `view-as`, `without-approval`, `workflow-skip`, `workflows-off`, `workspace-accepting`, `workspace-designers`, `workspace-from-another-site`, `workspace-languages`, `workspace-main-drafts-approval`, `workspace-main-drafts-languages`, `workspace-main-drafts`, `workspace-merge-two`, `workspace-preview`, `workspace-published-whole`, `workspace-requests-cli`, `workspace-requests`, `workspace-rollback`, `workspace-schema-api`, `workspace-shared-every-language`
- **`1124`** (6 files, 0 tests marked one by one): `second-site`, `support/operation-mixed`, `support/operation-site`, `support/operation-type-pairs`, `support/second-site`, `support/two-copies`

A file listed under `1123` has a test that needs a draft in Main, whether or not it is about one: `1123` decides what it asks instead.

**Other sites a test makes.** A site made with `eachPublished` that is given no folder gets a components folder of its own, as the one a run shares holds the types of the sites before it, which a publish would clash with. After each publish of a set-up the server is polled, as it takes up a media change only then.

**Not done, or left to others.** The files that failed with the setting on and carry no mark, above, were not rewritten. The whole suite was not run on either database: the files that use the harness were, on SQLite, and fifteen on Postgres.
