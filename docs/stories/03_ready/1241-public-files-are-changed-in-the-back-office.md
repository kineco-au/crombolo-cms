# 1241 — Public files are changed in the back office

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** M · **Release:** 0.119.0
**Depends on:** 1221

## Story

As someone who looks after a site's design, I want to add, replace and remove its public files in a workspace from the back office, so that a new logo or font goes live with the stylesheet that uses it, without the command line.

## Context

Decided by the maintainer, 2026-12-31, while `1221` was planned: in 0.118.0 public files are changed by the command line, imports and deploys, and a screen follows in 0.119.0.

**This changes an earlier decision.** `284` kept `public/` for developers, and the back office doesn't edit it (`docs/rendering.md`, "Public files"). Stylesheets and scripts are changed there already, by the same people: `1221` asks for *Code* to publish a public file, as it does for those.

**What `1221` gives this to build on:** a workspace that holds public files by path, sha and size, with their bytes kept until nothing names them; a conflict settled by the whole file; the size, and the picture where it is one, among a workspace's changes; and commands that add, replace and remove one.

**What the folder is for:** fonts, logos and icons used in templates, verification files, built files from elsewhere, and files whose links must keep working after a move. What editors upload is media, and a file of theirs with an address of its own is a File in the content tree (`450`). The screen mustn't become a second media library.

## To decide

1. **Where it is.** Beside *Stylesheets* and *Scripts*, where the people who may change it already work. Recommended.
2. **Whether text files are edited there,** or only replaced. Recommended: replaced only.
3. **What it says of a file that never answers,** as one of the CMS's own paths or a route has its address (`crombolo components check` names these today).

A design board is drawn and approved before the build.

## Plan

An outline. It is planned in full before it is built.

1. The design board: the tree of folders and files, one file (its address, size and picture), adding, replacing and removing, and in Main read only, with *Edit in workspace* as elsewhere.
2. The Management API's routes over what `1221` built, asking for *Code*.
3. The screens, and the words for a file over the size limit and a name that isn't served.
4. The docs: `docs/rendering.md` no longer says the back office doesn't edit it.

## Acceptance criteria

- [ ] In a workspace somebody with *Code* adds, replaces and removes a public file, and sees it at the workspace's own address before it is published.
- [ ] In Main the files are read only, and lead to a workspace.
- [ ] Somebody without *Code* is not shown the screen, and is refused by its routes.
- [ ] A file over the limit, a name that isn't served and an address already taken are each said in words before anything is kept.
- [ ] No command is needed: `1221` has those that do the same.
- [ ] No operation is added to the pairs and sequences of `938` that `1221` hasn't put there.
- [ ] The screens match the approved board, and the release notes have it.
