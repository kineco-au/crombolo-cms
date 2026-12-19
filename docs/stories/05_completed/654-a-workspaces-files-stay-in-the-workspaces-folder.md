# 654 — A workspace's files stay in the workspace's folder

**Epic:** I — Hardening · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As the owner of a site, I want a file kept in a workspace to be written only under that workspace's own folder, so that working in a workspace never changes Main's files, or any other, without a merge.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-02.

A file made in a workspace takes its folder from the request as sent: `parentPathOf` (`file-systems.ts:86`) and `create` (`workspace-file-port.ts:161`) check the name but not the parent path, and `WorkspaceFileRepository.write` stores any key. When the workspace's pages are drawn, `rendererFor` writes each key with `join(src, ...key.split('/'))` (`workspace-views.ts:123`), and `definition-tree.ts:150-170` writes `schema/` and `components/` keys the same way on a build. Story 481 holds the merge's plan and apply to plain paths (`workspace-schema.ts:837, 982`), but not these writers.

A parent of `/../../<site>/components/actions` lands a file in Main's live folder: its templates, `components/actions/` (past the Main-only rule of story 645, whose test is a prefix), `site/` and `crombolo.config.ts`, with no merge and no record. It needs the Code area through the file routes; through story 653's route it needs only Content, which is why this is `must`.

## Acceptance criteria

- [x] Every way a file's key enters a workspace refuses one that is not a plain place under its area: the file routes' parent path and folder routes, `files/resolve`, and the repository's `write` and `rebase` as the last line.
- [x] The writers (`rendererFor`, the definition tree) refuse a resolved target outside their own folder, covering keys already stored.
- [x] A workspace already holding such a key says so and can have it removed, rather than failing every render.
- [x] Tests that fail before the fix: a partial view made with a `../` parent is refused; a stored bad key is not written outside the workspace's tree; the Main-only test for actions is not dodged by `x/../actions`.
- [x] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [x] `docs/release-notes.md` carries it under `### Security`.

## Where it is

Built 2026-12-19, with story 653.

- **Where a key enters:** `WorkspaceFileRepository.write` and `rebase` throw on a key that is not
  one place (`isPlainKey`, exported from `@crombolo/data`), unless the write removes it. The
  workspace file port refuses one as `InvalidName` (400) on create and rename and `NotFound` on
  update. A workspace's folder routes already answer `ReadOnly`. `files/resolve` is story 653's.
- **The writers:** `rendererFor` writes a key only through `insideTree`, which refuses one that is
  not one place or resolves outside the tree; the definition tree skips such a key.
- **A key stored before this:** it is not written and does not fail the render. The merge already
  names it ("is not written as one place inside the site, so it is not merged. Discard it from the
  workspace"), and removing it is always allowed, by the file routes or by discarding the
  workspace.
- Tests: `tests/workspace-file-places.test.ts`, "story 654", four tests: a `../`, `x/../actions`
  and `a//b` parent refused; the repository refusing and still removing; a stored bad key not
  written outside the tree and named by the merge; `insideTree`. All fail on the code before the fix.
