# 1142 — A field given another editor in a workspace: values joined after an import, blocks in the workspace’s own fields, and a forced upgrade

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 1130, 1131

## Story

As a developer who changes a field's editor, I want every stored value converted once, wherever it is kept.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. Three cases beside story 975 that the reviewer could not follow to the end, so each is to be shown or ruled out first. `1130` and `1131` mend the two that were followed through.

1. `valuesToMains` (`packages/data/src/repositories/workspace-twins.ts`) moves a workspace's rows onto Main's property where storage type and variation match, without comparing editors. Where the workspace gave the field another editor of the same storage type, those rows would then be converted a second time. Needs the same package imported into Main and a workspace.
2. `#holders` (`packages/data/src/repositories/recast-fields.ts`) is filled from Main's fields only, so a block in a field that only a workspace has isn't converted when Main changes a field of that block's type, and the publish takes it to Main in the old form.
3. `crombolo upgrade --force` leaves a value that can't be converted as it is. `docs/schema-as-code.md` says the field then reads empty: true where the new editor is stored in another column, not where both use one (formatted text made a text area), where a template would show the old JSON.

## Acceptance criteria

- [ ] A test for each shows it, or shows it can't happen; the story says which.
- [ ] Each one shown is mended: values converted once, blocks in a workspace's own fields converted or the change refused naming them, and a forced upgrade leaving the field reading empty as the doc says.
- [ ] No new `crombolo` command. A change of editor in a workspace beside one in Main joins the pairs and sequences of `938`.
- [ ] Release notes.
