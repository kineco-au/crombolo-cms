# 1148 — What is done in one step makes a change with no workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1114, 1147

## Story

As an editor, I want taking a page down, or bringing in a file, not to leave a workspace behind, so that the list of workspaces is the work people are doing and nothing else.

## Context

**Decided by the maintainer, 2026-12-30:** what is done in one step makes a change with no workspace. It isn't in the list of workspaces or the switcher. It is listed with the changes, as waiting or scheduled (`1149`). Storage stays: it is a row of `workspace` that says it is only a change. The words are `1147`'s.

What makes one: *Publish…* and *Unpublish…* on a page in Main (`1118`), an import that names no workspace (`1120`), the time to unpublish (`1117`), a page's times at the upgrade (`1122`), restoring from the recycle bin (`1151`), an undo (`1119`), and a change staged from another site.

## Plan

**What is so today.** One kind exists: a change staged from another site is a workspace that can't be edited until *Open to work in* (`stagedAsCame`, `workspaces.ts` in the data package). That mark also means it needs *Apply changes*, is asked of no workflow and can't be sent for approval. The others need the opposite, so they can't use it.

1. **Kept.** A migration of `0.118.0` adds `change_only` to `workspace`, false to start. `changeOnly` is true for one so marked, and for one staged as it came that isn't linked: a link belongs to a workspace. Rows already staged, and those an older server stages, are read right with nothing rewritten.
2. **Made** by one helper, on the pattern of `throughWorkspace` (`publishing.ts`): open the row, do the work, mark it last. Refused, or with nothing in it, it is discarded. Names may repeat: it is known by its id, and takes no name from a workspace.
3. **Read only** (`scope`, `workspaces.ts`), with a sentence of its own. No colour, members or comments.
4. **Published, scheduled, sent, discarded** by the routes there are. A workflow covers it as it does a workspace; one from another site is as today. A release can hold one, as it can a staged one now. Missed, or with its page gone, it says so and can be discarded.
5. **_Edit in workspace_** makes it a workspace: the mark comes off, it gets a free name (`1114`), and whoever pressed it is a member. It widens *Open to work in* (`workspaces/<key>/editable`). Refused while scheduled, sent or in a release. Emptied after that, it is an empty workspace like any other.
6. **Left out** of the back office's lists, the switcher, *Edit in workspace*'s list, `workspace list` and `--workspace`. `GET workspaces` still answers them, marked `changeOnly`, as an older command line looks names up there. Approvals, *Releases*, the handover when someone leaves, conflicts and the checks before a type or language goes still see them.
7. **Commands,** each with its MCP tool: `changes publish` (`--at`, `--until`, `--accept`, `--without-approval`), `unschedule`, `discard`, `edit`, `send`, `withdraw`. Each takes an id, or a name only one has. For a workspace's change it gives the `workspace` command. `workspace publish <name>` still takes a staged change by name, so `changes stage --into` scripts work on.

**Decided by the maintainer, 2026-12-30:** beside the person who made it and administrators, anyone who may do everything it does may see it and act on it: publish it, give it a time or take that off, discard it, and *Edit in workspace*. For one that covers several items that is the right to each of them, as it stands when they act; for one from another site it is *Apply changes* too; for a restore it is the *Restore* right (`1151`). A workflow is asked as for whoever made it. Anyone else who may open an item it changes is told whose it is, what it does to that item and its time, and not its name. Once it is a workspace, a workspace's rules hold.

**Tests,** the first failing first, on both databases: `change-only.test.ts` (made, refused and empty, stopped partway, each route, *Edit in workspace* and when it is refused, an owner who leaves); a test that goes through every reader of open workspaces and says which leave it out; `changes-cli.test.ts`; `upgrade-from-release.test.ts` with a staged change waiting; the pairs and sequences.

**What may break.** A server of 0.117.0 beside this one shows them as ordinary workspaces and lets their owner edit one that isn't scheduled; what it holds is still published as it stands. Someone who looks for a staged change among the workspaces finds it under changes: the release notes say so.

**Order and size.** L. After `1147` and `1114`'s free name. Before `1117`, `1118`, `1122`, `1149` and step 5 of `1120`.

## Acceptance criteria

