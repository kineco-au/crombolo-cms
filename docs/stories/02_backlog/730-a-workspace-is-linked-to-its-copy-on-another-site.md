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
   `--profile` does; there is no flag naming the workspace there.
4. **When one end merges or is discarded,** the other end is told at its next push or pull, keeps
   its work, and is no longer linked; `workspace pull --from` brings the merged change into this
   site's Main (story `731`).
5. **The back office shows the link, read only:** "Linked to" in the workspace's facts, with how
   many changes each side has that the other lacks, or "Up to date". Push and pull stay on the
   command line.

## Design

"A linked workspace says where its other half is", on the board "Story 645: server actions in the
back office" (https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q), to be approved before building.

## Acceptance criteria

- [ ] A push or a pull of a workspace records, on both sites, the other site and the workspace's
      key there. A migration, naming the release it ships in and undone in every test rewind.
- [ ] `crombolo workspace push <name>` on a linked workspace updates the linked workspace there
      with what changed here since they last agreed, three ways against what was edited there
      since. It never merges into Main.
- [ ] `crombolo workspace pull <name>` on a linked workspace brings what changed there since into
      the workspace here, three ways.
- [ ] Both work when the workspace on the other site has been opened to work in.
- [ ] What both sides changed alike is no conflict. What they changed differently is one, shown in
      the workspace's conflict view named for the other site, settled on the side it arrived at.
- [ ] A push to a linked workspace waiting for approval there is refused and nothing is sent: sent by
      the one pushing, it names `crombolo workspace withdraw <name> --profile <site> --env <id>`;
      sent by someone else, it names them. With `-o json`, a conflict carrying who sent it and the
      command. A test of each.
- [ ] A linked workspace's `push` and `pull` need no `--to` or `--from`, going to its link; given
      one naming another site, it is refused, naming the link. A rename at either end keeps the link.
- [ ] The workspace's page in the back office shows "Linked to", as designed.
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
