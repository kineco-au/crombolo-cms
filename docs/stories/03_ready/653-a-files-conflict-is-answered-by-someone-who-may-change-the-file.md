# 653 — A file's conflict is answered by someone who may change the file

**Epic:** I — Hardening · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As the owner of a site, I want a workspace's file to be written only by someone who may change that file, so that the Content area alone never puts a template on the server.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-01.

`POST …/workspaces/{key}/files/resolve` (`workspaces.ts:2112`) hands the body's `path` and `text` to `resolve` (`workspace-schema.ts:1165`), which stores them with `rebase`. Nothing asks that the file is in conflict, that the person may change its area (`areaOfFile`, `mayChangeArea`), that code is not locked, or that the path is one plain place.

Someone with only the Content area opens a workspace, posts a template under `components/` and previews a page: the workspace's renderer writes and compiles it (`workspace-views.ts:121`), so their code runs on the server. An API client at the content level reaches the same route through `remote-workspaces.ts`. With a `../` path the same post writes outside the workspace's folder (story 654).

## Acceptance criteria

- [ ] `files/resolve` refuses a path that has no conflict in the workspace, with 409.
- [ ] It asks what saving that file directly asks (`fileRefusals` for the one path), and refuses while code is locked for a file that is code.
- [ ] It refuses a path that is not one plain place (`isPlainFilePath`), with 400.
- [ ] Tests that fail before the fix: a person with Content alone answering a `components/` path is refused, on the back-office and remote routes; a path with no conflict is refused; a member with Code answering a real conflict still passes.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
