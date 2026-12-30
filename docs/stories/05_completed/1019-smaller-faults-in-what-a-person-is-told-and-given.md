# 1019 — Smaller faults in what a person is told and given

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 993, 994, 995

## Story

As a site owner, I want what somebody may not open to stay unsaid, and what they may do to be checked where they do it, so that permissions hold in the small places too.

## Context

Found while `993`, `994` and `1009` were built, 2026-12-29. The first was tried and holds. The rest are from reading alone: reproduce each first, and say so where one doesn’t hold.

- **A page somebody may not open can be told from one that isn’t there.** Publishing, scheduling or taking down one page (`packages/server/src/publishing.ts`, about 579) answers “You may not do that to this page.” for the first and “There is no such page.” for the second. The same through the remote protocol. `989`’s walk misses it, as it sends a list.
- **Media and Library items with a workspace open:** the check before a save, and the names of what is above an item, may read Main (`PutMediaByIdValidate`, `PostMediaValidate`, `GetItemMediaAncestors` and the same three for Library items). `1009` mended pages.
- **`content new` and `content update` with `--publish --dry-run`** may not say that a permission would refuse it.
- **An extension’s preview** that publishes a page twice may be refused to somebody with Publish alone (`scratchPublish` in `packages/server/src/site-content.ts`).
- **A page in a downloaded extension carries who may see it,** members’ user names included, to somebody without *Members*.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A page or item somebody may not open is answered as one that isn’t there, by every one of these routes, for one and for a list, and the walk of `989` tries both.
- [x] With a workspace open, media and Library items are checked against what the workspace has.
- [x] A dry run says what the command itself would say, permissions included.
- [x] A preview publishes a page again for somebody who may publish it, and writes nothing they may not.
- [x] A downloaded extension names members only for somebody with *Members*, says when it left them out, and never opens a page to more people for it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**All five hold,** and each failed in a test before it was mended.

**A page somebody may not open** (`tests/ids-ask-what-opening-asks.test.ts`, `tests/pages-in-a-workspace.test.ts`). The walk of `989` now sends each publishing action for one page, for a list, with what is below it, and for a new page under it, in Main and in a workspace, tried out and for real, through the back office and the remote protocol. It told a hidden page apart in more ways than the story named:
saving a draft into a workspace that already changes it, bringing it back, and making a page under it. `publishing.ts` now asks `opens` first, by where the page is in the place asked in, and answers as for one that isn’t there. A page that another workspace made isn’t there either.

**Media and Library items with a workspace open** (`tests/media-and-library-in-a-workspace.test.ts`). The six operations read Main. They are in `WORKSPACE_OPERATIONS` now.
`GetItemElementAncestors` answered nothing at all, in Main too: it read a parameter that the contract doesn’t have and the back office never sends. It takes `id`, as the others do, and says nothing of an item that only a workspace has.

**A dry run** (`tests/dry-run-says-what-it-would.test.ts`, `tests/publishing-cli.test.ts`). `content new`, `content update` and the block commands answered before any check. A dry run now makes the write and undoes it (`checkOnly: 'undone'` in `packages/content/src/operations.ts`, `tried` in `node-operations.ts`), so it is refused by the same code in the same words: permissions, workflows, required fields, blocks.
Nothing is recorded and nobody is told. A workspace that the command would open isn’t opened: its checks run without it, as before the command opens it. With `--to-main` the site is asked, and it checks required fields too. One thing a dry run doesn’t say: that a name is taken and what the page would be called instead.

**A preview** (`tests/interceptable-scratch.test.ts`). A page that the visit only published is marked `unchanged` in its store, and publishing it again asks *Publish* alone. One that the visit changed still asks for both.

**A downloaded extension** (`tests/settings-shows-what-they-may-open.test.ts`, `tests/import-leaves-the-rest.test.ts`). Without *Members* the user names are left out, and the header `crombolo-members-left-out` and the Created view say for how many pages. The rule itself stays in the file, so the page isn’t open to more people: an import that finds no names keeps those the page has, and a new page is open to nobody. Both ways of importing are tried.
`crombolo extension build` has no person asking and names them all. A media item’s rule holds members’ keys and no names, and is left as it is.

**Operations of `938`:** none is new, and none that goes through does anything else than before, so nothing joins the pairs and sequences.
