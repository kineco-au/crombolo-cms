# 683 — A page's access is changed in a workspace on a hosted site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** 669

## Story

As someone managing a hosted site from the command line, I want to change who may see a page a
workflow covers, so that I am not sent to the back office for it.

## Context

Story `669` refuses a covered page's change in Main and gave `crombolo content access set|clear`
`--workspace`. The remote access route (`remote-members.ts`) uses only Main's operations, so with
`--profile` the flag is refused: "--workspace is for this site, not a hosted one."

## Acceptance criteria

- [ ] The remote access routes take the `Crombolo-Workspace` header, as the content routes do, and
      read and write the rule in that workspace.
- [ ] `crombolo content access set|clear --workspace <name> --profile <site>` works, opening the
      workspace if there is none; the usage error goes.
- [ ] Tests on both databases; `docs/remote-protocol.md`; release notes.
