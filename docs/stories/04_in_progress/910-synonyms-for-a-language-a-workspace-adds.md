# 910 — Synonyms are written for a language the workspace adds

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 892

## Story

As someone adding a language in a workspace, I want to write its synonyms there too, so that search is ready in that language at the publish.

## Context

Found while building `892`, 2026-12-26, from reading: synonyms are saved in a workspace, but their language is checked against Main's (`packages/server/src/synonyms.ts`), and the languages offered are
Main's. One the workspace adds is refused (*The site has no language …*), and one it removes is still offered. The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [ ] A test shows each first, or the story says why it isn't one.
- [ ] In a workspace, synonyms are offered and accepted for the languages it has, in the back office, over the API and from the command line; one it removes is not offered.
- [ ] A publish that would leave Main with synonyms for a language it does not have says so by name, or takes them away with the language as the rest of its text is.
- [ ] No new command. The docs say so, with tests and release notes.
