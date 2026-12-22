# 730 — A workspace is linked to its copy on another site, and a push or pull updates it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 729

## Story

As a developer working in a workspace on my own site while a team edits the same work on a shared
site, I want each push and pull to update the one workspace on the other side, so that the work
goes back and forth for days as one piece and merges once.

## Context

Asked for by another session, 2026-12-22. Read against the code the same day:

- **Each trip makes a new workspace.** A push stages into a new workspace there every time; a pull
  of a workspace stages into a new one here. `into` is taken only for a staged workspace that is
  still locked (stories `457`, `658`), and once one is opened to work in nothing more is staged
  into it.
- **A second push is not an update.** A workspace's change carries the workspace's key. Before it
  merges there, a second push stages a second workspace beside the first. After it merges there,
  the site holds that key (`ChangeRepository.held`), so a later push is skipped as held, even when
  the workspace here has gained work since.
- **The nearest thing** is `crombolo changes stage --source --into` (story `399`): staging again
  from one source replaces the workspace it staged before. It replaces, where this must merge, and
  it is for site bundles.

What is new is a merge between two workspaces. Today a workspace's file has a base and a text, and
a page's field a base and a value, measured against its own site's Main. A link needs a second
base for each item: what the two sides last agreed.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **A conflict shows in the workspace's own conflict view,** beside its conflicts with Main,
   named for the other site, and is settled on the side it arrived at.
2. **A push to a linked workspace waiting for approval there is refused** until the request is
   withdrawn or decided. The refusal names who sent it. Only the sender may withdraw a request
   (story `664`), so when the one pushing sent it, the refusal gives the existing command with the
   push's profile, `crombolo workspace withdraw <name> --profile <site> --env <id>`; when someone
   else did, it says the push is taken once they withdraw it or it is decided. No new command.
3. **One link:** a workspace is linked to one workspace on one other site. Once linked, `push` and
   `pull` find it by the link, so `--to` and `--from` are optional for that workspace, and either
   end may be renamed without breaking it. `--to` and `--from` still name a site by its profile, as
   `--profile` does; there is no flag naming the workspace there. Changed 2026-12-22, by the
   maintainer ("Let it push to another site"): `push --to` naming another site sends it a separate,
   unlinked copy and keeps the link; `pull --from` naming another stays refused.
4. **When one end merges or is discarded,** the other end is told at its next push or pull, keeps
   its work, and is no longer linked; `workspace pull --from` brings the merged change into this
   site's Main (story `731`).
5. **The back office shows the link, read only:** "Linked to" in the workspace's facts, with how
   many changes each side has that the other lacks, or "Up to date". Push and pull stay on the
   command line.

## Design

"A linked workspace says where its other half is", on the board "Story 645: server actions in the
back office" (https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q), approved 2026-12-22.

## Acceptance criteria

- [x] A push or a pull of a workspace records, on both sites, the other site and the workspace's
      key there. A migration, naming the release it ships in and undone in every test rewind.
- [x] `crombolo workspace push <name>` on a linked workspace updates the linked workspace there
      with what changed here since they last agreed, three ways against what was edited there
      since. It never merges into Main.
- [x] `crombolo workspace pull <name>` on a linked workspace brings what changed there since into
      the workspace here, three ways.
- [x] Both work when the workspace on the other site has been opened to work in.
- [x] What both sides changed alike is no conflict. What they changed differently is one, shown in
      the workspace's conflict view named for the other site, settled on the side it arrived at.
- [x] A push to a linked workspace waiting for approval there is refused and nothing is sent: sent by
      the one pushing, it names `crombolo workspace withdraw <name> --profile <site> --env <id>`;
      sent by someone else, it names them. With `-o json`, a conflict carrying who sent it and the
      command. A test of each.
- [x] A linked workspace's `push` and `pull` need no `--to` or `--from`, going to its link; given
      another site, `pull` is refused, naming the link, and `push` sends that site an unlinked copy,
      saying so, with the link and what the two agreed as they were. A rename at either end keeps the link.
- [x] The workspace's page in the back office shows "Linked to", as designed.
- [x] `crombolo workspace list` and `status` say what a workspace is linked to and whether either
      side has changes the other lacks, with `-o json`.
- [x] Once either end is merged or discarded the link ends, and a push or pull after that says so
      plainly. It is never skipped as held.
- [x] Rights are those of staging today: who may stage changes there, and a member of that
      workspace (story `658`).
- [x] It works against a site whose Main is merge-only.
- [x] Through the remote protocol, behind a capability a remote advertises, so a client can tell
      whether a remote supports it before it sends anything.
- [x] Media a push carries is held with the linked workspace as a staged change's is (story `659`).
- [ ] Tests on SQLite and Postgres between two real sites: several trips each way, edits on both
      sides between them, a conflict, a merge at either end, a discard at either end.
- [x] `docs/workspaces.md`, `docs/changes.md`, `docs/remote-protocol.md`, the CLI reference and the
      release notes, with the migration.

## Implementation

