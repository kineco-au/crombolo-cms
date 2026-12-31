# 1217 — The Inbox asks only for what its reader may see

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As a writer who may not read form entries, I want my Inbox to open without asking for them, so that nothing is refused behind my back and the console is clean.

## Context

Found 2026-12-31 while `1138` was built, by its browser test, which allows for it. The Inbox asks for form entries for everyone (`packages/backoffice-host/plugin/inbox-view.js:90`), and someone who may not read them gets a 403 in the console. Sign in as a writer and open the Inbox.

The same day, by the same builder: opening *Content* as a writer gives a 403 in the console from `GET types/<key>/files`, asked by `typeFiles` in `types-client.js`.

## Plan

1. The Inbox asks for a kind only where the person may read it, by what the server already says of their sections and rights.
2. A browser test: a writer opens the Inbox and no request is refused; `1138`'s test stops allowing for it.
3. The other kinds the Inbox asks for are looked at for the same.

## Acceptance criteria

- [x] A writer opens *Content* and no request is answered 403.
- [x] A writer who may not read form entries opens the Inbox and no request is answered 403.
- [x] Someone who may read them sees them as before.
- [x] `1138`'s browser test no longer allows for a refused request.

## Implementation

**The test first.** `1138`'s browser test, no longer allowing for a refused request and starting at *Content*, showed both: 403 from `GET types/<key>/files`, and 403 from `GET form-entries`.

- **The Inbox** (`inbox-view.js`) reads the forms its filters offer only for someone who holds *Read form entries*, by the current user's own permissions (`holds`, `sides.js`), and again where that changes.
- **A page's *Info*** asks for its type's files to offer *Edit template*. `typeTemplateHooks` (`type-tabs.js`) asks only for someone who may open *Components*, whom the server lets read them.
- **The other kinds** need nothing. The Inbox's own list answers only the kinds its reader may read, whether workflows are on is answered to everyone, and the received files are on the live side alone, where the Inbox shows only to someone who may read entries.
- **No command and no setting:** the server answers as it did.

**Tests:** `tests/browser/writer-reads.browser.ts`: a writer opens *Content*, a page's *Info* and the Inbox with nothing refused, and an administrator still has *Edit template* and the forms. `1138`'s browser test starts at *Content* and allows for nothing.
