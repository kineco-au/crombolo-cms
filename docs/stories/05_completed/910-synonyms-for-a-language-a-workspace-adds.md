# 910 — Synonyms are written for a language the workspace adds

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 892

## Story

As someone adding a language in a workspace, I want to write its synonyms there too, so that search is ready in that language at the publish.

## Context

Found while building `892`, 2026-12-26, from reading: synonyms are saved in a workspace, but their language is checked against Main's (`packages/server/src/synonyms.ts`), and the languages offered are
Main's. One the workspace adds is refused (*The site has no language …*), and one it removes is still offered. The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [x] A test shows each first, or the story says why it isn't one.
- [x] In a workspace, synonyms are offered and accepted for the languages it has, in the back office, over the API and from the command line; one it removes is not offered.
- [x] A publish that would leave Main with synonyms for a language it does not have says so by name, or takes them away with the language as the rest of its text is.
- [x] No new command. The docs say so, with tests and release notes.

## Implementation

- `synonyms.ts` asks the languages of where the request works (`workspaceLanguages`, else Main's), for what it offers and what it takes. The back office and the command line read both from it, so neither changed.
- **What a publish leaves:** synonyms stay when a language is deleted, as `839` settled. A publish that removes a language with synonyms, or brings some for a language Main has not got, now lists them by language to be accepted, `synonyms-without-language:<iso>` (`synonymsLeft`, `settings-files.ts`). Those that were so before are not said again.
- The same is asked of a change from another site, as it is published the same way.
- In a release each workspace is looked at upon those before it: synonyms one writes in a language an earlier one removes are named, which neither asks alone.
- Tests: `tests/synonyms-workspace-languages.test.ts`, releases and a change from another site included.
