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

- [ ] A test shows each first.
- [ ] A version a workspace saved, of a page, a Library item or media, is *not found* for anyone who may not use that workspace: to read, compare, restore,
      keep or delete, in the back office's API, the remote protocol and the command line. Its approvers read it, as now.
- [ ] A list of versions gives none of another workspace's to who may not use it, nor their number.
- [ ] Once published, what it became in Main is read as any version of the page is.
- [ ] *Changes*, its comparisons and `crombolo workspace changes` give no values of an item the person may not open there.
- [ ] Someone looking round is not given media or Library items they may not open, as with pages.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.
