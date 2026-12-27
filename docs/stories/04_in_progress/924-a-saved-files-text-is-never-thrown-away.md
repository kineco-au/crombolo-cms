# 924 — A saved file's text is never thrown away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** none

## Story

As someone editing a site's files in a workspace, I want what I saved to be there when I come back, so that nobody else's discard loses my work.

## Context

Reported by people who host Crombolo on 0.115.0, and confirmed in the code: a file saved in one workspace while another is discarded can read as empty for good, though the save
answered 200. A save keeps the text in `file_blob` first and names its hash in `workspace_file` after; `collect()`, which a discard runs, deletes every text nothing names. Between
the two, the text goes. A text already there and unnamed is not written again, so on Postgres a collect running at once deletes it even inside a transaction. The same
store-then-name is in the site's own list, in recorded changes, and in two of the command line's upgrades.

## Acceptance criteria

- [x] Tests show it first, made certain by running a collect between storing and naming; on Postgres with two connections too, a text already there included.
- [x] No text a save, publish, change, sync, import, deploy or undo has stored is deleted before it is named, whoever else collects, in one server or several, and beside a server
      of an earlier release as far as can be; what is left there is said. Every place that stores or collects is listed here, and a test holds a new one to the same way.
- [x] A save never waits long, and two saves of the same new text at once both succeed.
- [x] A hash with no text is an error that names the file, never an empty file or a removed one: when read, compared, published, exported or copied. It can't be saved over unseen
      or published as empty. The person can still save the file anew or put back Main's, and `crombolo` says the same.
- [x] The release notes say how to find files already lost this way, with an existing command.
- [x] No new command. SQLite and Postgres, docs.

## Implementation

Both ways the story offered were weighed. Collecting only what has been unnamed for a while needs a time on each text (a migration), and still loses one found
at the end of its wait. So a text is stored and named in one transaction, holding the text's row, and collecting passes by what is held. No migration.
`docs/changes.md`, "Storing and collecting texts", says how, and what is left beside an earlier release.

**What stores and names a text,** each through `namingTexts` (`packages/data/src/repositories/kept-texts.ts`):

| Where | What |
| --- | --- |
| `workspace-files.ts` | `snapshot`, `snapshotListed` and `follow` (by hash too, held the same), `write`, `rebase`, `reword` |
| `site-files.ts` | `take`, `set`, and the tree each keeps; `keepAgain`, for a text Main's list lost and the disk still has |
| `changes.ts` | `item` and `items`, a second edit of one file or page, a page's schedule, `reword`, and the settings carried whole after an upgrade |
| `upgrade-workspaces.ts`, `upgrade-layout.ts` (command line) | a workspace converted, or moved, by `crombolo upgrade definitions` |
| `workspace-copy.ts` (server) | the files put back when a copy to another workspace fails: named by hash alone before, though nothing had named them meanwhile |
| `schema/workspace-actions.ts` (migration, 0.108.0) | names what `site_file` names already, in one statement; left as it was |

**What collects:** `collectTexts` alone, asked for by a workspace's discard (its own, a publish's, and those of a staging, an undo or an import that is taken
back) and by the two upgrades. `tests/kept-texts.test.ts` fails when another file touches `file_blob`, or a new place names a text.

- **Order of locks.** A text's row is taken after the schema's lock and the trees', and in one order among themselves; collecting takes its rows without waiting,
  after the commit, holding no other row. Two saves that still wait for each other are tried again once, as under a named lock.
- **Lost texts.** `changes()` and a change's items give each side as an error when read (`withTexts`), with `lost` saying which, so a list still names the file and
  whatever reads its text stops. `files()` stops on one among those asked for. A publish refuses it in words, beside its other refusals.
- **Two types lost at once:** the first put back leaves the workspace's types unbuilt until the last is.
- **Main's list** names a file whose text is lost: at the next look at the disk the same text is kept again; another is recorded as changed, never as added.
- **Left:** `served-changes.ts` skips a lost text in an old list of files, which only tells what a type was called before 0.94. A type's history says a lost
  definition was a content type, by its alias, though it may have been an element.
- **In the editor,** a lost file isn't opened: a notification names it and says what to do, beside the editor's own "not found". So there it is put right by
  undoing its changes and making them again, or by saving from an editor still open on it.
- **Seen failing first** on SQLite and Postgres (`tests/kept-texts.test.ts`: each naming place, the text new and already there); `tests/lost-texts.test.ts`,
  `tests/lost-texts-cli.test.ts` and `tests/browser/lost-text.browser.ts` cover a lost text.
- **Beside others** (`tests/lost-texts-beside.test.ts`): lists, the Inbox, reviews, releases, the job that publishes, another workspace, and Main's publish, undo,
  renamed member group, import and start go on past a lost text; `docs/changes.md` says how. In the workspace that lost one, its check
  and each of its pages say which file, and its lists of actions, routes and middleware, which read every component, are refused by its name. The review and `approvals show` give `lost`, each in words.
- **Two scheduled that change one file:** one whose text is lost is not compared, as it can't be published; the other goes at its time.
