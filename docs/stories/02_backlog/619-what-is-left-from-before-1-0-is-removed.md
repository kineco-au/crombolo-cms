# 619 — What is left from before 1.0 is removed

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 650, 663, 669, 675

## Story

As the maintainer, I want names, commands and columns kept only for older releases gone before 1.0,
so that I do not have to look after them for the whole of 1.x.

## Context

After 1.0 nothing can be dropped from the database until 2.0, and an export only as story `618`
allows. Found 2026-12-16, not a full list:

- **Deprecated exports** in `packages/crombolo/src/index.ts`, moved to `./host` and `./bundle`.
- **Old command names** still taken as aliases: `schema:check`, `export`, `new`, `purge` and `sync`,
  and `forms:workflow:add`, `remove` and `update`.
- **A password as an argument** to `crombolo admin reset-password`, deprecated for `--stdin`.
- **The `App_Plugins` warning** (`extensions-notice.ts`), which `docs/bundles.md` says goes at 1.0.
- **The exception in `docs/content-transfer.md`** letting a table be renamed in an expand, which it
  says comes off at 1.0.
- **Columns and tables no longer read.** Not listed yet: the first step finds them.
- **Help for old layouts** (`old-layout.ts`, `crombolo upgrade definitions`).

## Decisions to make before starting

1. **The oldest release that upgrades straight to 1.0.** It settles how much help for old layouts
   stays. Recommended: 0.102, with older sites told to go to the last 0.x first.
2. **Which columns go,** once the list is made.

## Plan

1. **The list first:** every deprecated name, alias, flag and setting, and every table and column
   nothing reads, each with what took its place. The maintainer agrees it.
2. **Ship the removals in a 0.x release, not in 1.0.** Any release before 1.0 may remove things, and
   1.0 then declares its migrations `compatible`, so a cluster can take it one node at a time.
3. **Each removal answers with what to use instead** where somebody can still ask for it: a command,
   a flag, a setting.

## Acceptance criteria

- [ ] Approvals per page are gone (story `669`): the old path is removed, and the upgrade is refused while a per-page request is still open, naming it.
- [ ] `--accept open-comments` (story `675`) is refused, saying a merge closes open threads.
- [ ] No export is marked `@deprecated`, and no command has a deprecated alias.
- [ ] A removed command, flag or setting is refused naming its replacement.
- [ ] The permission to merge, `Crombolo.Workspace.Merge`, deprecated by story `650`, is gone: a
      migration takes it out of every group, and a group, import or extension naming it is refused,
      saying a workspace is merged by whoever could make its changes.
- [ ] The area and permission names story `663` retired (`content`, `structure`, `components`,
      `workflow`, `remote:apply-structure`, `content:*`, `form-entries:view` and their aliases) are
      refused wherever they arrive, naming the new one.
- [ ] Every table and column in the database is read by something, or listed with why it stays.
- [ ] A site on the release before upgrades with nothing lost, on SQLite and Postgres.
- [ ] The migration goes in every test rewind.
- [ ] No doc says something goes "at 1.0" that has not gone.
- [ ] The release notes list each removal and what to do, and the CLI reference is made again.
