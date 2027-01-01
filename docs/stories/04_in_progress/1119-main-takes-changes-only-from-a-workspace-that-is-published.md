# 1119 — Main takes changes only from a workspace that is published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1114, 1120, 1121, 1122, 1126, 1149, 1151, and the part of 1222 that is built: what a replace leaves of the whole site. The rest of 1222 comes after it

## Story

As someone who runs a site, I want the server itself to refuse a change made straight to Main, so that no API client, extension or old script can do what the back office no longer offers.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

`mainWorkspaceOnly` (`CROMBOLO_MAIN_WORKSPACE_ONLY`) is this rule as a setting today, read in `workspaces.ts`, `command-place.ts`, `node-operations.ts`, `bundle-install.ts`, `import-staging.ts` and `server.ts`. It becomes how every site works, and the setting goes.

**Decided by the maintainer, 2026-12-30:** an administrator's undo of a published change goes through a workspace as everyone's does. Today theirs is done in Main at once (`docs/changes.md`, “Reverted in a workspace”, story 833). *Undo* makes *Undo <name>* and opens its *Scheduling*; where a workflow covers it, an administrator publishes it without approval, with a reason. **The same day, once `1148` was decided:** what everyone's *Undo* makes is a change with no workspace, on its own page (`1149`). To adjust it first, *Edit in workspace*. Reopening the work to carry on with still makes a workspace.

**To be listed before anything is changed:** everything the setting lets through to Main today that is not a workspace being published, such as the undo of a published change, a restore, an upgrade's own steps, a bundle installed and a change taken from another site. Each stays as it is there. One that looks wrong is put to the maintainer, not changed here.

## Plan

**What is so today.** The setting is asked in `coveredBy` and `kindGate` (`node-operations.ts`), in `gateFiles` and the Management API's gate (`server.ts`), and in the files the context names, with `publishing.ts`, `type-files.ts`, `changes-api.ts`, `workspace-requests.ts` and the command line's `kinds.ts`. They ask of a person or an operator, never of the site itself (`systemActor`). **It doesn't ask of blueprints,** though `docs/workspaces.md` says so: no operation of theirs is in `kindOfOperation` and `createBlueprintPort` has no gate. Nor of the dictionary (`918`).

**What may write to Main in 0.118.0,** as the setting has it today unless said:

| What | In 0.118.0 |
|---|---|
| A workspace published | The one way |
| Folders of the Library, blueprints, types and files; a type moved in its tree | Stays: no workspace holds them |
| Member types, by any act; *Settings → Schema*, *Import* | Stays, with a workflow's reason as now |
| Hostnames, notifications, webhooks, workflows, page addresses, users and groups | Stays |
| Languages | Stays (`946`, 0.120.0) |
| The dictionary | Stays (`918`, 0.120.0) |
| Restoring from the recycle bin | Goes, since `1151`: a change with no workspace, published |
| *Delete permanently* and *Empty* | Stay, at once (`1152`) |
| What goes from the recycle bin by itself (`1152`) | Stays, as `systemActor` |
| A new site's first content; the site's own files, synced from disk or pushed as code | Stays |
| `site import`, `site apply`, `site deploy`, `start --bundle` on a site that has content | Into a workspace, as the setting has it |
| A change applied on a site whose content is locked | Stays: applying it is the publish |
| An extension installed, upgraded or removed | Stays |
| The site acting by itself: jobs, a shop's pages, translations | Stays, as `systemActor` |
| The site's own code, by `site().content` with no workspace | Stays, but for `update` of a live page, which is refused. `1280` lets it name a workspace |
| An extension acting by itself, by `bundle.api` with no workspace: pages and media | Stays: it makes, publishes, takes down and deletes pages, and adds and deletes media. Moving a live page, and changing media that is there, are refused. One acting for a person is refused as they are |
| A site replaced whole | Stays until `1222`'s remainder, for `crombolo push` |
| `crombolo site revert` of an import | Stays |
| An administrator's undo | Goes: a change with no workspace (`1148`) |
| An administrator's undo of a change with something no workspace holds | Stays, at once |
| An administrator's draft of a page a workflow covers (`draftInMain`) | Goes |
| Publishing without approval, in Main | Goes, but for member types: it is done to a workspace |
| A page's draft, publish, take-down and time in Main (`publishing.ts`) | Goes |
| Blueprints made, changed or deleted | Refused, as pages are |

