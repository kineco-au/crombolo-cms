# 700 — An unattended import lands in a merge-only Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.106
**Depends on:** 695

## Story

As whoever runs a site's deploys from CI, I want an import nothing covers to land in Main even
when Main takes changes only by a merge, so that a deploy nobody watches does not sit in a
workspace waiting for an owner who will never look.

## Context

Under `CROMBOLO_MAIN_MERGE_ONLY` (the merge-only setting, after 670), 695 stages every import into
a workspace. One that a workflow covers is sent for approval; one nothing covers is left for its
owner to merge. A CI deploy (`crombolo site import|apply` with an unattended credential, or code
calling `contentImport` from `@crombolo/cli`) has no owner watching, so it never lands. And the CLI's
stager (`localStager`) is not exported, so a caller in code cannot stage at all without reaching
into `@crombolo/server`.

Asked for by another session, decided with the maintainer on 2026-12-20:

1. **The import's rights.** Merging needs what staging it needed (695 decision 4): "Apply changes",
   plus "Install code on this site" where the import carries code. No administrator needed.
2. **Local, code and remote.** `--merge` on `crombolo site import` and `site apply`, local and
   `--profile` (`merge: true` on the remote's bundles route); `merge: true` in code. The Changes
   dashboard is unchanged: a person there merges the workspace by hand.
3. **Off merge-only, nothing different.** Without the setting `--merge` is taken and ignored: an
   uncovered import writes to Main as today, a covered one is staged and sent as today.

## Acceptance criteria

- [ ] Under merge-only, `--merge` stages the import as 695 does, then, when nothing in the workspace
      is covered, merges it at once as the importer, with its `--choice` answers (696) recorded on
      the change. When anything is covered it is sent for approval exactly as without `--merge`.
- [ ] The merge is refused, and the workspace left as without `--merge`, to anyone without the
      import's rights; the answer says why.
- [ ] The result says what happened: `merged: { changeId }`, or `request` (sent), or `notSent`
      (left), on the CLI's `-o json`, `contentImport`'s result and the remote's answer.
- [ ] `@crombolo/cli` exports a stager for code, `importStager(config, { workspace?, owner?,
      editable?, choices?, merge? })` returning `{ stage, close }`, to pass as `contentImport`'s
      `stage`; `api:snapshot` updated.
- [ ] Without merge-only, `--merge` changes nothing.
- [ ] Tests on both databases: an uncovered import under merge-only merged with its choices on the
      change; a covered one sent; one refused for want of rights; `--merge` without merge-only as
      today; the remote route; the exported stager from code.
- [ ] `docs/workflows.md` and `docs/workspaces.md` (where 695's imports are described),
      `docs/content-transfer.md`, `docs/remote-protocol.md`; `cli:spec`; a release-notes bullet.
