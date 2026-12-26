# 905 — The last lists that name what someone may not open

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 893, 894

## Story

As an administrator who limits people to part of the site, I want no list or refusal to name what is outside it, so that a limit holds wherever they look.

## Context

Found by reading while building `894`, 2026-12-26; none is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. `GET relation/type/{id}` names both ends of every relation to anyone with *Content*.
2. `crombolo users groups access show` names every page a group has a rule on.
3. Form entries name the pages they were sent from.
4. "Used by" can name a page made in a workspace the person is not in, where it is within their start folders.
5. What refuses a discard, an undo or a move in a workspace (*content types it made are used by…*) names pages without asking who is told.
6. `crombolo media folder new` says that a path outside the start folder is a file, or that two items share its name.

## Acceptance criteria

- [ ] A test shows each first, or the story says why it isn't one.
- [ ] Each names only what the person may open, and counts the rest without a name, as `894` does.
- [ ] Nothing is refused, deleted or allowed differently: only what is named changes.
- [ ] The same here and with `--profile`, in Main and in a workspace.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.