1. **The gate.** `workspaceOnly` is no longer an option but the rule. `coveredBy` and `kindCoveredInMain` refuse first and look for a workflow only for a member type. The sentence stays `MAIN_MERGE_ONLY_WORDS`.
2. **Blueprints** get the gate in the Management API and in `remote-content.ts`.
3. **`publishing.ts`:** `inMain`, `intoMain`, `draftsTaken` and `save-draft` without a workspace go. Only what is asked in a workspace is left.
4. **Undo:** `placed` in `changes-api.ts` always holds it in a change with no workspace, by `1148`'s helper; `inWorkspace` is ignored from an older client.
5. **The setting** goes from `config.ts`, `settings.ts` and the docs into `retiredSettings`, logged once at the start. `mainMergeOnly` and `CROMBOLO_WORKSPACES_REQUIRED`, which today send people to it, say the same; a site with them starts. `GET workspaces/mine` goes on answering `mainWorkspaceOnly: true`, which older command lines read.
6. `asBefore669` and the tests' `writesMain` (`1126`) go.

**Decided by the maintainer, 2026-12-30:** a change with something no workspace holds (`cannotHold`, `change-undo.ts`: a member type, a workflow) keeps the undo at once, for administrators only, as today. It undoes the whole change in Main, its pages too, so the confirmation lists all that changes at once, and `crombolo revert` says it before it asks. Everyone else is refused, with why. No other undo is done at once.

A site with `CROMBOLO_WORKSPACES=false` doesn't start, since `1114`.

**Decided by the maintainer, 2026-12-31:** `crombolo push` and `pull` work against a workspace as the other commands do: push to a workspace, and publish that. A change holds everything a site's files hold (`1220`, `1221`), and `1222` makes push, pull, an import and a deploy each one change, with no one-step replace of a site that has content. This story is built after it, and refuses what is left.

**To be decided by the maintainer:** an extension's own content at install or update. Proposed: it goes live in one step, as now, recorded as a change (`1222`, decision 2). **Decided by the maintainer, 2026-12-31:** an extension installed on the site itself (the Marketplace, `crombolo extension install`, a host's install) puts its own content live with its code, in one step, as now. Its code is live as the install ends, and it doesn't run without its content. One that comes with the site's code is in that change, code and content, and goes live at its publish. So the server's refusal lets this one write through; as the code is read today, `installBundleContentAs` would refuse it for not being staged, which the builder shows with a test first.

**What a host's own import relies on** (asked of people who host Crombolo, 2026-12-31, who answered from reading their code, with nothing run against 0.118.0). They run none of `site apply`, `site import`, `site deploy` or `push`: they call `contentImport()` from `@crombolo/crombolo/host` in a task beside the running servers, and report the site live from its answer. Whatever the decision above, that function must go on doing this:

- **`publish: true` makes and publishes in one act:** a deploy published at once (`importStager` with `toMain`), first content (`firstContent`), and a whole site put in place of another (`replace: 'replace'`, `replaceFiles`, `resolveAll: 'take-bundle'`, `installTemplates`). Prune, schema and pages go together, and a failure leaves the site as it was. Nobody can publish between the two halves.
- **It waits for nobody:** a replace or first content isn't held for approval or refused as a conflict; the host has asked the person already. It has no sign-in to exchange, being in-process.
- **Public files arrive with first content and with a whole-site replace,** written by the publish or at once in that call: a host has no other way to bring them. Any other import has them in its change since `1221`, published with it (0.117.0 named them in `notStaged`). **Templates** come with a replace where `runtimeInstalls` is false too. `crombolo.config.ts`, `package.json` and server code may be left out and named: a host builds and installs those itself.
- **It restarts nothing,** and says whether a restart is needed: a host restarts its servers itself, in order, after a backup.
- **The answer says what was left out,** so a host can refuse to call it done, with `runId`, `published`, `publishFailures`, `check.counts` and `staged` as now.
- **As now:** an import into a named workspace with `keepEdits`, answering `notStaged`; an extension's content (`expects: 'extension'`), imported before the servers run the extension; `changes expect` and `changes stage --into`; `vouchedBy: 'host'`, `allowDowngrade` and sealed bundles with a passphrase.

