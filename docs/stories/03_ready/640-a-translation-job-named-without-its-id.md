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

- [ ] No translation command needs a job's id.
- [ ] Send pages for translation uses no placeholder, and its test fills nothing in.
