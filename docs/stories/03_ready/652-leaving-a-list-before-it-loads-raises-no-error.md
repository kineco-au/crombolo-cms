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

- [ ] `destroy()` cancels a collection's waiting load, and a load that finds its repository gone
      returns without an error, in a `Crombolo: …` commit on `umbraco/crombolo`.
- [ ] The commit is pinned in `packages/backoffice-dist/UMBRACO_CLIENT` and the back office
      vendored from it.
- [ ] A browser test leaves Media, and another collection view, within the 100ms and sees no page
      error; it fails without the fix.
- [ ] `docs/backoffice-hosting.md` lists the fix among the fork's changes to Umbraco's bugs.
- [ ] No CLI command: nothing here is an operation.
