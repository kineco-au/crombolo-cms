# 908 — A recorded change is given only to who may open it

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 902

## Story

As an administrator who limits people to part of the site, I want a change taken from it to keep to that, so that the right to pull is no way past it.

## Context

Found by reading while building `902`, 2026-12-26; none is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. `changes/{id}/bundle` gives a recorded change whole to anyone with *Pull*, wherever its pages are.
2. `changes/since` gives every page edited since a time in the same way.
3. The id of a conflict with a scheduled workspace holds 12 digits of a hash of the other's value, so a guess at a short value can be checked against it by someone not given the value.

## Acceptance criteria

- [ ] A test shows each first, or the story says why it isn't one.
- [ ] A recorded change is given to who may open all of it, there and in Main; anyone else is refused before anything is read, naming up to five things, as `902` does. The rows of `855` count.
- [ ] Changes since a time are given in the same way. Nothing is left out in silence.
- [ ] A conflict's id says nothing of a value to someone who is not given it.
- [ ] An administrator and a token that may open everything take what they do today, and so does a site on the release before.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.
