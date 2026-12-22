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

Open, to be asked before building:

1. **Where a conflict shows:** in the workspace's own conflict view, beside its conflicts with Main,
   saying which it is (proposed); or a view of its own.
2. **A linked workspace waiting for approval there:** a push is refused until the request is
   withdrawn or decided (proposed); or it withdraws the request.
3. **One link or several:** a workspace is linked to one workspace on one other site (proposed).
4. **When one end merges:** the other end is told at its next push or pull, keeps its work and is
   no longer linked (proposed). Whether the merged change then reaches this site's Main by
   `workspace pull --from`, and what becomes of the workspace here, is to be settled with it.
5. **In the back office:** the workspace says what it is linked to and whether either side is
   ahead. Needs a design board.

## Acceptance criteria

- [ ] A push or a pull of a workspace records, on both sites, the other site and the workspace's
      key there. A migration, naming the release it ships in and undone in every test rewind.
- [ ] `crombolo workspace push <name>` on a linked workspace updates the linked workspace there
      with what changed here since they last agreed, three ways against what was edited there
      since. It never merges into Main.
- [ ] `crombolo workspace pull <name>` on a linked workspace brings what changed there since into
      the workspace here, three ways.
- [ ] Both work when the workspace on the other site has been opened to work in.
- [ ] What both sides changed alike is no conflict. What they changed differently is one, per
      decision 1, settled on the side it arrived at.
- [ ] `crombolo workspace list` and `status` say what a workspace is linked to and whether either
      side has changes the other lacks, with `-o json`.
- [ ] Once either end is merged or discarded the link ends, and a push or pull after that says so
      plainly. It is never skipped as held.
- [ ] Rights are those of staging today: who may stage changes there, and a member of that
      workspace (story `658`).
- [ ] It works against a site whose Main is merge-only.
- [ ] Through the remote protocol, behind a capability a remote advertises, so a client can tell
      whether a remote supports it before it sends anything.
- [ ] Media a push carries is held with the linked workspace as a staged change's is (story `659`).
- [ ] Tests on SQLite and Postgres between two real sites: several trips each way, edits on both
      sides between them, a conflict, a merge at either end, a discard at either end.
- [ ] `docs/workspaces.md`, `docs/changes.md`, `docs/remote-protocol.md`, the CLI reference and the
      release notes, with the migration.
