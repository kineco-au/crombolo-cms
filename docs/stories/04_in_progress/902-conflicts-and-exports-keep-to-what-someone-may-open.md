# 902 — Conflicts and exports of a workspace keep to what someone may open

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 893

## Story

As an administrator who limits people to part of the site, I want settling a conflict and taking a workspace away to keep to it, so that a workspace is no way past it.

## Context

Found by reading while building `893`, 2026-12-26; none is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. Settling a page's conflict (`POST …/{key}/conflicts`) asks only that the person works in the workspace, not that they may change that page.
2. A conflict between two workspaces, in a release or beside a scheduled one, shows both values to anyone who may open the workspaces, wherever the item is.
3. The remote protocol's export of a workspace gives all of it to a member who may take changes.

## Acceptance criteria

- [x] A test shows each first, or the story says why it isn't one.
- [x] Settling a conflict, of a page, media, a Library item, a blueprint or a file, needs what changing it there needs, in its language too (`887`), here and with `--profile`.
- [x] A conflict between workspaces names what the person may not open, and gives none of its values, as `893` does in *Changes*.
- [x] A workspace is exported by who may open all of it. Anyone else is refused before anything is sent, as `content export --all` is (`863`), and told why; so is a push, a pull or a link
      that carries one.
- [x] What a linked site or a script does today with an administrator's sign-in or a token that may open everything is unchanged.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.

## Implementation

All three were faults, each shown by a test before it was fixed (`tests/workspace-kept-to.test.ts`).

- **Settling** (`mayNotChange`, `settleRefused`, `packages/server/src/workspaces.ts`) asks for the item where the workspace has it
  and where Main does, then the field's language, shared fields, other languages' words in shared blocks, and a page's
  property permission. The page begins again from Main's latest whichever field is answered, so its other conflicts are settled as
  the workspace has them: every one of them is asked for. The command line, here and with `--profile`, sends the same request.
  Files already asked (`fileRefusals`). With a copy on another site only the fields answered are settled, so only those are asked for.
- **Between two workspaces** the same check now covers a value written into one, and `hiddenIn` leaves out the values of an item not
  to be opened in either (`releases.ts`, `workspace-go-live.ts`). The screens and commands say *You may not see "<name>".*
- **Taking one away:** `closedIn` lists what a workspace holds that someone may not open, in it or in Main: changed, made, waiting or
  scheduled, and tables' rows with people's details they may not see. The export route asks before anything is read, on the remote
  protocol and the Management API. So do a push into a linked workspace, as its answer carries what both ends hold,
  `GET /{key}/link?agreed=true`, and sending a staged workspace back, which were not in the story and gave the same.
- `workspace diff --to` and `workspace push` said only the number of the answer; they say why.
