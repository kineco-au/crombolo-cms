# 914 — An access rule names only groups and members that exist

**Epic:** D — Members and identity · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 906

## Story

As someone protecting a page, I want to be told when a group I name doesn't exist, so that I don't publish a page nobody can open.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite and `mainWorkspaceOnly: true`. The maintainer asked for every bug found to be fixed in 0.116.0.

A rule for a page sent with a member group that does not exist answers 201, is read back with no groups and no members, and is published. A rule sent with no groups at all is refused.

## Acceptance criteria

- [x] A test shows it first, for a group and for a member, one wrong among several, in Main and in a workspace, for making a rule and changing one.
- [x] A group or member that does not exist is refused by name, and nothing is saved. The same for a media folder's or item's rule.
- [x] A member group deleted after a rule named it does what it does today, or the story says what changed: never a page open to more people than before.
- [x] The commands that set a rule, here and with `--profile`, answer the same. No new command.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **Where it was:** the Management API's `public-access` routes, and the Permissions dialog's `media-access` route, which had the same fault and took a member's key that names nobody. `content access set` and `media access set`, here and with `--profile`, already refused.
- **A page:** the port's `named` (`packages/server/src/adapters/public-access.ts`) gives a rule's names as the groups and logins have them, whatever the casing, and those that name none. The route refuses those, 400, in the words of `absentFromRule`, before the write.
- **Media:** `saveMediaAccess` asks the same in `ruleNamed`. The dialog sends the whole rule back, so a group or member the rule, or the folder above's, already names is kept though it was deleted since; otherwise such a rule could not be changed.
- **Where another site holds the members** that site is asked. Its groups are kept for a minute, so a name not among them is looked for again before it is refused; where it doesn't answer, 503 and nothing is saved.
- **A group deleted later** changes nothing: the rule keeps its name and lets nobody in, tested for a page and a folder.
- **A change, a bundle or an import** still brings a rule for a group the site lacks, and says so before it is applied, as 494 has it: the group may be added after.
- Tests: `tests/access-rule-names.test.ts`, and `tests/members-elsewhere.test.ts` for a site whose members are held elsewhere.
