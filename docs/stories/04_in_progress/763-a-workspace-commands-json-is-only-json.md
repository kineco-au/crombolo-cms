# 763 — A workspace command's JSON is only JSON

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.109.0
**Depends on:** none

## Story

As someone scripting Crombolo, I want `crombolo workspace … -o json` to print its answer and nothing
else, so that what reads it can parse it.

## Context

Met following story `736`'s walkthroughs on a site made with 0.108.0, 2026-12-23, beside the running
site. `crombolo workspace list -o json` starts with the server's own log line, `INF crombolo·server
Crombolo 0.108.0 started on node …`, on standard output. `members`, `audit` and `workflows list` do
not. The tests miss it as they set `CROMBOLO_LOG_TO_CONSOLE=false`. Not yet tried with the site stopped.

The same commands sometimes warn "Background work is waiting: … none has been seen for five minutes"
while a node that does it is running beside them. Why is not known.

## Acceptance criteria

- [ ] Every `crombolo workspace` command prints only its answer on standard output, as text and with
      `-o json`, with the site running and stopped; a test that leaves the console log on.
- [ ] The same test runs over every command that opens the site's database, so that another cannot do it.
- [ ] No warning about background work while a node that runs it is up; a test.
- [ ] The release notes.
