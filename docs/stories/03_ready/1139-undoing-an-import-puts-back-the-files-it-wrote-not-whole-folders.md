# 1139 — Undoing an import puts back the files it wrote, not whole folders

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who undoes an import, I want only what the import changed put back, so that templates, types and styles saved since aren't lost without a word.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. It was so in 0.116.0 too.

An import that carries one file of a section (types, components, styles, scripts, public files) keeps the whole folder as it was, and the undo swaps the whole folder back (`restoreSectionFiles`, `packages/server/src/bundle-sections.ts`). A template, type, form, workflow or stylesheet saved since goes back to before the import, and a file made since vanishes. Nothing is asked: `askOfRevert` asks only about the dictionary, which story 985 mended in just this way. The types are then synced with `forceRetireTypes`, so a type made since can be retired though items use it; and where that sync answers `skipped-older` or `refused`, the undo still counts as done, with files and database differing.

The same holds for removing an extension with its content, and for `revertCode`, which writes over `package.json`, `bun.lock` and code changed since.

What was taken out is kept in the run's `reverted/` folder, so it can be got back by someone who notices.

## Acceptance criteria

- [ ] A test shows each first: a file saved since, a file made since, a type made since and in use, and code changed since.
- [ ] An undo puts back the files its run wrote and removes those it made, and leaves every other file in the folder alone.
- [ ] A file the run wrote that was changed again since is asked about, by name, as changed words are (story 985): keep it, or put the earlier one back.
- [ ] A type made since is never retired by an undo.
- [ ] Where the types can't be brought in line at the end, the undo says so and doesn't count as done.
- [ ] Removing an extension with its content, and undoing a code install, go by the same rules.
- [ ] `crombolo site revert` asks and answers the same from the command line, with `--resolve`. No operation added: the undo of an import is in the pairs and sequences of `938`, and a file saved between import and undo joins them.
- [ ] `docs/content-transfer.md`, and release notes.
