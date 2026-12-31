# 1103 — An import is recorded and undone as any change is

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1102, 1095

## Story

As someone who imported the wrong thing, I want to undo it as I would undo anything else published, so that there is one undo to learn and one that is mended when a fault is found.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code. Read in the code of the 0.118.0 branch 2026-12-31, nothing run.

**Most of it is done by 0.118.0.**

- An import into a site with content is staged since `1120`, and what is published is a change. *Changes* lists it and `crombolo revert` undoes it, with the undo of changes (`change-undo.ts`).
- `1222` puts config, packages, server code and public files in that change, so one `crombolo revert` takes all of it back.
- There is no second set of records for pages. `content_transfer_run` is the table of every change, imports included (`change_kind` is `bundle`, `replace`, `merge`, `revert`, `edit` and others). What an import written straight to Main keeps besides is a folder, `.crombolo/transfer/<run>/`, with the files, words, media and code it replaced.

**What the undo of an import is still for** (`revertImport` in `revert-import.ts`, over `revertRun` in `packages/transfer/src/revert.ts`, 2,067 lines):

| | How it is undone |
|---|---|
| A new site's first content | `crombolo site revert` |
| An extension's own content | Removing the extension with its content (`bundle-admin.ts`) |
| An import made before the upgrade | `crombolo site revert` |
| An install a host made (`host-installs.ts`) | The host's own call |

`revertRun` is also used by the undo of a change made at once in Main (`changes-api.ts`) and of a file of members or users (`people-file.ts`). So `revert.ts` can't go in this story, as it once said, unless each of these moves.

**What is still wrong for a person: two commands, and each is wrong for the other's changes.**

- `crombolo revert` of an applied import is refused, and names `crombolo site revert`.
- `crombolo revert` of a `replace` isn't refused (`undoable` in `changes-api.ts` refuses `bundle` only). It puts back pages and the files the change lists. It doesn't look in the run's folder, so words, public files, code and media files seem to stay as the replace left them, and nothing says so.
- `crombolo site revert` of a published change puts back its pages. A published change has no run folder, so its files seem to stay, and nothing says so.

The last two were read and not run. Step 1 shows each with a test, or corrects this.

## What it waits for

- **`1102`:** the table of the two undos, which says which other differences are not meant.
- **`1119` and `1222`:** what is still written straight to Main, and what a change holds.
- **`1089`:** where the undo of a change puts an item.
- **`1097`** (in progress) and **`1099`:** the undo of an import cut short is put on the journal by `1099`, not here.
- **No longer `1095`:** how an import is planned makes no difference to its undo.

Steps 1 to 4 are firm under A below. Step 5 waits for `1102`.

## To decide

**How far to go.**

| | What a person sees | For | Against |
|---|---|---|---|
| **A: one command** (recommended) | `crombolo revert <id>` undoes any change, an import too, and asks what `site revert` asks. `site revert` goes on working, for either | One undo to learn, which is what the story asks. Small. Old imports are undone as now | Two pieces of code remain behind it. A fault mended in one may still be in the other for first content, extensions and old imports |
| B: one undo in the code too | The same as A | One piece of code for all that is new | Large. Words, media, code and public files written straight to Main would have to be recorded as a change's are. `revert.ts` has to stay for old imports, so there are two all the same until those are no longer supported |
| C: leave it, and mend the two faults only | `crombolo revert` refuses a replace, `site revert` refuses a published change, and each names the other | The least work | Two commands to know, for ever |

B can still be done after A, once imports from before 0.118.0 needn't be undone.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

For A.

1. **Failing tests first,** in `tests/one-undo.test.ts`, on both databases: `crombolo revert` of an import, of a replace and of a site's first content puts back pages, words, files, code and media; `crombolo site revert` of a published change puts back its files.
2. **Which undo a change needs is one pure function:** from its kind and whether it has a run folder, the undo of changes, the undo of an import, or refused with the reason. It has a table of cases over every `change_kind`. `undoable` and both `site revert` paths, here and through the remote, ask it.
3. **`crombolo revert` runs `revertImport`** where the answer is an import: its questions about files changed since, its `--dry-run`, and its answer in words. The rights are those `site revert` asks today. *Changes* in the back office offers what the command does.
4. **`crombolo site revert` given a published change** hands it to the undo of changes, with that undo's rights and rules. For an import nothing changes.
5. **The differences `1102` marks as not meant** and people can see: mended here if small, or a story each.
6. **The docs.** `docs/changes.md` (“An applied bundle's change”, “Reverting”) and `docs/content-transfer.md` (“The revert”) say one command undoes any change, and what is behind it.

**What may break.** A script that runs `crombolo revert` on an import and expects the refusal: it now undoes it, so the release notes say so. A script that runs `crombolo site revert` on a published change gets that undo's answer, with the same exit codes. An older command line against this site, and this one against an older site, get what they got.

**Design.** No new screen: *Changes* has its undo button already.

**Size:** M for A, not L. S for C. L for B.

## Acceptance criteria

For A; corrected if another is chosen.

- [ ] `tests/one-undo.test.ts` fails first, then passes on SQLite and Postgres.
- [ ] `crombolo revert` undoes a change of every kind that can be undone, an import and a replace among them, whole: pages, words, files, code, public files and media. Any other is refused, saying why.
- [ ] `crombolo site revert` of an import is as it was: its questions, answers, exit codes and `-o json`. Of a published change it does what `crombolo revert` does.
- [ ] Which undo is used is decided in one function with a table of cases, asked by both commands, the back office and the remote.
- [ ] An import made before the upgrade is still undone, shown by `tests/upgrade-from-release.test.ts`.
- [ ] An undo cut short is finished as now (`1064`), whichever command began it.
- [ ] Undoing an undo works from both commands.
- [ ] The tests of both undos pass, changed only where `1102` marks a difference not meant.
- [ ] A command line of the release before undoes an import on this site, and this one on a site of the release before, shown by the `beside` jobs or a test of the remote.
- [ ] No new `crombolo` command: `crombolo revert` takes more. In the pairs and sequences of `938` the undo of an import goes through it. They pass on both databases, and a random run of twenty minutes on each finds nothing.
- [ ] `docs/changes.md`, `docs/content-transfer.md`, the commands' help and the release notes say it. No migration.
