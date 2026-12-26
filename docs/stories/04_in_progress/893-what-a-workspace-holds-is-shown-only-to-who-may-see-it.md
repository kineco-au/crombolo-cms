# 893 — What a workspace holds is shown only to who may see it

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 890

## Story

As someone working in a workspace, I want what I have not published to be seen, and put live, only by those I work with there, so that nothing of it is
out before it is ready.

## Context

Found while building `890`, 2026-12-26.

1. Someone not in a workspace can read the version it holds of a page Main has, given the version's number, and restore it in Main, which puts it live. They
   need only be allowed to read and restore that page, and the numbers follow one another. Shown by a test.
2. *Changes* gives every member all that is in the workspace, values included, also of what is outside their start folders. Someone looking round who is not a
   member is spared the pages they may not read, but not media or Library items. By reading.

**For 0.116.0:** the maintainer asked for every bug found to be fixed in it. Chosen while building, to be named when the release is reported: a member
still sees the name of what they may not open, and what was done to it, as a refused publish names it already, but none of its values.

## Acceptance criteria

- [x] A test shows each first.
- [x] A version a workspace saved, of a page, a Library item or media, is *not found* for anyone who may not use that workspace: to read, compare, restore,
      keep or delete, in the back office's API, the remote protocol and the command line. Its approvers read it, as now.
- [x] A list of versions gives none of another workspace's to who may not use it, nor their number.
- [x] Once published, what it became in Main is read as any version of the page is.
- [x] *Changes*, its comparisons and `crombolo workspace changes` give no values of an item the person may not open there.
- [x] Someone looking round is not given media or Library items they may not open, as with pages.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.

## Implementation

- **Versions, in one place:** `#mayReadEvent` (`DocumentRepository`) let Main read every workspace's versions. It now gives Main its own
  only. Reading, comparing, the rollback preview and plan, restoring, and keeping (`setPreventCleanup`, which asks it now) go through it, for
  pages, Library items and media, whoever calls: the Management API, the history routes, the remote protocol, the command line, MCP
  and a site's own code.
- **In the workspace:** `GetDocumentVersionById` and `GetElementVersionById` joined `WORKSPACE_OPERATIONS`, so its members and approvers
  read one there. `authorize` finds a version's item in the workspace a request is answered in (`versionDocument`).
- **No clean-up needed:** a workspace's versions are deleted as it is published or discarded; what a publish writes is Main's.
- **Changes:** `readsOf` (`workspaces.ts`) judges every kind of item, where the workspace has it. `toMember` takes out the values of what a
  member may not open from every answer that gives them: `diff`, `conflicts`, `publish` read or refused, and a conflict settled.
  `changes/diff` and `changes/update` are refused for one.
- **On screen:** *Changes* and *Publish* say `You may not see "<name>".` where the values were, with nothing to compare or choose.

**Looked at, and held already:** lists of versions; deleting a version (Main only); the audit log and Inbox, which name an item and give no
value; undoing a publish, moving changes between sites and page changes, which read Main's versions; exports, which hold none.

**Choices:**

- An administrator who is not in a workspace doesn't read its versions by number, but is given all of its *Changes*.
- An approver is given all of *Changes*, outside their start folders too, as they decide on it. So is a member who is one.
- Someone looking round must be able to open an item both in the workspace and in Main.
- A workspace's files are given to every member as before: they are in no start folder.
- *Update from Main* also needs the item's *Read* permission, as its answer gives the values.

**Not covered:**

- Settling a page's conflict (`POST /{key}/conflicts`) asks only that someone works in the workspace, not that they may change the page.
- Two workspaces' conflicting values, in a release or beside one scheduled, are shown to whoever may open the workspaces.
- `crombolo workspace` commands that take a whole workspace to another site carry all of it, for who may take changes.

**Tests:** `tests/workspace-kept-in.test.ts`.