- **The link** is a `linked_workspace` row at each end (migration 157, `AddLinkedWorkspaces`,
  release 0.108.0, `packages/data/src/schema/linked-workspaces.ts`;
  `LinkedWorkspaceRepository`): the other site and the workspace's key there, a count of their
  exchanges, what the two last agreed, what is unsettled, and how much the other end had that this
  one lacked. `closeMerged` and `discard` mark it `ended`, kept until the other end is told.
- **The merge** is `packages/server/src/linked-state.ts`: each end's changes as a state, files by
  path and pages by field, compared three ways from what was agreed. It reuses `sameValue`, a
  merge's blocks by language (`mergedField`, taken out of `planPage`) and its files by line or as a
  type (`merged` in `workspace-schema.ts`, which refuses a type whose two sides would come out
  differently). What it takes is staged by the staging there is (`stage` in `change-transfer.ts`,
  with `linked`), so types, extensions, rights, media and Main's conflicts are as for any change.
  Only what is seen to have landed is agreed. `linked-workspaces.ts` reads, sends, receives, records
  and settles.
- **Never held.** A linked workspace's staged change is marked `linked`: its merge records neither
  the change's key nor its includes, and is a change under the workspace's own key.
- **The protocol.** `PUT changes` takes `link`, behind `workspace-links`; `GET`, `PUT` and `DELETE
  workspaces/{key}/link` and `GET workspaces/linked/ended` are the workspace routes'. An exchange
  one end missed is caught up with by its count at the next.
- **The command line.** `packages/cli/src/support/linked-workspaces.ts`, with `push`, `pull`,
  `list`, `status`, `conflicts` and `resolve`. The other site is found by the profile whose address
  or folder the link names.
- **The back office.** A fourth fact, "Linked to"; a line for its conflicts with *Settle*; and those
  conflicts in the merge view, each kept from one side.

**Decisions of the build.**
- "To bring in" in the back office is as the last push or pull left it: a site has no sign-in to
  the other to ask with. `workspace list` and `status` ask the other end, by the person's profile,
  and say "at the last push or pull" where they could not.
- **Another site** is told by its address and environment, or by its name where the link has no
  address. A push there is story 729's own (`changes` with no `link`), from the plain export, which
  has this workspace's text of anything unsettled and reads nothing of the link. A `--to-env` that
  is not the link's needs `--to` beside it.
- An older site takes a first push as story 729 does, unlinked, and the command says so.
- A workspace there that is already linked to another is pulled as an unlinked copy, saying so.
- A site in a folder gives a hosted one its name, never its path.
- A workspace here that has taken a pull holds a staged change, so merging it needs *Apply
  changes*, as one pulled does today.
- Without `--yes`, a link found ended is only said; with it, both ends drop it. Either way it is a
  refusal (8), since nothing was sent.
- A push now carries where a page Main holds was moved to. A reorder, and a schedule set in the
  workspace, are still not carried by any push.

**Words a person sees.** Back office: "Linked to", "Spring on staging.example", "2 to send, 1 to
bring in", "Up to date", "1 conflict with staging.example", "Settle", "changed here and on
staging.example: choose which to keep", "On staging.example", "Keep staging.example's", "Settled:
kept staging.example's.", "Deleted", "Not deleted", "Published", "Not published". A refused merge:
"… was changed in both the workspace and its copy on staging.example." Command line:
`"Spring" is linked to no other site yet.`, `linked to "Spring" on …`, `not linked: … needs a newer
crombolo`, `not linked: "Spring" there is linked to …`, `"Spring" is linked to "Spring" on …, so it is
pulled from there and nowhere else.`, `not linked: this is a second site, and "Spring" stays linked to
"Spring" on …`, `"Spring" is linked to "Spring" on …, in production, not staging.`, `"Spring" was merged
here. Nothing was sent.`, `… which no profile here names.`, `Nothing to send: …`, `Nothing to
bring: …`, `would update "Spring" there`, `sent: "Spring" there is updated`, `1 there to bring in: …`,
`1 there still to settle, which are not brought`, `"Spring" is waiting for approval on …, sent by you.
Nothing was sent.`, `"Spring" was merged on …, so "Spring" is no longer linked to it. Nothing was
sent.`, `"Spring" was discarded here, so it is no longer linked to …`.

**Tests.** `tests/linked-workspaces.test.ts` (two running sites: trips each way, conflicts in a page,
a file and a type, pages made, moved, deleted and undone, media, Main's own conflicts, locked and
merge-only, a merge and a discard at an end, approval, rights, a missed answer, the check, the
migration), `tests/linked-workspaces-cli.test.ts` (three sites in folders, each command its own
process), `tests/workspace-backoffice.test.ts`, `tests/remote.test.ts`, and
`tests/integration/workspace-cli.integration.ts` (a hosted site over HTTP).
`tests/browser/workspace-linked.browser.ts` is written, type-checked and linted, and has not been
run: the browser suite runs in CI. Ran on SQLite: the full suite (8,133 pass, 30 skipped, one
failure, `cli-spec.test.ts` unable to open `docs/cli/clispec.json` in its container, which passed run
again alone), and `first-boot` and `workspace-cli` of the integration suite. A push to another
site, added after: the story's own files and five beside them, 64 pass. Not run: Postgres.
