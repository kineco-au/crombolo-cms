# 1096 — What writes the database and files together is listed

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want every piece of work that writes the database and files set side by side, so that one journal is built for all of them and none is missed.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. The database's part of a piece of work is whole or not there, and its files are neither. Eight pieces of work each keep a note of what is left to do outside the database, each built in a story of its own (`788`, `952`, `960`, `961`, `963`, `1000`, `1064`), and two keep none that outlasts the server (`1005` and `1008`, `1000`). The proposal has them in a table, from the stories and not from the code read side by side.

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`). Changed by the maintainer the same day: `1099` is in 0.119.0, and the six notes work on as they do until then.

Not to be started before 0.117.0 is out.

## Plan

Read from the code on 2026-12-30. The builder checks it against the code as it is and puts it in `docs/architecture.md` as “Work that writes the database and files”. It no longer waits for `1119` and `946` (2026-12-31): `1220` and `1221` need `1098`, and `1119` needs them, so the list is taken first, and `1119`, `946` and `1222` each take their writers off it.

**With a note that outlasts the server**

| Work | Note | Finished by |
|---|---|---|
| Publish and its undo: files (`publish-journal.ts`) | `.crombolo/publishing/<id>.json`, the text of each file before and after | `recoverPublishes`, under `Locks.Schema`: at a start, each minute, before the next publish |
| Media of a published change (`staged-media.ts`) | `Crombolo.MediaToPutLive:` | At a start and each minute, under `Locks.MediaTree` |
| Files of deleted media (`files-to-delete.ts`) | `Crombolo.MediaFilesToDelete:` and `…DeleteNow:` | At a start, **each hour** and after the next deletion |
| Redirects (`redirects.ts`) | `Crombolo.RedirectsToRecord:` | At a start only |
| Redirects after the address settings change (`url-options.ts`), **not in `1099`'s table until now** | `Crombolo.AddressesToRedirect` | At a start only |
| Upload not yet saved (`placed-media.ts`) | JSON beside the upload, in the media store | At a start and each hour |
| Import or replace (`import-finish.ts`) | `Crombolo.ImportToFinish:` and the plan in its folder | At a start and each minute |
| Undo of an import (`revert-progress.ts`) | `Crombolo.RevertToFinish:` and `reverting.json` | At a start, **each minute**, or by the same command |
| Restore (`backup.ts`) | `backups/.restoring.json` | A person, who restores again |

Each step of these bears being done twice. `crombolo health` names the last three, and a published media file that is lost. It says nothing of the others.

**In memory alone:** `savedWhole` (`adapters/schema-files.ts`), and what follows a publish or an undo (`follow` and `finish` in `node-operations.ts`, `changes-api.ts`).

**No note at all,** though each writes Main's files and the database: languages (`language-deletion.ts`, `ports.ts`), address settings (`url-settings.ts`), workflow files (`approvals-api.ts`, `workflows-switch.ts`), definition folders, an upload of definitions (`schema-transfer.ts`), a type changed to another kind, domains, middleware, and component files with their recorded change. All go in `1097` as one kind.

**Not for the journal:** the upgrade's announcement (`upgrade-holding.ts`), which is the database alone, and the kept files of deleted media (`kept-files.ts`), which is a list with an end date and not work cut short.

Sizes from this: `1097` L, `1098` M, `1099` L. This is the first commit of `1097`'s branch, by the same builder.

## Acceptance criteria

- [ ] A table in `docs/` says of each piece of work that writes both: where its note is and what it holds, its steps and whether each bears being done twice, who finishes it and when, the lock it is finished under, what a server does that hasn't its files, and what `crombolo health` says of it.
- [ ] Work that writes both and keeps no note, or one in memory alone, is listed with it. Each that isn't in `1097` to `1099` is added to one of them, or is a story of its own.
- [ ] `1097`, `1098` and `1099` are given their sizes from the table, and their criteria are corrected to it.
- [ ] Nothing in `packages/` changes in this story.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc.
