# 673 — A workflow covers media, the Library, types and code, and settings

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 664

## Story

As a site's owner, I want a workflow to cover a kind of thing as well as pages, so that a new
image, a changed type or a setting is approved by the people responsible for it.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 6.

A workflow's `appliesTo` names branch roots and content types, so it covers pages only. Media, the
Library, types, code and settings in a workspace merge without approval.

## Decisions

- **Kinds:** Media, Library, Types and code, Settings. A workflow covers everything of a kind it
  names, beside any pages it covers.
- **A workspace changing a covered kind needs that workflow's approval,** even with no page in it.
- **What no workflow covers rides along,** shown to the approvers of what is covered.
- **No publisher's skip** for a workflow's kinds (`671`).
- **Words, approved:** "Everything in", "Media", "Library", "Types and code", "Settings".

## Decided 2026-12-19

A workflow's file names kinds as `appliesTo: { kinds: ['media'] }`, beside the pages it covers.
**Several workflows may cover the same kind:** a workspace changing it needs each of their approvals.

## Acceptance criteria

- [x] The schema reads and writes the kinds; a kind several workflows name needs each of them.
- [x] The workflow editor's Covers box has *Everything in* with the four kinds.
- [x] A workspace's covering workflows include each whose kind it changes, by the same mapping a
      merge's permissions use (`areaOfFile`, `docs/permissions.md`): types, data types, forms,
      templates, shared code, stylesheets and scripts are Types and code; webhooks and the
      Settings cards' values are Settings.
- [x] The request groups those changes under their workflow (`666`).
- [x] `crombolo workflows new --kind <kind>…` and `crombolo workflows show` name them.
- [x] Tests on both databases: a workspace of media only needs the media workflow; a kind beside
      pages; a kind two workflows cover needing both.
- [x] `docs/workflows.md`, "What it covers"; `docs/schema-as-code.md`; release notes.

## Implementation notes

- **No migration.** The kinds are part of the workflow's file and of `crombolo:workflows`.
- **The model:** `WorkflowKind`, `WORKFLOW_KINDS` and `WORKFLOW_KIND_WORDS` in
  `packages/core/src/workflows.ts`; `SchemaWorkflow.appliesTo.kinds` is optional and kept in
  `WORKFLOW_KINDS`' order. The reader (`packages/schema/src/workflows.ts`) takes `kinds`,
  refusing another word (*expected one of media, library, types, settings*); the canonical
  text writes `kinds = [...]` only when there is one, so a workflow naming none keeps its
  version and the schema's hash. `validateWorkflows` lets several workflows name one kind.
  `setup-definitions.ts` reads `appliesTo.kinds` from the TypeScript and `setup-write.ts`
  writes it; `WorkflowDefinition.appliesTo.kinds` in `@crombolo/crombolo/schema`.
- **Coverage:** `workspaceCoverage` (`packages/server/src/workspace-requests.ts`) gives a media
  or Library item every workflow naming `media` or `library` (`coveringKind`), and reads the
  workspace's changed files (`WorkspaceFileRepository.changes`), each one of `types` or
  `settings` by `workflowKindOfFile` (over `areaOfFile`) an item of that kind, keyed by its
  path as the workspace's routes show it (`shownPath`), named as the Changes panel names it,
  made, changed or deleted, its version the hash of its text. An action module is left out
  unless the workspace is a staged change (story 645). The rest of 664–668 follows: covered
  means sent, not merged; the request groups them under each workflow; marks, the review and
  `approvals show|mark` take file items by path or name. A file's place in a request is the
  tree it is listed in (`places` in `workspaces.ts`).
- **Back office:** `workflow-covers-model.js` (`KINDS`, `kindsWith`, `coversOf`); the designer's
  *Settings* tab has a *Covers* box (*Pages under*, *Pages of type*, *Everything in*); the
  list of workflows names the kinds. `coversWords` counts the new kinds; the Inbox's *Compare*
  asks `changes/diff` for a file by its path (`itemOf`); the Changes panel's file rows show
  their review (`reviewedRows`).
- **Command line:** `workflows new --kind <kind>…`, `workflows update --kind|--remove-kind`,
  `workflows show` (*everything in*, and `appliesTo.kinds` in JSON) and `workflows list`.
- **Tests:** `tests/workflow-kinds.test.ts` (the schema, the update, the file mapping, the
  back-office models, the command line, and on the database under test: media only, a kind
  beside pages, a kind two workflows cover).
- **Decisions taken while building it:**
  1. The kinds' words in a file are `media`, `library`, `types` and `settings`, the board's ids.
  2. Member types and workflows are *Types and code* beside the criterion's list, since a
     merge's permissions put them with types and forms; who may see media is *Settings*, a
     Settings card's value. Languages, the dictionary, `site/` code, `schema/schema.ts`, user
     groups and table rows are of no kind and are not listed in a request.
  3. A workspace's files of these two kinds are listed in its request and review always, under
     no workflow where none names their kind, as what rides along.
  4. `workflows update` takes `--kind` and `--remove-kind`, as it takes content types.
  5. Writes to Main are not gated by kind: story 669's gate stays pages only.
  6. Story 671 is not built; nothing skips a workflow's kinds.
- **Words beyond the approved:** from the board, the *Covers* box's headline, *Pages under*
  and *Pages of type* (were *Covers the pages under* and *And every page of these types*,
  their descriptions kept); added, the send view's counts *N change(s) to types and code* and
  *N change(s) to settings*, and on the command line `everything in` and the refusal
  `"<workflow>" does not cover <kind>`.
- **Differences from the board:** Umbraco's look; *Everything in* is a property with checkboxes
  rather than a fieldset in two columns; the descriptions of *Pages under* and *Pages of type*
  stay.
