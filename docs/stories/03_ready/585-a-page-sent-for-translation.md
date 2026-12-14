# 585 — A page sent for translation

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
**Depends on:** 345, 375

## Story

As an editor of a site in several languages, I want to see which languages of a page are
behind the one it was written in, send those for translation, and review what comes back,
so that languages stay in step without my tracking them by hand.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: Contentful,
Storyblok, Sanity (by plugin) and Drupal have translation workflows and connectors to
translation services.

**What we have.** Languages, values per language, fallbacks, permissions per language, a
dictionary, scheduled publishing per language, and approvals. Nothing records that a
language's text was made from another's, or that the source has changed since.

**What it needs.**
- **Knowing what is out of date:** for each language of a page, which version of the
  source language it was last translated from, so a later change to the source shows.
- **A job:** the pages and languages sent, to whom, its state, and what came back, held as
  drafts for review, never published by arriving.
- **A way out and in:** a file a translator or agency can work in (XLIFF is the common
  one), and a connector a service implements, as commerce has for platforms.
- **Machine translation** as one such connector, never switched on by default.

## Decisions

Decided 2026-12-15, each asked on its own:

1. **Both ways out, in this story:** XLIFF files, and a connector a translation service
   implements. The first service is **DeepL**, machine translation, in a package of its
   own, off until a site names it and gives a key.
2. **Review is a workspace.** A job holds many pages. When it returns, its translations
   go into a new workspace opened for that job, where they are read, corrected, previewed
   and merged as any workspace is. Nothing is written to Shared by a job arriving.
3. **Text by text.** Each plain field, each text field inside each block, and each rich
   text is its own unit; a rich text keeps its formatting as protected tags. Pickers,
   block keys, settings and layout never leave the site. The translated language takes
   the source's block structure.
4. **Translation needs workspaces.** On a site with `CROMBOLO_WORKSPACES=false`, sending a
   job is refused, saying so. There is no second review path.

## Plan

Read from the code 2026-12-15, not run. The order is the order to build in; each step is
testable on its own, and steps 1 to 5 are useful without 6 and 7.

1. **What is behind.** A language's translation records the source language's event it
   was made from. Values are append-only, each tied to an event (`property_value.event_id`,
   `docs/data-model.md`), so "behind" is any source value of the page with a later event,
   and "by which changes" is those values' properties. A new table,
   `translation_source(node_id, language_id, source_language_id, source_event_id, job_id)`,
   in a migration named for the release it ships in. A language edited by hand is not
   marked translated; an editor can mark it up to date. The page's source language is the
   site's default language unless the job names another.
2. **The units of a page.** A walker that, given a page's type and one language's values,
   answers its translatable units, each with a stable id: property alias, then for a block
   its content key and the property inside it, to any depth. Which editors hold text
   (text box, text area, rich text, markdown, and the captions pickers carry) is a list
   beside the editor catalogue; everything else is structure. `valueText`
   (`packages/data/src/search-text.ts`) walks values for search by skipping structural
   keys; this one is driven by the types, because it must also write back. Its reverse
   takes the source's value and the translated units and builds the target language's
   value, renewing nothing but the text. Pure functions, in `packages/content`.
3. **Jobs.** `translation_job` (who sent it, source and target languages, how it leaves,
   state: `sent`, `returned`, `in review`, `merged`, `cancelled`) and
   `translation_job_item` (page or dictionary item, target language, the source event it
   was read at, the units sent, what came back, any refusal). Sending needs the Browse
   permission on each page and the right to edit each target language. Dictionary items
   are items of a job as pages are. Routes under the back office's own API, and the
   remote protocol, so `--profile` works.
4. **XLIFF out and in.** XLIFF 2.0, one `<file>` per page and target language, one
   `<unit>` per unit with its id, rich text's tags as inline codes. Import matches units
   by id, refuses a file for another job, and reports each unit it could not place: a
   block deleted since, a field whose type changed, a value the type refuses. In
   `packages/transfer`. Every operation has its `crombolo translation` command, listed
   in the acceptance criteria, built with the step that adds the operation.
5. **Return into a workspace.** Importing a job opens a workspace named for it, owned by
   whoever sent it, and writes each target language's draft there through the same
   operations an editor's save uses, so permissions, validation, events and the audit log
   are theirs. It is an ordinary workspace, editable, not a staged one (`stagedReadOnly`,
   story `383`), because reviewers correct text in it. A source changed since the job was
   sent is flagged on the item and shown in the workspace. Merging the workspace records
   `translation_source` for each language merged and closes the job.
