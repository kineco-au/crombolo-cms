# 836 — A replace takes down what its file has unpublished

**Epic:** H — Importing a site · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As whoever keeps one site the same as another, I want a replace to unpublish what its file has unpublished, so that
visitors don't go on seeing a page that was taken down.

## Context

A bug, reported by people who host Crombolo, 2026-12-25, seen on 0.110.0 between two sites with the same schema:

1. A page is published on site A, and site B is replaced with A's file. It is live on both.
2. It is unpublished on A, and B is replaced again.
3. A has it as a draft. On B it is still live.

Read in the code the same day, not run: after writing the pages, an import publishes what the file says was live
(`packages/transfer/src/import.ts`), and nothing takes down what the file says was not. `docs/content-transfer.md` says
that a replace takes the file's side of every difference and publishes what was live, and is silent on this.

**Until then:** unpublish those pages on the second site after the import.

An overlay (`site apply`) is not part of this: there, a page that arrives as a draft lands as a draft, and a person
publishes. Nor is an import into a workspace, whose rules stories `695` and `793` set.

**Found while planning,** 2026-12-27, by reading: a time set here to publish a page stays where the file has none, so a page the replace takes down could go
live again later. And the undo doesn't remember the times set here.

## Plan

1. **A failing test for each fault.**
2. **The take-down,** after the content is written and before anything is published, in the same transaction: each page, Library item or language live here and
   unpublished in the file.
3. **Times to publish or unpublish become the file's,** none included. The undo puts back those that were here.
4. **The check names them first:** how many, up to 20 by name, and all with `-o json`.
5. **A page a workflow covers** follows the rule there is: the replace goes through a workspace unless the workflows are skipped.
6. **A hosted site on an earlier release** still leaves them live, so the command says so before it starts.

No migration. Scripts that replace a site will start taking pages down: the release notes say so under what to do before upgrading.

## Acceptance criteria

- [x] A test shows the fault first.
- [x] After `--replace` or `--replace-all`, a page that the file has unpublished is not live here, and one language of a
      page that the file has unpublished is not live in that language, the others left as the file has them.
- [x] Library items follow the same rule.
- [x] It is in the replace's own transaction: it fails or succeeds with the rest.
- [x] What visitors get follows at once: pages beneath it, menus, search, the sitemap and the Delivery API.
- [x] The check beforehand counts and names what would be taken down, as it does what is recycled, with `-o json` too.
- [x] `crombolo site revert` puts each one live again, as it was, language by language.
- [x] The same into a site whose content is locked.
- [x] Times to publish and unpublish are the file's afterwards, and none where it has none. The undo puts back the times that were here.
- [x] A file of drafts from a release that doesn't say what was live takes nothing down without saying so first.
- [x] `crombolo site import --replace` does it here and on a hosted site, wherever it can replace one, run by a test. No
      new command: it is part of one that exists.
- [x] `docs/content-transfer.md` says so, with tests on SQLite and Postgres and release notes.

## Implementation

**The fault, shown first** (`tests/replace-takes-down.test.ts`): after a replace, the page, the French of another, the Library item and the French of another were all
still live; the check said nothing of them; times set here stayed.

- **What comes down** is worked out in one place, `packages/transfer/src/take-down.ts`, from what is live in Main and what the file says is live. The import's check and a hosted
  site's `push-check` both ask it. The check puts it on the node's plan (`takeDown`), and the import takes down what its own check, in the same transaction, planned.
- **`takeDown` is an option of its own,** given only by a replace that publishes. An overlay, and a replace with `publish: false`, take nothing down.
- **After the content and rules, before publishing.** In such a run pages publish beneath an unpublished one, and a revert puts them back so: otherwise each page below one taken
  down would be a failure to publish.
- **Times** of a page or Library item become the file's, cleared where it has none. The run now records what it found, so `site revert` puts back those still to come, unless
  they were changed since. Runs from before 0.117.0 recorded nothing, so theirs are left.
- **A Library item's times weren't in the file at all.** They are now, and the file says so (`manifest.saysLibraryTimes`), so one from an earlier release doesn't clear them. A
  file staged into a workspace compares them too.
- **The check** answers `summary.takesDown` and `staysLive`; `site import`, `push` and `pull` print them. `push-check` takes `live` and answers `takesDown`. A site that doesn't is said
  to leave them live before anything is sent.
- A `push` from an earlier command line can't name what comes down, as it doesn't send what is live. The release notes say so.

No migration, no new command.
