# 1358 — A language that was added is shown as saved

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want a language I have added to be open as it was saved, so that I don't think it wasn't, or add it twice.

## Context

Found 2027-01-01 by following the guides. *Save* on a new language says *Language created*, and the language is there. But the page stays on *Add language*, and leaving it asks about unsaved changes.

**The cause** is the server's answer. The back office takes what was made from the header `Umb-Generated-Resource`, as Umbraco answers, and reads that. Every other thing made is answered with it; a language had only its `Location`. So the back office took the save for one that had failed, after it was done.

It isn't from 0.118.0: the handler has been so since the first version, and 0.117.1 has the same handler and the same client code. That is read, not run.

## Plan

- `PostLanguage` answers with the language's code in the header, by the one function the others use (`created`).
- The record of what was done (the audit) reads the code from there, as for anything else, and its own way of finding it goes.

## Acceptance criteria

- [ ] After *Save* on a new language the page is that language's own, with its name, and leaving it asks nothing.
- [ ] The Management API's answer names the language in `Umb-Generated-Resource`.
- [ ] The audit's entry of a language made names it, as before.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] A release note.
