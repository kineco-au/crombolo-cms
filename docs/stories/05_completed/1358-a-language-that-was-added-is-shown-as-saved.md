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

- [x] After *Save* on a new language the page is that language's own, with its name, and leaving it asks nothing. (`language-delete.browser.ts`, “a language that was added is open as it was saved, and is left without a question”)
- [x] The Management API's answer names the language in `Umb-Generated-Resource`. (`tests/audit-names.test.ts`, “a Language made, renamed and deleted in a workspace”)
- [x] The audit's entry of a language made names it, as before. (The same)
- [x] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [x] A release note.

## Implementation

As planned. Two things follow: the back office is told that a language was made, as it is of a type or a data type (`serverEventFor` reads the same header), and a client of the Management API can read the code where Umbraco has it.

**The first test,** before the change: ten seconds after the 201 the page was still at `…/workspace/language/create`.

**Not the same cause, and left as it is:** while a language is open, the menu under *Site* marks *Components* and the tree beside it is the one of *Components*. The client has the address of a language, a new one and the list among the components (`section/content/structure/workspace/language…`, `UMB_LANGUAGE_WORKSPACE_PATH` in the fork), though *Languages* itself is in *Translation*.
