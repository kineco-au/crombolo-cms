# 640 — A translation job named without its id

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** —

## Story

As a developer sending pages for translation from the command line, I want to name a job by its page
and language, and to take a translated file back without naming the job at all, so that I never copy
an id between commands.

## Context

Found writing Send pages for translation (`613`): `translation export`, `import`, `show` and
`cancel` take only the job's id. The walkthrough's test fills it in from the output, which a reader
has to do by hand. The file sent back already names its job (`original="crombolo:<job>/<page>"`).
Its workspace's name must also be typed back to merge it.

## Plan

- A job is named by its id, or by page and language (`/Home --to fr-FR`) when one open job matches.
- `translation import <file>` reads the job from the file; the job may still be named.
- `translation send --out <file>` writes the file at once.
- `translation merge <job>` merges the job's workspace.

## Tests

- Each command finds a job by page and language, and refuses when two match, naming both.
- `import` with only a file finds the job, and refuses a file for no open job.

## Acceptance criteria

- [x] No translation command needs a job's id.
- [x] Send pages for translation uses no placeholder, and its test fills nothing in.

## Where it is

**Built (2026-12-18).** `translation export`, `import`, `show`, `cancel` and the new `merge` take a job's
id or a page with `--to <iso>`, as `send` does. The server finds the open job (`GET translation/job`,
capability `translation-named`); none, or two (named by id), is refused.

- `translation import <file>` reads the job from the file (`POST translation/file`), refusing a job done
  or cancelled.
- `translation send … --out <file>` writes the file at once; with several languages it is refused, rather
  than make up names.
- `translation merge` merges a job's workspace, through the same code as `workspace merge`.

Send pages for translation became part of A site in several languages (613). No command in it needs an
id; the translated file shown still has `JOB-ID` where the reader's own file has its id, which the test
fills in.

Tests: `tests/translation-cli.test.ts`, `tests/translation.test.ts`, `tests/remote.test.ts`.
