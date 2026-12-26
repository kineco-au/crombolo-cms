# 914 — An access rule names only groups and members that exist

**Epic:** D — Members and identity · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 906

## Story

As someone protecting a page, I want to be told when a group I name doesn't exist, so that I don't publish a page nobody can open.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite and `mainWorkspaceOnly: true`. The maintainer asked for every bug found to be fixed in 0.116.0.

A rule for a page sent with a member group that does not exist answers 201, is read back with no groups and no members, and is published. A rule sent with no groups at all is refused.

## Acceptance criteria

- [ ] A test shows it first, for a group and for a member, one wrong among several, in Main and in a workspace, for making a rule and changing one.
- [ ] A group or member that does not exist is refused by name, and nothing is saved. The same for a media folder's or item's rule.
- [ ] A member group deleted after a rule named it does what it does today, or the story says what changed: never a page open to more people than before.
- [ ] The commands that set a rule, here and with `--profile`, answer the same. No new command.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
