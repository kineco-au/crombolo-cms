# 1209 — One person’s changes in a row are shown as one

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1206

## Story

As somebody reading the list of changes, I want several small changes one person made one after another shown as one row I can open, so that the list reads as what was done and not as every act.

## Context

Since `1206` each thing done straight in Main is a change of its own, and nothing gathers for ten minutes. The maintainer asked for that with rollups, 2026-12-31: the grouping is in what is shown, and what is recorded stays one change for each act.

**Nothing is built until the maintainer has approved a design board for it.**

**Read in the code 2026-12-31, nothing run.**

- The list is `changes-list.js` and `changes-list-model.js` (the back office), `GET changes` (`listed` in `changes-api.ts`) and `ChangeRepository.list`, newest first. It is read twenty at a time, and *Show more* reads again from the first.
- On the command line it is `crombolo changes`, with `--take` and `--skip`. There is no `changes list`.
- A row says the name, what the change did in a few words, whose it is, when, and how it stands. One of these has no name, so it says *Edits in Main*.
- **What is left to group is little.** After `1119` Main takes straight only what no workspace holds or what arranges things: folders of the Library, a type or a folder of types moved, member types, languages, a dictionary word where one may still be set. `1206`'s first step makes the list.
- **Undo isn't what this doc assumed.** After `1119` an undo is itself a change with no workspace, *Undo <name>*, that waits to be published. Undoing five would make five to publish. And each is worked out against Main as it is, so the fourth of five edits to one file is refused until the undo of the fifth is published. Only what no workspace can hold is undone at once, by an administrator.

## What it waits for

`1206`, for the changes themselves. The board can be drawn before.

## To decide

**1. What counts as one after another.** In every option: one person, no change of anybody else's between, and no publish, import or restore between, their own included.

| | Means | For | Against |
|---|---|---|---|
| **A, with no more than an hour between one and the next** (recommended) | Five moves in a morning are one row. One more after lunch begins another | Reads as pieces of work. The same for everybody, whatever their time zone | An hour is a guess. Nothing is lost by it, as it is only shown |
| B, however far apart | A move in March and one in May are one row, on a quiet site | The simplest rule | The row says *March to May*, and hides that they have nothing to do with each other |
| C, only those of one kind | Five moves are a row; a move, a language and a move are three | Each row says one thing | Somebody setting up a site still fills the list |

**2. *Undo* on the row.**

| | Means | For | Against |
|---|---|---|---|
| **A, none: open the row and undo what you mean** (recommended) | Each change inside has its own *Undo*, as now | Nobody undoes five things to be rid of one. Nothing new to get wrong | Undoing all five is five clicks |
| B, each in turn, newest first | As this doc had it: stops at the first that is refused | One click | Makes a change to publish for each. Edits to one file are refused from the second on |
| C, all in one change | *Undo Ana's 5 changes*, one to publish | One click and one publish | A new kind of undo, to be built and tried with every other. A story of its own |

**3. The command line.**

| | Means | For | Against |
|---|---|---|---|
| **A, `crombolo changes --grouped`** (recommended) | The same rows as the back office, each with its changes in `-o json`. Without it, as today | A script isn't surprised. One rule for both | A flag |
| B, always grouped | | The two look alike | Breaks a script that reads `items` |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The board,** drawn and approved: see *Design*.
2. **`rollups(changes)`** in `packages/server/src/change-rollups.ts`: pure, given changes newest first, returns rows that are one change or several. A change can be in a group only where its kind is `edit` and it is closed. A table of cases: somebody else between, a publish between, an hour and a minute, two people at once, an open edit from before the upgrade.
3. **`GET changes?grouped=true`** (`listed`): reads on until it has as many rows as asked and the last group is whole, up to two hundred changes in one. It answers the rows and `next`, how many changes to skip for the page after. Without the parameter the answer is as today. Each change in a row is what `answered` gives, so nobody is told more than now.
4. **What a row says,** in `changes-list-model.js`: *5 changes*, what they did together by `doesWords`, who, and from when to when. A row of one is as today.
5. **The list:** a grouped row is a button that opens to its changes, with `aria-expanded`; each is a link to its page.
6. **`crombolo changes --grouped`,** refused with a change's id or `--state`. An older site is told what it lacks (`1169`).
7. `docs/changes.md`, "In the back office", and the guide's page with a new picture.

Nothing is stored, so a change is found, passed on, announced and undone as itself. No migration.

## Acceptance criteria

- [ ] Five moves by one person, one after another, are one row in *Changes* that opens to five. The test failed first.
- [ ] Somebody else's change between them makes two rows; so does a publish, and so does more than an hour.
- [ ] A group isn't cut in two by *Show more*, and nothing is shown twice or left out as more are read.
- [ ] Each change in a row opens, and is undone, by itself. The row has no *Undo*.
- [ ] Each change is still passed to another site, and announced, by itself.
- [ ] `crombolo changes --grouped` has the same rows, in a folder and with `--profile`. Without it the output is as it was.
- [ ] `GET changes` without the parameter answers as it did.
- [ ] The row works with a keyboard and says to a screen reader whether it is open.
- [ ] Built to the approved board, with a browser test of the row. SQLite and Postgres for the list.
- [ ] It only reads, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/changes.md`, the guide and the release notes; `bun run generate` for the flag and the route.

**Design.** A design board is drawn and approved before the build:

- *Changes* with grouped rows among single ones, a published workspace and an import;
- a grouped row closed, and open, on a wide and a narrow screen;
- a row whose changes were partly undone;
- a change's own page, opened from a group.

**Size:** M, right. S without the command line.
