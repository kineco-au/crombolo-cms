# 696 — An extension adds a choice to a workspace's merge, recorded on the change

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.106
**Depends on:** 664, 672, 695

## Story

As the developer of an extension that acts on changes once they reach Main (passing them on to
another copy, deploying, notifying), I want to ask the person merging a workspace a question of mine,
such as "Publish now" or "Wait for the next release", and have their answer recorded on the change,
so that my extension follows the choice instead of guessing.

## Context

Asked 2026-12-20, for 0.106. A merge into Main is the moment a person decides a piece of work is
done, but the change it makes carries only what changed and who merged it. An extension that does
something further with merged changes can only apply one rule to every merge, or ask afterwards,
away from where the person is working.

## Decided 2026-12-20

Each asked on its own:

1. **The sender and the approvers can change it.** Once a workspace is sent with a choice, its sender,
   or an approver at the current stage, can change it until the last approval merges it. The request
   shows who changed it last, and the audit log records each change.
2. **Defaults fill the gaps.** If an extension adds, removes or changes a choice while a workspace
   waits, answers already given are kept where the choice and option still exist. A new choice, or
   an option that is gone, takes the extension's default, and a removed choice is dropped. The merge
   never waits on it, and the record says which answers were defaults.

Taken as the default, not asked (from the request):

- **An extension declares its choices** in what it registers with the CMS, so they are known without
  calling it. Each has a key, a label, two or more options (key and label) and a default. Keys are
  namespaced by extension, and several extensions may each declare theirs.
- **Where it is asked:**
  - the back office's merge and *Send for approval*, each choice with its default picked;
  - in the Inbox, on the request (artboard 32);
  - `crombolo workspace merge|send … --choice <key>=<option>`, repeatable, the default where left
    out, with the choices listed in `--help` and `-o json`;
  - the management API and remote protocol, as `choices: { "<key>": "<option>" }` on merge and send.
    An unknown key or option is refused with `400`, naming it.
- **What is recorded:** every declared choice's option, defaults included, goes on the change the
  merge makes. It is carried on the change's events and webhooks and wherever the change is read
  (the management API, the remote protocol's change listings), and the audit log's merge entry names
  them.
- **Every merge records them:** an approval's merge, an administrator's merge without approval
  (`672`), and an import's staged workspace (`695`), which takes the defaults unless given.
- **With no choice declared,** nothing changes on screen, in the command line or in the API.
- **The CMS gives a choice no meaning;** it records and shows it.

**Design:** artboard 32 (approved 2026-12-20) on the [design board](https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8).
It shows the choice under *Publish* in *Send for approval* and in the merge dialog, and as a menu on
the request in the Inbox, with "Changed by <name>". The board's words for the choice ("Release",
"Publish now", "Wait for the next release") are an example extension's.

## Plan

To be read from the code at the start of the build: how an extension registers what the CMS reads
without calling it (`docs/extensions.md`), the merge (`workspaces.ts`, the workspace switch and
Workspaces page) and send (`workflow-send.js`, `workspace-requests.ts`) paths, where a merged change
is recorded (`content_transfer_run` or the merge's change row), and its events and webhooks. A
migration if the change's record needs a column: release 0.106.0, undone in every test rewind.

## Acceptance criteria

- [x] An extension declares a choice. The back office's merge and send show it with its default, and
      the command line, management API and remote protocol take it and refuse an unknown key or option.
- [x] The merged change, its events, webhooks and listings carry every declared choice's option,
      defaults included, and say which were defaults. Tested on both databases.
- [x] A workspace sent for approval carries the choice to its merge at the last approval. The sender
      or an approver at the current stage can change it, and the request and the audit log show who.
- [x] A choice added, removed or changed while a workspace waits is settled by decision 2.
- [x] With no choices declared, merge and send are unchanged.
- [x] `docs/extensions.md`, `docs/workspaces.md`, `docs/workflows.md`, `docs/remote-protocol.md`;
      `cli:spec`, `build:template`, `api:snapshot`; release notes.

## Implementation notes

- **Declared** as `mergeChoices` on what an extension registers (`ServerBundle`, read from its
  description at start for one in its own process, `isolatedBundle`); checked at mount
  (`choiceProblems`, `packages/server/src/merge-choices.ts`), keys namespaced
  `<extension id>.<key>`; `ServerBundles.mergeChoices()` lists those of extensions that are on.
  Types `MergeChoice` and `MergeChoiceOption` from `@crombolo/crombolo/bundle` and
  `@crombolo/extension`.
- **Recorded** on the merge's change row, `content_transfer_run.choices` (migration 150
  `AddMergeChoices`, release 0.106.0), as `[{ key, label, option, optionLabel, default }]`,
  labels as declared then; carried on `Crombolo.WorkspaceMerged` (`change.choices`, webhook
  `Change.Choices`), `Change.choices` in the Management API and remote `changes`, a change bundle's
  `choices`, and each merge audit entry's detail ("Release: Publish now (default)").
- **Held on the request** as only the answers given and who changed them last
  (`workspace_request.choices`, same migration); `settleChoices` resolves them against what is
  declared at the merge (decision 2). `POST workspaces/{key}/choices`, the Inbox's
  `approvals/workspace/{key}/choices` and the remote `approvals/workspaces/{ref}/choose`
  (capability `merge-choices`) change them; `can.choose` is the sender or an approver at a
  current stage, never a CI sign-in. Audit action *Changed choices*. The route is open while the
  workspace waits (`OPEN_WHILE_SENT`).
- **Every merge:** direct merge (`mergeNow`), the last approval and without approval
  (`checkedMerge`), an import's staged workspace (its send takes `choices`; `--choice` on
  `site import|apply`, the dashboard and remote take the defaults), a change applied in one step
  (`mergeStaged`), and `translation merge`.
- **Command line:** `--choice <choice>=<option>` on `workspace merge|send`, `translation merge`,
  `site import|apply`; `crombolo approvals choose <workspace> --choice …`;
  `approvals show|list` print the choices and "Changed by".
- **Back office:** `merge-choices.js` (radio groups like *Publish*) in *Send for approval*
  (`workspace-request.js`) and the merge view (`workspaces-page.js`); `uui-select` per choice with
  "Changed by <name>" on the Inbox request (`workspace-review.js`). Pure parts in
  `merge-choices-model.js`.
- **Tests:** `tests/merge-choices.test.ts`, `tests/merge-choices-cli.test.ts`; browser
  `tests/browser/merge-choices.browser.ts` (written, not run). Migration 150 undone in every
  rewind.

### Decisions taken during the build

- **Choices in `--help`:** oclif's help is static, so `--help` documents `--choice` and its form;
  the site's own choices are listed by the dry run (`workspace send --dry-run`), the merge's
  answer and `-o json`, and `GET workspaces/choices`.
- **A change carried to another site** keeps its recorded choices: a choice declared there takes
  the answer given where it was made unless it was a default there; one declared only where it
  was made is kept as it came.
- **The grid's quick merge** opens the merge view when any choice is declared, so a choice is
  never skipped.
- **Changing a choice is not refused on a locked site** and while the workspace waits: it changes
  no content.
- **The Inbox's menu is a `uui-select`;** send and merge use radios, as the *Publish* group does.

## Out of scope

- Any meaning of a choice inside the CMS, such as publishing or scheduling: that stays the
  extension's.
