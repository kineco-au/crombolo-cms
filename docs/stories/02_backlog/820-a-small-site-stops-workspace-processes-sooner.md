# 820 — A small site stops workspace processes sooner

**Epic:** M — Running at scale · **Priority:** should · **Size:** S · **Release:** 0.112.0
**Depends on:** 818

## Story

As whoever runs a site on 1 GB or less, I want memory a workspace no longer needs given back before the site needs
it, so that a restart or an import has room.

## Context

A workspace with changed code or templates is shown from a process of its own. It held about 95 MB of its own on 512 MB
(2026-12-25), and stays for 30 minutes after it was last used (`CROMBOLO_WORKSPACE_PROCESS_IDLE_MINUTES`). It is there
through a restart, though the server it belongs to is about to go, and through an import.

Story `699` pauses previews at 90% of the limit. This is before that: nothing is short yet.

## Decided

Maintainer, 2026-12-25: **on 1 GB or less, one is stopped after 5 minutes unused,** not 30. The setting wins where it is
set. Starting one again took 275 to 302 ms in the 512 MB container on a Mac, against 3 to 7 ms once running.

Taken as defaults, not asked:

- **A restart that stops the old server first** stops its workspaces' processes at once, while requests in hand finish.
- **A whole-site import on 1 GB or less** stops those that are not in use before it begins.
- **One in use is never stopped** by the 5 minutes or an import.

## Acceptance criteria

- [ ] On 1 GB or less, a process unused for 5 minutes is stopped; above it, and with the setting, as now.
- [ ] A restart with a workspace open holds at least 60 MB less at its most, in the 512 MB test, whose budget is lowered.
- [ ] An import begins with no idle workspace process; one drawing a page finishes it.
- [ ] What waits after a page's answer still runs before its process is stopped.
- [ ] No command: it adds no operation. `docs/configuration.md`, `docs/operations.md`, release notes.
- [ ] Tests.
