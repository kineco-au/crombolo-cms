# 652 — Leaving a list before it loads raises no error

**Epic:** C · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As someone moving quickly around the back office, I want to leave a list such as Media before it
has loaded without the back office raising an error, so that clicking through it stays quiet.

## Context

Found by the 0.104.0 release run: `tests/browser/content-menu.browser.ts` reported the page error
`Missing repository for [object Object]` at `_requestCollection`. It failed once and passed on
its retry.

The race is in Umbraco's client, in the fork (`umbraco/crombolo`),
`collection-default.context.ts`:

- a collection's load is put off by 100ms (`loadCollection`);
- leaving the view withdraws its repository (`_repository` becomes undefined);
- `destroy()` does not cancel the load still waiting, so `_requestCollection` runs with no
  repository and throws.

The plugin defines no collections of its own. The test opens Media and leaves it at once, so
Media's collection is the likely one, but any collection view can do it.

The fix is a fork commit (`Crombolo: …`), pinned and vendored as `docs/backoffice-hosting.md`,
"The fork of Umbraco's client", describes.

## Acceptance criteria

- [x] `destroy()` cancels a collection's waiting load, and a load that finds its repository gone
      returns without an error, in a `Crombolo: …` commit on `umbraco/crombolo`.
- [x] The commit is pinned in `packages/backoffice-dist/UMBRACO_CLIENT` and the back office
      vendored from it.
- [x] A browser test leaves Media, and another collection view, within the 100ms and sees no page
      error; it fails without the fix. Media only: Members and Users were tried and keep their
      repository when left, so they never met the error (see "Where it is").
- [x] `docs/backoffice-hosting.md` lists the fix among the fork's changes to Umbraco's bugs.
- [x] No CLI command: nothing here is an operation.

## Where it is

Built 2026-12-19.

- **The fork:** `Crombolo: a collection left before its load ran raises no error` (`8c448624`), on
  `umbraco/crombolo` after `2ff8a73d`, in `collection-default.context.ts`. `destroy()` marks the
  context destroyed and cancels the debounced `loadCollection`; `_requestCollection` returns when
  the context is destroyed or its repository is gone, where it threw `Missing repository`, and a
  request answered after `destroy()` is not applied. Pinned in
  `packages/backoffice-dist/UMBRACO_CLIENT`, and the back office vendored from it.
- **Which lists met it:** only one whose repository is withdrawn as it is left, which Media's is
  (its manifest's conditions stop holding when the place changes). Members and Users were each
  left after waits from 20 to 400ms against the old client and raised nothing: their repository
  stays set, so the late load ran harmlessly. The guard covers every collection.
- **The test:** `tests/browser/collection-left-early.browser.ts` opens Media and leaves it for
  Content after each wait from 20 to 400ms, in 20ms steps, since when the load starts depends on
  the machine. Against the old client (`2ff8a73d`) it fails with `Missing repository for [object
  Object]`; against the fix it passes.
- **Docs:** `docs/backoffice-hosting.md` lists it among the fork's fixes to Umbraco's bugs; the
  release notes carry it under Unreleased.