- [x] A change with no workspace isn't in the back office's list of workspaces, the switcher, the list under *Edit in workspace*, or `crombolo workspace list`. A test names every place that reads open workspaces, and which kind each is. `open-workspaces-read.test.ts` lists each file that reads them; `changes-act-cli.test.ts` for the command.
- [x] It is published, scheduled, unscheduled, sent for approval and discarded by the rules of a workspace, and can't be edited. `change-only.test.ts`.
- [x] *Edit in workspace* makes it a workspace with the same change in it. While it is scheduled, sent or in a release that is refused, saying what to do first. `change-only.test.ts`, `changes-act-cli.test.ts`.
- [x] Someone who didn't make it, and may do everything it does, publishes, schedules, unschedules, discards and edits it. Someone who may do only part of it can do none of these, and is told only what the page itself says. It is the same from the back office, the API and the command line. `change-only.test.ts`, "who may act on a change with no workspace", by the back office's routes and the remote API; the command line uses the latter.
- [x] A step that is refused, or changes nothing, leaves no change behind. `change-only.test.ts`; one refused, one that throws, one that changes nothing.
- [x] A change staged from another site is one, with *Apply* and *Reject* and the rights it needs today. One that waited through the upgrade from 0.117.0 is listed and applied the same way. `change-only.test.ts`, and `upgrade-from-release.test.ts` for one that waited.
- [x] A change with no workspace whose maker leaves the site is handed over as a workspace is. `change-only.test.ts`.
- [x] `crombolo changes publish`, with `--at`, and `changes unschedule`, `discard`, `edit`, `send` and `withdraw` do each of these, and a name two changes have is refused with their ids. `changes-act-cli.test.ts`, here and on a hosted site.
- [x] The command line of 0.117.0 still publishes a staged change by name with `workspace publish`. By the requests it makes, `GET workspaces` and then a publish by the key found under the name.
- [x] The migration has `release: '0.118.0'`, and is undone wherever the tests rewind one. `upgrade-from-release.test.ts`, `migrations.test.ts`, and each test that rewinds.
- [x] Making, publishing, scheduling and discarding one, and *Edit in workspace*, join the pairs and sequences of `938`, on one site and with the second site of `1049`. `operation-one-step.test.ts` and one seed in four of the sequences. A time, a discard and the refusals are in `change-only.test.ts`, as the pairs hold no times.
- [x] Tested on SQLite and Postgres.
- [x] `docs/workspaces.md`, `docs/changes.md` and `docs/permissions.md` say it. Release notes, with the migration, and `bun run generate`.

## Implementation

The failing test (`tests/change-only.test.ts`) showed that a change staged from another site stood among the workspaces with nothing to tell it apart, kept a new workspace from taking its name, and answered an administrator's *Edit in workspace* with 404.

- **Kept:** migration 182, `AddChangesOnly` (`packages/data/src/schema/changes-only.ts`), adds `workspace.change_only`. `Workspace.changeOnly` is true for one marked, and for one staged as it came that isn't linked. No row is rewritten, so what waited through the upgrade reads right.
- **Made** by `inOneStep` (`packages/server/src/change-only.ts`), which a server has as `inOneStep`. It takes `{ name, owner, description, from }` and the work, answers `{ value, change? }`, and can be one of a caller's transaction (`within`). The mark is written last.
- **Who may act** is `mayAct` (`workspaces.ts`): a member, an administrator, or anyone who may do all it does. The routes, the Management API's header, *Approvals*, *Releases*, waiting changes and previews all ask it. Someone it lets in is `actsFor` and has what its owner has, until it is a workspace.
- **An item's screen** can say what waits for it: `GET touched/{item}` answers `changes`, with whose, what it does to that item (`does`) and its time, and `change` with its name only for whoever may act on it. The screen itself is `1118`'s.
- **Commands** share their work with the `workspace` ones (`publish-command.ts`, `send-command.ts`), and find a change with `changeAmong` (`change-commands.ts`).
- **Readers of open workspaces** are listed in `tests/open-workspaces-read.test.ts`, each with whether it leaves these out.
- **Pairs and sequences:** `tests/operation-one-step.test.ts` does each operation on pages, media and the Library in one step, publishes it as it is or once made a workspace and changed again, has the second site take it, and undoes it. An import is left out, as it opens a workspace of its own until `1120`, and so is an undo in the same step, which leaves nothing. One seed in four publishes its workspaces as such changes.

**Chosen while building:**

- **`changes publish` has no `--until` yet.** The second time is `1117`'s, and a flag that does nothing would be worse than none. `1117` adds it.
- **A step stopped partway** stays as an ordinary workspace of whoever began it, with what it had done. It is never marked, so one that is marked is always whole.
- **It is announced as nothing opened.** No event says a workspace was opened; its publish, schedule and discard are told as before.
- **`GET workspaces` lists the workspaces first,** then the changes the reader may act on, so a command line of 0.117.0 that takes the first of a name takes a workspace.
- **`--workspace` with a change's name** is still allowed for a command that only reads, as `changes stage` leads to `workspace check` and `status`. A write is refused, giving `crombolo changes edit`.
- **A staged change under the name of an open workspace** is still refused, unless it is to have another name, as scripts rely on it.
- **Staged twice is two changes.** One was refused while the first waited, since its name was taken. A name is a workspace's now, so a second `workspace push` or `changes stage` of the same work waits beside the first.
- **It may be renamed,** by whoever made it, as a staged one could be. Sharing, colour and who sees it are a workspace's.
- **Where part of what it holds is gone from Main,** nobody can be said to have the right to that part: whoever made it and administrators act on it.
- **Until `1149` and `1118`,** a staged change is in *Approvals* and *Releases* where it is sent or scheduled, at its own address and on the command line, and in no other list of the back office. The three are of one release.

**What four minutes of sequences found** was there before: the same steps fail the same way with the code from before this story, and none needs a change with no workspace.
