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

- [ ] A writer opens *Content* and no request is answered 403.
- [ ] A writer who may not read form entries opens the Inbox and no request is answered 403.
- [ ] Someone who may read them sees them as before.
- [ ] `1138`'s browser test no longer allows for a refused request.
