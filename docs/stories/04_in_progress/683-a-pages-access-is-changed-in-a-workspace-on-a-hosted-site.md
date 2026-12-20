# 683 — A page's access is changed in a workspace on a hosted site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** 669

## Story

As someone managing a hosted site from the command line, I want to change who may see a page a
workflow covers, so that I am not sent to the back office for it.

## Context

Story `669` refuses a covered page's change in Main and gave `crombolo content access set|clear`
`--workspace`. The remote access route (`remote-members.ts`) uses only Main's operations, so with
`--profile` the flag is refused: "--workspace is for this site, not a hosted one."

## Acceptance criteria

- [x] The remote access routes take the `Crombolo-Workspace` header, as the content routes do, and
      read and write the rule in that workspace.
- [x] `crombolo content access set|clear --workspace <name> --profile <site>` works, opening the
      workspace if there is none; the usage error goes.
- [x] Tests on both databases; `docs/remote-protocol.md`; release notes.

## Implementation notes

- **The routes.** `createMemberRoutes` (`remote-members.ts`) takes `inWorkspace`, which
  `remote.ts` answers from the `Crombolo-Workspace` header (`pageWorkspace`): the workspace's
  own document operations (`documentsIn`), a refusal, or none for Main. A read gives
  `pageAccess` those operations, so the rule is read as it stands in the workspace; a write
  sets or clears it there. Refusals: 400 `not-enabled` (workspaces off), 404
  `no-such-workspace` (a key naming none the person may use, as someone else's is not
  revealed), 409 `conflict` for one merged, or, for a write, one waiting for approval or
  holding a staged change. Without the header, or with `main`, the routes are Main's, where
  story 669's gate refuses a covered page.
- **Discovery** says `public-access-workspaces` where the routes take the header.
- **The command line.** `withMembers` no longer refuses `--workspace` with `--profile`;
  `hostedMembers` finds the open workspace by key or name (`GET workspaces`), or opens one
  under that name (`POST workspaces`), and sends its key in the header on each access call.
  A site without `public-access-workspaces` is refused, saying it needs a newer crombolo.
- **Tests:** `tests/page-access-hosted-workspace.test.ts` (a hosted site whose pages a
  workflow covers: Main refuses, `--workspace` opens the workspace and the rule lands there,
  the same name reuses it, a key used to clear; a key naming none is not found, the route's
  404; a site from before), and `tests/remote.test.ts`'s discovery list.
- **`cli-spec.test.ts`'s ENOENT.** Nothing in the suite writes `docs/cli`: a watcher on the
  host saw `clispec.json`'s inode unchanged through a whole run. The cause is outside it: git
  on the host (a checkout, merge or stash in this checkout while a run goes on) writes the
  file by removing it and writing it again, and through the bind mount the container finds
  the name gone or the file part-written. A probe in the container reading the file while
  the host ran `git checkout` of it 40 times missed it 5,406 times in 54,916 reads. The test
  now reads each spec file once the same text is there twice running, waiting up to 5 s
  (`checkedOut`); what it compares is unchanged. Under a loop removing and rewriting the
  file every 30 ms, 300 runs passed, where before 3 or 4 in 400 failed.

### Decisions taken (maintainer away)

1. `--workspace` on a hosted site opens a workspace for a name no listed workspace has, and
   refuses a key-shaped value or a name a listed one that is not open has, as here (669).
2. Only `content access set` and `clear` take `--workspace`, as the story names; `show`
   stays Main's.
3. A new discovery capability, `public-access-workspaces`, so an older site, which would
   ignore the header and write Main, is refused before anything is sent.

