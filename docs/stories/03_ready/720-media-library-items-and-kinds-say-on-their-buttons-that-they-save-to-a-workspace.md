# 720 — Media, Library items and kinds say on their buttons that they save to a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** —
**Depends on:** 716

## Story

As an editor changing a media item, a Library item, or a type, code or setting a workflow covers, I
want the buttons at the foot of it to say that my change is saved to a workspace, as a covered page's
do, so that a *New workspace* dialog does not take me by surprise once I have saved.

## Context

Split from story `716`, 2026-12-22, by the maintainer's choice. Its decision 4 put the new buttons
everywhere today's *New workspace* dialog follows a *Save*. `716` built them for pages, including
*Save* where Main takes changes only by a merge (story `703`). Media, Library items, and the types,
code and settings a workflow covers by kind (story `684`) still show a plain *Save*, which the server
refuses and the dialog then follows.

Story `716`'s decisions hold here unchanged: one *Save* that is a dropdown of *Save as new workspace*
and *Save into workspace*, an administrator's plain *Save* keeping the change in Main where `716`
allows it, a workspace that already changes the item refused, and nothing typed lost. The server side
(`save-choices`, `Crombolo-Draft-In-Main`, `Crombolo-Saved-From-Main`) is built for pages and takes
these items too. For kinds the server already lets administrators past the workflows in Main.

## Design

Artboard 36 of the "Approvals per workspace" board, as for pages. No new board unless an item's bar
differs from a page's.

## Acceptance criteria

- [ ] A covered media item, Library item, and type, code or setting covered by kind show `716`'s *Save*
      dropdown in Main, and an administrator's plain *Save* where `716` gives one.
- [ ] Each choice saves the change where it says and leaves the person there; a workspace that already
      changes the item is refused; nothing typed is lost.
- [ ] Items no workflow covers, and any item in a workspace, keep the buttons they have.
- [ ] No new command: `--workspace <name>` already covers these on the command line, and a test holds it.
- [ ] Unit tests of which buttons show, and a browser test of each kind of item, run in CI.
- [ ] `docs/workflows.md`, `docs/workspaces.md` and the release notes.
