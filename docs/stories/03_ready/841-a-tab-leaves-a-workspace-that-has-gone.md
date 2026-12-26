# 841 — A tab goes back to Main when its workspace has gone

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** to be decided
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

- [ ] Opening or reloading a page in a tab whose workspace was published or deleted, or is no longer shared with the
      person, goes to Main, opens the same page there and says what happened, naming the workspace.
- [ ] A page that Main does not have opens Content, with the same message.
- [ ] Unsaved changes stay on screen, and nothing moves until the person chooses.
- [ ] The message stays until it is closed: the next save goes to Main.
- [ ] A site whose Main takes changes only from a workspace says that a new one is needed.
- [ ] The preview does the same.
- [ ] No command: `crombolo` names its workspace each time, and already says that it was published.
- [ ] `docs/workspaces.md` says so, with a browser test and release notes.
