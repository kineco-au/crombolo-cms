# 851 — A page's history says no draft in a workspace

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S · **Release:** 0.114.0
**Depends on:** 714, 793

## Story

As someone working in a workspace, I want a page's history to say what restoring does there, so that I don't look for a
draft that doesn't exist.

## Context

Since story `793` the workspace is the draft and nothing in it is one. A page's *History* tab still uses Main's words
there: the *Draft* tag, "The draft", "This is the draft.", *Restore as draft* and its fellows, and *Replace draft and
restore*. They are in `history-model.js` and `history-tab.js`, which don't look at whether the tab works in a workspace.

## Acceptance criteria

- [ ] In a workspace the buttons say *Restore*, *Restore German*, *Restore all languages* and *Restore selected properties*, and
      the question they ask says no draft either.
- [ ] In a workspace the page as it is now is tagged *Current*, and a comparison calls it that.
- [ ] In Main, which can have drafts, the words are as now.
- [ ] A Library item's history follows the same rule, and so does media's (story `846`).
- [ ] What restoring does is unchanged. No command: it adds no operation, and what the command line says is checked for the
      same words.
- [ ] The model's test covers both, and release notes say so.
