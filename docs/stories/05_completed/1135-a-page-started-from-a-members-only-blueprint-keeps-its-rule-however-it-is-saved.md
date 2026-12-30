# 1135 — A page started from a members-only blueprint keeps its rule however it is saved

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1010

## Story

As a site owner, I want a page started from a blueprint of a members-only page kept to those members however it is saved, so that no button opens it to everyone.

## Context

A review on 2026-12-30 read it from the code. **Security, medium.** `1010` gives a new page its blueprint's rule where the request names the blueprint, in the header `Crombolo-Blueprint`. The publishing request (`785`) named none.

1. Make a blueprint of a page only a member group may see.
2. In Main, start a page from it where nothing above it has a rule.
3. Choose *Save as new workspace*, and publish the workspace.

The page had no rule, and the site and the Delivery API served it to everyone. A blueprint deleted meanwhile wasn't noticed, where *Save* refuses. An extension's own button that calls `@crombolo/crombolo/publishing` for a page not yet saved goes the same way, and in Main could publish it at once.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. `tests/copies-keep-their-rule.test.ts`: served with a 200 where a 401 was due, for *Save as new workspace*, a save in Main, a publish in Main and a save in the tab's workspace, and saved where its blueprint was gone.
- [x] Each keeps the blueprint's rule, for a blueprint of a page with a rule and of one under it.
- [x] Each is refused where the blueprint is gone, and no workspace is left behind.
- [x] The test of `1010` tries both blueprints in a workspace: it stopped after the first. No fault was behind it.
- [x] No new `crombolo` command: `crombolo content new --blueprint` had it right.
- [x] The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **The values name it:** `blueprint: { id }` beside `parent`, which `inputOf` (`packages/server/src/publishing.ts`) reads as `copyOf`. The rest is `1010`'s.
- **The back office adds it** where it reads what is typed (`publishing-editor-model.js`), from the editor's address, as the header is made. An extension built with an earlier copy of the module sends what the back office gives it, so it needs no new build.

**A limit.** A dry run of the publishing request doesn't look for the blueprint: the save itself refuses.

No operation is added, so nothing joins the pairs and sequences of `938`: they hold no blueprints, and this is another way to send the same page.
