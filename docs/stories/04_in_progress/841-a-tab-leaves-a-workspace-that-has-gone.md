# 841 — A tab goes back to Main when its workspace has gone

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** —

## Story

As an editor whose workspace someone else has published, I want my tab to go back to Main and tell me why, so that I'm
not left with an empty editor.

## Context

A tab keeps its workspace. Once that is published, every request is refused (`409`, *This workspace was published*), and
an editor opened then is blank, with the switcher still naming the workspace. Seen in a browser test, 2026-12-26. In the
code a deleted workspace (`404`) goes the same way. Publishing it from the tab itself is not affected: that tab goes
back to Main.

**Decided** (2026-12-26): it goes to Main and says so, rather than stopping to ask.

## Acceptance criteria

- [x] Opening or reloading a page in a tab whose workspace was published or deleted, or is no longer shared with the
      person, goes to Main, opens the same page there and says what happened, naming the workspace.
- [x] A page that Main does not have opens Content, with the same message.
- [x] Unsaved changes stay on screen, and nothing moves until the person chooses.
- [x] The message stays until it is closed: the next save goes to Main.
- [x] A site whose Main takes changes only from a workspace says that a new one is needed.
- [x] The preview does the same.
- [x] No command: `crombolo` names its workspace each time, and already says that it was published.
- [ ] `docs/workspaces.md` says so, with a browser test and release notes.

## Implementation

- **Server:** `GET workspaces/standing?of={key}` answers `open`, `published` or `gone`, and `?preview=true` the same for the
  workspace the preview's cookie names. `published` is only for those in it; one deleted and one taken from the person answer
  alike, so nothing new is learnt of it.
- **Back office:** `workspace-gone.js` and its model. A tab asks before its first call, and again when a call sent in the
  workspace is refused with 404 or 409 (`onWorkspaceRefused` in `api.js`, a response interceptor for the Management API's
  client).
- **It goes by loading the page again.** The tab names its workspace until the page goes, so a save, publish or delete on its
  way, or the next step of one, is refused rather than made in Main.
- **The message** is the back office's own toast, which stays until it is closed, over a reload.
- **Unsaved:** the back office's own question as a page is left is behind *Go to Main*. An open dialog holds the tab too, and
  so does anything typed on a screen with code beside it, which can't say what is unsaved.
- **The preview** follows its cookie, not its tab. It asks for the page's preview in Main, which clears the cookie.
- **An item other than a page** that Main does not have opens its own section.
- **Tests:** `tests/workspace-gone.test.ts`, `tests/workspace-preview.test.ts`, and `tests/browser/workspace-gone.browser.ts`,
  which CI runs: the last criterion waits for it.
