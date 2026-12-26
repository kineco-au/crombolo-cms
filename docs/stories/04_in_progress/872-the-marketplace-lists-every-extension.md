# 872 — The Marketplace lists every extension

**Epic:** G — Trusting and extending bundles · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** —

## Story

As someone looking for an extension, I want the Marketplace to list each one there is and to say when a search fails, so that I can
install what somebody has published.

## Context

Reported by people who host Crombolo, 2026-12-26, who reproduced it on 0.113.0 in a back office. Both causes were confirmed here the
same day in `search` (`packages/server/src/marketplace.ts`) and with the same searches on npm.

- **Two keywords are read as both, not either.** The search is `keywords:crombolo-extension,crombolo-bundle`, and npm answers with
  packages carrying both. One published with `crombolo-extension` alone, as is asked since 0.57, is never listed, so can't be installed
  from the back office. npm gives 3 packages for the new keyword, 2 for the old, and 2 for the two with a comma.
- **npm refuses a search over 64 characters** (400, `ERR_TEXT_LENGTH`). The keywords take 43 and a space, so anything over 20 fails. The
  refusal is logged as a registry that couldn't be reached, and the page is given an empty list, as if nothing were published.

## Decided

- npm orders its answer by a search and doesn't filter by it, so *redirects* lists every extension. Those that don't match the search
  text in their name, description or publisher are left out (maintainer, 2026-12-26).

## Acceptance criteria

- [x] A search lists only extensions with its text in their name, description or publisher; an empty one lists them all.
- [x] An extension carrying either keyword is listed, and one carrying both is listed once.
- [x] No search sent is longer than npm takes, whatever is typed.
- [x] The exact name of a package finds it, whatever its length.
- [x] A search that fails says so, and isn't shown as nothing published. The page still opens where the registry can't be reached.
- [x] The extensions listed are a list to a screen reader.
- [x] The tests' registry reads a comma as npm does, and refuses a search over 64 characters.
- [x] No new command, unless planning finds that the command line should search too.
- [x] Release notes.

## Implementation

- **One search for each keyword,** merged by name, in pages of 250 (`packages/server/src/marketplace.ts`).
- **What is typed is never sent.** The whole list is kept for five minutes and searched here, so no search can be too long.
- **Every word typed must be in the name, description or publisher,** in any order and whatever the case. The description is that of
  the version shown.
- **An exact name not in the list is read by name,** so one with no keyword, or published a moment ago, is found.
- **A failed search** answers the page with `problem`, shown above whatever was found, and isn't kept. An extension that couldn't be
  read counts as one.
- **The search box keeps its text** after a search that found nothing: the page used to be drawn afresh.
- **The tests' registry search** is `tests/support/npm-search.ts`, shared by both stand-ins.
- **No new command.** The command line installs by exact name.
- **Gaps:** at most 2,000 packages are read for a keyword. No browser test was added; the page was looked at in a throwaway site.