- **Their three calls, as they described them on 2026-12-31, each a named test:** (1) a site with content and workflows off, replaced whole in one call (`replace: 'replace'`, `replaceFiles`, `resolveAll: 'take-bundle'`, `publish: true`, `backupTaken`, `installTemplates`, `vouchedBy: 'host'`, no `stage`, no `firstContent`), with `runtimeInstalls` on for the call and again with it off, and nothing left in a workspace; (2) the same call with a `stage` of the host's that makes a workspace and publishes it, held there where a workflow covers it; (3) `replace: 'replace'` with `firstContent: true` into a first site that may already have content, written whole. From 0.118.0 none of the three brings workflows, member types or user groups (`1222`, decided 2026-12-31): a replace leaves each alone, changed or lacking, and the answer names the ones that differ.

Each of these is a test in `tests/host-import.test.ts` (or where the host API's tests are), written before the rule is turned on, and the supported API's notes say any that changes.

**Tests,** the first failing first: `writers-to-main.test.ts` gets a column, refused or let through with why, checked against the table in the doc; `main-merge-only.test.ts` without its setting; `change-undo*.test.ts`; `every-change-has-a-place.test.ts`; both databases.

**What may break.** Every API client, extension and script that writes to Main gets a 409 in words. A 0.117.0 server beside this one takes direct changes until it is replaced: they go live as it says, and drafts and times it saves are moved after (`1121`, `1122`). An operator replaces all servers soon, and the notes say so. No step is a contract, so the `beside` jobs run.

**Order and size.** L. After the six it depends on, and released only with them. In two commits: the refusal, then the setting's removal.

**Left by `1114`** (2026-12-31): a site's own publishing buttons (story `785`) save what is typed in Main, where nothing can be typed any more. They belong to a workspace from here: settle their contract with the gate, and move `publishing.browser.ts` with it.

## Acceptance criteria

- [x] The list of `1096` in `docs/architecture.md` loses each writer this takes away. *`docs/architecture.md`, beside the list: what a workspace can hold is written by its publish alone.*
- [x] What a host's own import relies on, as listed in the plan, holds: `contentImport` with `publish: true` makes and publishes in one act, with public files for first content and a replace and templates for a replace, waits for nobody, restarts nothing, and its answer says what was left out. A test for each. *`tests/host-import.test.ts`: the three calls, and a test for each of the rest.*
- [x] A table in `docs/workspaces.md` says what may write to Main: a workspace published, and each thing listed above, with why. *“What may write to Main”.*
- [x] Anyone's undo makes the change *Undo <name>*, with no workspace, and changes nothing in Main until it is published, from the back office and from `crombolo revert`. The undo at once is gone, with `inWorkspace`, but for a change with something no workspace holds: an administrator's is done at once, after listing all that it changes, and anyone else's is refused with why. *`tests/change-undo.test.ts`, `tests/change-undo-cli.test.ts`, `tests/undo-of-an-undo.test.ts` and `tests/change-jobs.test.ts`.*
- [x] Every other write to Main of what a workspace can hold is refused by the server, from the back office's API, the management API and an extension, with a sentence that says to make the change in a workspace. It is not a 500. *`tests/main-merge-only.test.ts` asks each write of the Management API, the back office and the remote protocol, and `tests/extension-permissions.test.ts` an extension’s.*
- [x] `tests/writers-to-main.test.ts` holds the code to that table, and fails for a writer that isn't in it. *It asks each route, and is tied to the row that waits for `1222`.*
- [x] `mainWorkspaceOnly` and `CROMBOLO_MAIN_WORKSPACE_ONLY` are gone from the code and the settings reference. A site that still sets it starts, and says once in its log that the setting does nothing now. *`tests/main-merge-only.test.ts`, “the setting it was”, and `tests/settings-list.test.ts`. The name is left where a site that still has it is told so, and in the answer older command lines read.*
- [x] The `save-draft` of the publishing request in Main is refused the same way (`packages/server/src/publishing.ts`). *`tests/publishing.test.ts`, “Main takes none of a page’s, tried out or done”.*
- [x] What no workspace holds is written to Main as before. *`tests/writers-to-main.test.ts`, `NOT_HELD` and `MAIN_TAKES`, and `tests/main-merge-only.test.ts`.*
- [ ] A server of 0.117.0 beside one of 0.118.0 during an upgrade: what the older one writes to Main is said in the story, with what an operator must do, and the `beside` jobs pass. The `beside` jobs run in CI on the release commit only, so the story stays in progress with this one open until they have passed there; it doesn't hold the landing.
- [x] Tested on SQLite and Postgres. *What still fails is another story’s: `1279`, `1285`, `1302` and `1340`.*
- [x] No new `crombolo` command: it refuses, and the commands are `1120`'s. No operation added: those that were done in Main are moved in `1124`. *None was added. The pairs and sequences are `1124`’s.*
- [x] Release notes, and `bun run generate`.

**What follows from it:** each change recorded keeps the version it put in place, and none of those versions is cleaned up (`1158`). As every change is recorded now, a media file that is replaced stays on disk from 0.118.0 on.

## Settled while it was built

- **`crombolo workspace pull --from` and `workspace open --from`** (the maintainer, 2026-12-31: refuse when aimed at Main, otherwise the changes wait). What is taken waits here, and the command says which. `--publish` publishes each as it is taken. One that can't be taken cleanly while earlier ones wait isn't taken, and the command stops there. `PUT changes` with no `publish` is as it was.
- **A declared import** (`690`) ends in one more way: another import declared, or run, ends the wait of the one before, whose files become a finished change of that import's. A failed import leaves the declaration, so a retry fills it.
- **An extension's settings it can't start with** are named by the check before the publish and by the publish, which goes through.
- **An import that would publish itself and isn't all there** isn't published: its change waits, with what was found (`import-held.ts`). `crombolo site deploy` still stops at its check for these, with 21, as nothing waits then. A language the site lacks refuses the import, with the way round. (`import-held-back`, `site-deploy-cli`)
- **A site put in place of another,** staged, was in conflict with itself twice: an address held by an item that it deletes, and a deleted item whose type it makes vary by language. Neither is one now. (`media-language-bundles`)
- **A deploy with code to a site that installs nothing while it runs** is refused at its check, as on 0.117.1. (`remote-apply`)
- **A restore** raises `WorkspacePublished` alone. It raised `ChangePublished` as well, for one change.
- **A server of 0.117.0 beside this one** takes a direct change until it is replaced, and the change goes live as it says. A draft or a time that it saves is moved once it has gone (`1121`, `1122`). An undo of an administrator's there is done at once. So an operator replaces every server soon, and the release notes say so.
- **A site replaced whole** keeps its row in the table for `crombolo push`, and goes with `1222`'s remainder: `tests/writers-to-main.test.ts` fails if the row and the code (`pruneSite`) don't go together.
- **The conformance suite** (`@crombolo/remote-conformance`) takes a refusal of a write to Main as an answer, in the media library and in who may see an item, as it took one from a site that takes no changes.
- **Not here:** an import's Library folders with nothing in them (`1293`), a type broken in Main (`1285`), a publish stopped by a broken file it doesn't bring (`1283`), and words published on more than one server (`1286`), each a story of its own.
