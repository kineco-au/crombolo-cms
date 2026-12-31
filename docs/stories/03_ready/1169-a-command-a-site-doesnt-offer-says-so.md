# 1169 — A command a site doesn't offer says so, and not that the site is too old

**Epic:** P — The command line · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As a developer working on a hosted site, I want to be told when it doesn't offer a command, so that I don't upgrade it for nothing.

## Context

Asked for on 2026-12-31 by people who host Crombolo. *This site needs a newer crombolo for this command* is said whenever a site's discovery lacks the capability (`tooOld`, `packages/cli/src/support/content-site.ts`), with the advice to upgrade it. A host can leave a capability out on purpose on the newest release. The same words are in `change-commands.ts`, `comments.ts`, `component-middleware.ts`, `extension-jobs.ts` and `media-library.ts`.

## Plan

1. One place says which release brought each capability, and one function makes the refusal from it, for every command that has these words.
2. A site at that release or later: *This site doesn't offer this command.* An older one: as now, with the release it needs.
3. A guard test: a capability the code asks for is in the list with its release, and no command has the words of its own.

## Acceptance criteria

- [ ] A site on a release that has the command and doesn't offer it is refused with that, and no advice to upgrade.
- [ ] An older site is told which release it needs.
- [ ] Every command that asks for a capability uses the one function, and a test holds them to it.
- [ ] No new command and no operation added.
- [ ] Release notes.
