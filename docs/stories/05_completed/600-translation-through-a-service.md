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

Taken 2026-12-18, each asked on its own:

4. **Always through a background job.** Sending to a service records the job as waiting and queues
   a background job that calls it, even for DeepL, which answers at once: the editor's request never
   waits on a service, and every service retries the same way.
5. **The key in `.env`,** as Shopify's: `crombolo.config.ts` names `translation: deepl({ key:
   setting('DEEPL_API_KEY') })`, and `crombolo translation set` writes it. A hosted site's comes from
   its host.
6. **Retried for a day:** after 1, 5 and 30 minutes, then hourly; after 24 hours the job stops trying
   and says so, still waiting, until `translation collect` or "Try now" starts it again, or it is
   cancelled.
7. **Held to 1.0's promise:** the connector interface changes only in a major release, so it is
   designed for a slow service too, `submit` and `collect`, before one is built on it.

Taken 2026-12-18, on the design board (`Translation through a service (600)`):

8. **"In review" opens the workspace:** a job's state, while in review, is the way into its
   workspace from the list, opened or not; the separate Review button goes.
9. **Shared as it is sent:** sending asks who the job is shared with, people and user groups, who are
   members of its workspace from the start. The last choice for each language is offered next time.
   `translation send --share` does the same.
10. **The Inbox says it is back:** a job back for review, from a service or a file, is in the Inbox of
    whoever sent it and everyone it is shared with, until it is merged, discarded or cancelled.
11. **Where it came from shows:** "In review, from DeepL", "Done, from DeepL"; a job waiting for a
    service can still take a file by hand.
12. **"New translation job"** in place of "Send for translation", on the Translations list, a page's
    Translation box and its actions menu, which open it; its Send button is what sends.
13. **A view, not a dialog,** with two tabs: **Options** first (send to, languages, share with, what
    to send), then **Pages**, a tree to tick pages in beside what is chosen, its count on the tab.
    Started from a page, that page is ticked; from the Translations list, none. Cancel goes back;
    Send makes the job and shows it in the list.
14. **"Include text with up to date translation"** in place of "Text that is already up to date too".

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

## Where it is

Done 2026-12-18.

- **The connector:** `TranslationConnector` (`packages/core/src/translation-connector.ts`), named as
  `translation` in `crombolo.config.ts` and checked at boot. Every call is bounded. It translates at
  once or submits and collects, through a background job that retries after 1, 5 and 30 minutes,
  then hourly, and stops after a day until Try now. `@crombolo/translation-sample` is for tests and
  trying it out.
- **DeepL:** `@crombolo/deepl`, `deepl({ key: process.env.DEEPL_API_KEY })`, never reading the
  environment itself. Tried against DeepL itself with the maintainer's key: "Welcome to the bakery"
  came back as "Willkommen in der Bäckerei", rich text kept its tags, and a wrong key is refused
  with "DeepL refused the key it was given." `tests/live/translation-deepl.live.ts` repeats that on
  demand (`bun run docker:test:live`); `bun test` does not collect it.
- **Data:** migration 136 `AddTranslationService` (0.104.0) adds the service columns,
  `shared_with` and `returned_at` to `translation_job`; each language's last Share with choice is
  kept in `key_value`.
- **The back office:** New translation job is a view under Translations (`translation-screen.js`,
  `translation-new-job.js`) with Options and Pages tabs; the send modal is gone. In review opens
  the workspace, "from DeepL" shows on the state, and a job waiting for a service offers Try now,
  Upload translation and Cancel translation. The Inbox has a Translations pill.
- **Commands:** `translation send --via file|service --share`, `translation collect`,
  `translation connector`, `translation set`, and `inbox --kind translation`.
- **Tests:** `translation-service`, `translation-service-cli`, `translation-sharing`, `deepl`, and
  the model tests, on SQLite and Postgres. The full SQLite suite, the integration suite and the
  translation browser test pass.
- **Not done:** the page tree doesn't show how many pages sit under a closed branch, as the board
  drew it. A service job has no Download file button; `translation export` still writes its file.

## Acceptance criteria

- [x] A site that names a translation connector sends a job through it and has it
      collected without anyone uploading a file; with none named, nothing is sent
      anywhere and nothing of a connector shows.
- [x] What comes back goes into a new workspace for that job, checked as a file's is.
- [x] `@crombolo/deepl` translates a job with a key the site gives, keeping rich text's
      formatting; a language DeepL does not have is refused when the job is sent.
- [x] The service not answering leaves the job waiting, says so, and is tried again.
- [x] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`:
      - `translation send` takes the connector as a way out, beside the file;
      - `translation collect <job>`: asks the connector for a job now, without waiting
        for the background job;
      - `translation connector`: which service is named, and the languages it offers.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [x] Unit tests on SQLite and Postgres; `docs/translation.md` covers naming a service.
