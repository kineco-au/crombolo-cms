# 863 — Finding and showing content keeps to a person's start folders

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** —

## Story

As whoever gives people start folders, I want the command line to show them only what the back office does, so that a start folder
means the same in both.

## Context

Found while building `831`, which made the commands that change content keep to start folders. In a site's own folder, `content
find` still searches as the operator, over everything (`OPERATOR_SCOPE`, `packages/cli/src/commands/content/find.ts`), and
`--references` names pages that a person may not see. `content show` itself has kept to start folders since `831`: a page outside
them is *not found*. On a hosted site `content find` keeps to them.

**How:** `content find` is given the signed-in person's scope (`contentQueryScope`), as the back office's search is, and the
Library's equivalent.

Someone with the site's folder can read its database anyway. This is about one answer everywhere, not a barrier.

## Acceptance criteria

- [ ] Signed in, in a site's own folder, `content find` leaves out what is outside the person's start folders or that they may not
      read, and doesn't count it. `--under` and `--parent` there are *not found*.
- [ ] `content show --references` counts what the person may not open without naming it, *and 2 you may not open*, here
      and with `--profile`, with the count in `-o json`.
- [ ] The Library the same.
- [ ] With nobody signed in, the command line reaches everything, as now.
- [ ] A test compares each with the same command on a hosted site. No new command.
- [ ] The release notes say so under *Upgrading*.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
