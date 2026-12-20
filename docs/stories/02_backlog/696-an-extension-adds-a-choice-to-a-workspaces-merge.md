# 696 — An extension adds a choice to a workspace's merge, recorded on the change

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.106
**Depends on:** 664, 672, 695

## Story

As the developer of an extension that acts on changes once they reach Main (passing them on to
another copy, deploying, notifying), I want to ask the person merging a workspace a question of mine,
such as "Publish now" or "Wait for the next release", and have their answer recorded on the change,
so that my extension follows the choice instead of guessing.

## Context

Asked 2026-12-20, for 0.106. A merge into Main is the moment a person decides a piece of work is
done, but the change it makes carries only what changed and who merged it. An extension that does
something further with merged changes can only apply one rule to every merge, or ask afterwards,
away from where the person is working.

## Decided 2026-12-20

Each asked on its own:

1. **The sender and the approvers can change it.** Once a workspace is sent with a choice, its sender,
   or an approver at the current stage, can change it until the last approval merges it. The request
   shows who changed it last, and the audit log records each change.
2. **Defaults fill the gaps.** If an extension adds, removes or changes a choice while a workspace
   waits, answers already given are kept where the choice and option still exist. A new choice, or
   an option that is gone, takes the extension's default, and a removed choice is dropped. The merge
   never waits on it, and the record says which answers were defaults.

Taken as the default, not asked (from the request):

- **An extension declares its choices** in what it registers with the CMS, so they are known without
  calling it. Each has a key, a label, two or more options (key and label) and a default. Keys are
  namespaced by extension, and several extensions may each declare theirs.
- **Where it is asked:**
  - the back office's merge and *Send for approval*, each choice with its default picked;
  - in the Inbox, on the request (artboard 32);
  - `crombolo workspace merge|send … --choice <key>=<option>`, repeatable, the default where left
    out, with the choices listed in `--help` and `-o json`;
  - the management API and remote protocol, as `choices: { "<key>": "<option>" }` on merge and send.
    An unknown key or option is refused with `400`, naming it.
- **What is recorded:** every declared choice's option, defaults included, goes on the change the
  merge makes. It is carried on the change's events and webhooks and wherever the change is read
  (the management API, the remote protocol's change listings), and the audit log's merge entry names
  them.
- **Every merge records them:** an approval's merge, an administrator's merge without approval
  (`672`), and an import's staged workspace (`695`), which takes the defaults unless given.
- **With no choice declared,** nothing changes on screen, in the command line or in the API.
- **The CMS gives a choice no meaning;** it records and shows it.

**Design:** artboard 32 (approved 2026-12-20) on the [design board](https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8).
It shows the choice under *Publish* in *Send for approval* and in the merge dialog, and as a menu on
the request in the Inbox, with "Changed by <name>". The board's words for the choice ("Release",
"Publish now", "Wait for the next release") are an example extension's.

## Plan

To be read from the code at the start of the build: how an extension registers what the CMS reads
without calling it (`docs/extensions.md`), the merge (`workspaces.ts`, the workspace switch and
Workspaces page) and send (`workflow-send.js`, `workspace-requests.ts`) paths, where a merged change
is recorded (`content_transfer_run` or the merge's change row), and its events and webhooks. A
migration if the change's record needs a column: release 0.106.0, undone in every test rewind.

## Acceptance criteria

- [ ] An extension declares a choice. The back office's merge and send show it with its default, and
      the command line, management API and remote protocol take it and refuse an unknown key or option.
- [ ] The merged change, its events, webhooks and listings carry every declared choice's option,
      defaults included, and say which were defaults. Tested on both databases.
- [ ] A workspace sent for approval carries the choice to its merge at the last approval. The sender
      or an approver at the current stage can change it, and the request and the audit log show who.
- [ ] A choice added, removed or changed while a workspace waits is settled by decision 2.
- [ ] With no choices declared, merge and send are unchanged.
- [ ] `docs/extensions.md`, `docs/workspaces.md`, `docs/workflows.md`, `docs/remote-protocol.md`;
      `cli:spec`, `build:template`, `api:snapshot`; release notes.

## Out of scope

- Any meaning of a choice inside the CMS, such as publishing or scheduling: that stays the
  extension's.
