# 600 — Translation through a service, DeepL first

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** 1.0
**Depends on:** 585

## Story

As an editor of a site in several languages, I want to send a translation job to a service
the site has chosen and have it come back by itself, so that nobody carries files to and
fro.

## Context

Split from story `585` on 2026-12-15. That story has the jobs, the XLIFF files and the
review in a workspace; this one adds a second way for a job to leave and return.

## Decisions

Decided 2026-12-15 with `585`:

1. **A connector a service implements**, as commerce has for platforms. The first is
   **DeepL**, machine translation, in a package of its own, off until a site names it and
   gives a key.
2. **The same review.** What a service returns goes into a new workspace for its job, as a
   file's does. Nothing is written to Shared by a job arriving.
3. **A job has one target language,** and sends changed texts unless the whole page is
   chosen, as in `585`.

## Plan

Read from the code 2026-12-15, not run.

1. **The connector.** `TranslationConnector` in `packages/core`, named in
   `crombolo.config.ts` as `commerce` is, checked at boot (`commerceConnectorProblems` is
   the pattern), every call bounded. It answers its name, the languages it translates
   between, and either `translate(units)` at once or `submit(job)` then `collect(job)`
   for a service that takes days. A job sent through it is collected by a background job
   on the node that runs them, and returns into a workspace as `585` has it. A sample
   connector for tests, as `@crombolo/commerce-sample` is.
2. **DeepL.** `@crombolo/deepl`: `translate` over DeepL's API with its tag handling for
   rich text, its language codes mapped from the site's, its glossary left for later.
   Tested against a stand-in of the API; tried against the real one before the story
   closes, which needs a key from the maintainer. No request is made until a site names it.
3. **The back office and commands.** Sending offers the service beside the file where one
   is named, and a waiting job says why it waits.
4. **Docs and tests.** `docs/translation.md`, `configuration.md`, `features.md` and the CLI
   reference. Unit tests on both databases.

## Acceptance criteria

- [ ] A site that names a translation connector sends a job through it and has it
      collected without anyone uploading a file; with none named, nothing is sent
      anywhere and nothing of a connector shows.
- [ ] What comes back goes into a new workspace for that job, checked as a file's is.
- [ ] `@crombolo/deepl` translates a job with a key the site gives, keeping rich text's
      formatting; a language DeepL does not have is refused when the job is sent.
- [ ] The service not answering leaves the job waiting, says so, and is tried again.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`:
      - `translation send` takes the connector as a way out, beside the file;
      - `translation collect <job>`: asks the connector for a job now, without waiting
        for the background job;
      - `translation connector`: which service is named, and the languages it offers.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests on SQLite and Postgres; `docs/translation.md` covers naming a service.