6. **The connector.** `TranslationConnector` in `packages/core`, named in
   `crombolo.config.ts` as `commerce` is, checked at boot (`commerceConnectorProblems` is
   the pattern), every call bounded. It answers its name, the languages it translates
   between, and either `translate(units)` at once or `submit(job)` then `collect(job)`
   for a service that takes days. A job sent through it is collected by a background job
   on the node that runs them, and returns as step 5 does. A sample connector for tests,
   as `@crombolo/commerce-sample` is.
7. **DeepL.** `@crombolo/deepl`: `translate` over DeepL's API with its tag handling for
   rich text, its language codes mapped from the site's, its glossary left for later.
   Tested against a stand-in of the API; tried against the real one before the story
   closes. No request is made until a site names it.
8. **The back office.** On a page: each language's state (up to date, behind and by what,
   never translated) and "Send for translation". A Translations screen listing jobs, with
   a job's items, its file to download, a file to upload, and a link to its workspace.
   Short text, no jargon; our own dialogs (`ask()`), not the browser's.
9. **Docs and tests.** `docs/translation.md` as the guide; `features.md`,
   `configuration.md`, `data-model.md`, `operations.md` and the CLI reference. Unit tests
   on both databases for 1 to 6; an integration test: a job exported, its file translated
   by a script, imported, reviewed in its workspace and merged, between two processes.

**Risks.**
- **Size.** This is larger than L as planned. Steps 1 to 5 and 8 are a release on their
  own; 6 and 7 can follow in the next.
- **The walker.** Every block editor, nested blocks, and blocks whose properties vary by
  language inside an invariant block list each need a case. The one reader of block
  values story `345` made is where to start.
- **The client.** Step 8's screens are ours, but a language's state on Umbraco's own
  variant picker needs a change in the fork.

## Acceptance criteria

- [ ] A page's languages show which are up to date with the source language, which are
      behind and by which changes, and which have never been translated.
- [ ] An editor sends a page, a branch or a selection, as one job, for translation into
      chosen languages; only someone who may edit those languages can.
- [ ] On a site with workspaces switched off, sending is refused, saying translation
      needs them.
- [ ] The job's file is XLIFF, holding each text to translate with its source and nothing
      that is not text: keys, pickers and settings stay on the site. A rich text's
      formatting survives a round trip through a translation tool.
- [ ] What comes back, by file or from a connector, goes into a new workspace for that
      job, as each language's draft, checked against the page's type; a unit that no
      longer fits is reported with its reason and the rest are kept.
- [ ] Nothing a job returns is in Shared, or live, until its workspace is merged; the
      workspace is reviewed, corrected, previewed and merged as any other.
- [ ] A change to the source after a job was sent is flagged on the job and in its
      workspace.
- [ ] Merging records each language as translated from the source it was read at, so the
      page shows it up to date until the source changes again.
- [ ] A site that names a translation connector sends a job through it and has it
      collected without anyone uploading a file; with none named, nothing is sent
      anywhere and nothing of a connector shows.
- [ ] `@crombolo/deepl` translates a job with a key the site gives, keeping rich text's
      formatting; a language DeepL does not have is refused when the job is sent.
- [ ] The service not answering leaves the job waiting, says so, and is tried again.
- [ ] Every operation the back office offers is a `crombolo` command too, here and with
      `--profile`, with `-o json`:
      - `translation status <page>`: each language's state, and what it is behind by;
      - `translation send <page…>`: a job for pages, a branch (`--descendants`) or
        dictionary items, into `--to` languages, by file or through the connector;
      - `translation list`, `show <job>` and `cancel <job>`;
      - `translation export <job>` and `import <job> <file>`, which says the workspace it
        opened;
      - `translation collect <job>`: asks the connector for a job now, without waiting
        for the background job;
      - `translation mark <page> --language`: marks a language up to date by hand;
      - `translation connector`: which service is named, and the languages it offers.
      Review and merge are the workspace's own commands.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Dictionary items can be sent the same way.
- [ ] Unit tests on SQLite and Postgres; an integration test of a job exported,
      translated, imported, reviewed and merged; `docs/translation.md` is the guide.
