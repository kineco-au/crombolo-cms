# 684 — Main refuses a change of a kind a workflow covers

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 669, 673

## Story

As someone relying on a workflow that covers media, the library, types and code or settings, I want
a change to them made in Main to be refused as a covered page's is, so that the workflow cannot be
gone around.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md),
decision 5: a covered change cannot be saved or published onto Main. Story `669` built that refusal
for pages, at one place in the content operations gate. Story `673` let a workflow cover kinds and
made a workspace changing one need that workflow's approval, but left Main ungated by kind
(673's decision 5): media or a type changed directly in Main is not stopped.

## Acceptance criteria

- [x] A write to Main of a media item, library item, file of *Types and code* or *Settings* value
      that a workflow covers is refused at one place per area, naming the workflow, for every path
      (management API, plugin routes, remote protocol, API clients, command line), administrators
      included, by the same `workflowKindOfFile` mapping 673 uses.
- [x] The back office offers 669's prompt for these too (artboard 10's words), saving the change
      into a new workspace and switching to it.
- [x] Bundles and imports leave covered kinds out and list them, as 669 does pages; `--skip-workflows`
      writes them.
- [x] `--workspace <name>` on each command that changes them.
- [x] A test walks every write route of these areas and fails if one writes a covered kind to Main.
- [x] Tests on both databases; `docs/workflows.md`; release notes.

## Implementation notes

- **Media and the Library** are gated inside their operations: `guardedByKind`
  (`packages/content/src/kind-gate.ts`) wraps each write of `createMediaOperations` and
  `createElementOperations` named in `MEDIA_WRITES` / `ELEMENT_WRITES`, given a `coveredKind`
  gate. Only Main's construction in `node-operations.ts` passes one (`kindGated`), so every
  route meets it and a workspace's own operations do not. The recycle bin is exempt.
- **Types and code and Settings** are gated by one rule, `kindCoveredInMain`
  (`packages/server/src/kinds-in-main.ts`), asked by: the Management API's scope hook
  (`kindOfOperation`: type, template, partial, script, stylesheet, webhook and redirect writes);
  `settingsScope` (every Settings card, back office and remote); the `kinded` wrapper on the type
  designer, form designer, `seo/type`, webhook workflow/store routes and the schema import's
  apply; the remote `schema/edits`; and the command line's file writes and settings saves
  (`packages/cli/src/support/kinds.ts`: `placeForFiles`, `writeFileWhere`, `settingWhere`,
  `gateMain`).
- **The refusal** is 669's `covered` problem, with `kind` added; its title is
  *"<workflow> covers <kind words>"* (`coveredProblem` in `@crombolo/core`).
- **An administrator's override** is recorded in the audit log (`Without approval`) and tells
  the approvers (`approval_notice` with a subject of kind `item`; the e-mail says *changed* and
  has no link). No migration: `subject_kind` is a varchar.
- **Back office:** `covered-prompt-model.js` reads `kind`, titles by `KINDS`' words, and watches
  the own routes of types, forms, SEO, synonyms and media access; `covered-fetch.js` sends those
  clients' requests through the one shared prompt.
- **Bundles:** `coveredOf` in `bundle-install.ts` adds media and Library nodes and, through
  `keepCoveredFiles` (`bundle-sections.ts`), carried files of a covered kind: a file the site has
  is carried as its own, one it has not is dropped, and under a replace one the bundle lacks is
  kept. They are listed in `leftOut` and on the Changes dashboard (`workflow-covers` findings,
  subject `media`, `element` or `file`); `--skip-workflows` writes them, audited.
- **Command line:** `--workspace`, `--without-approval` and `--reason` on `assets new`,
  `components new`, `forms new` and the form edits, `types new` and the type edits,
  `webhooks new|update|remove`, `seo set|unset`, `media import|update|folder new|access set`,
  `extension settings`; `--workspace` on `media move|delete`, and the Library verbs of
  `content new|update|publish|unpublish|move|delete` now work in a workspace (`copy` and `show`
  stay Main's).
- **Tests:** `tests/kinds-in-main.test.ts` (both databases) walks every media and Library write
  operation, every Types and code / Settings write of the Management API and the own routes,
  the override, the refused skip, a site with no kind workflow, the command line and imports;
  `tests/covered-prompt.test.ts` the prompt; `tests/browser/covered-kind-prompt.browser.ts`
  drives the SEO screen (written, not run).

### Decisions taken

1. Gated for people, the command line and API clients; not the system (schedules, merges,
   migrations) nor members, as for pages.
2. No publisher's skip for a kind (671). The administrator's override with a reason (672)
   applies to making and changing only; moves, sorts, deletes and trashing go to a workspace.
3. The recycle bin (restore, delete from the bin, empty) is exempt, as for pages.
4. What a workspace does not hold (Library folders, copy and rollback of a Library item; a
   type's folders, copies, moves and kind; a form's source; webhooks from the back office) is
   refused in Main while a workflow covers its kind, following 669's decision on a covered
   page's rollback.
5. Syncing files already on disk (`schema-import`), pushes, the site's own code and workflow
   files (674) are not covered changes. Hand-made redirects are Settings, by the mapping.
6. The refusal's title names the kind, not the item: *Brand covers Media*.
7. A bundle lists every covered media and Library item it carries, changed or not (as pages);
   files only where they differ from the site's.
8. A hosted media library refusal keeps the existing 422 `refused` mapping; extension settings
   on the back office show the refusal as a message, without the prompt.

### Text beyond the approved words

- The title *"<workflow> covers <Media | Library | Types and code | Settings>"*, made of the
  approved words and 673's kind words.
- *Workflows cover these* replaces *Workflows cover these pages* (command line and Changes
  dashboard); *write what a workflow covers to Main too, without approval; administrators only*
  and *what a workflow covers is left out* in the `--skip-workflows` help and refusal.
- Command line: *A Library item is shown and copied in Main only.*; *--workspace is for this
  site; a hosted site has its own.*

### Differences from the board

None: the prompt is artboard 10's, with the title naming the kind.

### Found along the way

- A whole-site export (`site export`) of a site holding workflow files could not be read back
  in the test run (*bundle.json: integrity does not match the files*); the import tests export
  before the workflows are written. Not investigated further here.
- A whole-site replace removes workflow files the file does not carry.
