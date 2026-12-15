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
- **Knowing what is out of date:** for each language of a page, what the
  source language said when it was last translated, so a later change to the source shows.
- **A job:** the pages sent and into which language, by whom, its state, and what came back, held as
  drafts for review, never published by arriving.
- **A way out and in:** a file a translator or agency can work in (XLIFF is the common
  one). Sending through a translation service is story `600`.

## Decisions

Decided 2026-12-15, each asked on its own:

1. **XLIFF files here, a service in story `600`.** Both were first to be in this story;
   split the same day (decision 7).
2. **Review is a workspace.** A job holds many pages. When it returns, its translations
   go into a new workspace opened for that job, where they are read, corrected, previewed
   and merged as any workspace is. Nothing is written to Shared by a job arriving.
3. **Text by text.** Each plain field, each text field inside each block, and each rich
   text is its own unit; a rich text keeps its formatting as protected tags. Pickers,
   block keys, settings and layout never leave the site. The translated language takes
   the source's block structure.
4. **Translation needs workspaces.** On a site with `CROMBOLO_WORKSPACES=false`, sending a
   job is refused, saying so. There is no second review path.
5. **Changed texts by default, the whole page by choice.** A page already translated sends
   only the texts that are new or changed since each was last translated, so wording
   corrected by hand stays and is not paid for twice. The sender can choose the whole page.
   The source is therefore recorded for each text, not only for each language.
6. **A job has one target language.** An XLIFF 2.0 file holds one, and languages come back
   at different times. Sending into three languages makes three jobs, each with its own
   file, workspace, review and merge.
7. **Split in two.** Tracking, jobs, files, review, the screens and their commands are this
   story; the connector and DeepL are story `600`.

## Plan

Read from the code 2026-12-15, not run. The order is the order to build in; each step is
testable on its own.

1. **What is behind.** For each text of a translated language, what its source said when it
   was translated: a new table, `translation_source(node_id, language_id, unit_id,
   source_language_id, source_hash, source_event_id, job_id)`, in a migration named for the
   release it ships in. The hash is what is compared: a block editor's texts share one
   value and so one event (`property_value.event_id`, `docs/data-model.md`), which cannot
   say which of them changed. A text is behind when its source's hash differs, and new when
   it has no row. A language edited by hand is not marked translated; an editor can mark it
   up to date, which records every text as it stands. The page's source language is the
   site's default language unless the job names another. Uses the units of step 2, so the
   two are built together.
2. **The units of a page.** A walker that, given a page's type and one language's values,
   answers its translatable units, each with a stable id: property alias, then for a block
   its content key and the property inside it, to any depth. Which editors hold text
   (text box, text area, rich text, markdown, and the captions pickers carry) is a list
   beside the editor catalogue; everything else is structure. `valueText`
   (`packages/data/src/search-text.ts`) walks values for search by skipping structural
   keys; this one is driven by the types, because it must also write back. Its reverse
   takes the source's value and the translated units and builds the target language's
   value, with the target's present text for a unit that was not sent. Pure functions, in `packages/content`.
3. **Jobs.** `translation_job` (who sent it, the source and the one target language, how it leaves,
   state: `sent`, `returned`, `in review`, `merged`, `cancelled`) and
   `translation_job_item` (page or dictionary item, the source event it
   was read at, the units sent with each one's source hash, what came back, any refusal). Sending needs the Browse
   permission on each page and the right to edit each target language. Sending into several languages makes a job
   for each. Dictionary items
   are items of a job as pages are. Routes under the back office's own API, and the
   remote protocol, so `--profile` works.
4. **XLIFF out and in.** XLIFF 2.0, a document per job, as its target language is the
   document's, with one `<file>` per page and one
   `<unit>` per unit with its id, rich text's tags as inline codes. Import matches units
   by id, refuses a file for another job, and reports each unit it could not place: a
   block deleted since, a field whose type changed, a value the type refuses. In
   `packages/transfer`. Every operation has its `crombolo translation` command, listed
   in the acceptance criteria, built with the step that adds the operation.
5. **Return into a workspace.** Importing a job opens a workspace named for it, owned by
   whoever sent it, and writes the target language's draft there through the same
   operations an editor's save uses, so permissions, validation, events and the audit log
   are theirs. It is an ordinary workspace, editable, not a staged one (`stagedReadOnly`,
   story `383`), because reviewers correct text in it. A source changed since the job was
   sent is flagged on the item and shown in the workspace. Merging the workspace records
   `translation_source` for each text merged and closes the job.
6. **The back office.** On a page: each language's state (up to date, behind and by what,
   never translated) and "Send for translation", with a choice of changed texts or the whole
   page. A Translations screen listing jobs, with
   a job's items, its file to download, a file to upload, and a link to its workspace.
   Short text, no jargon; our own dialogs (`ask()`), not the browser's.
7. **Docs and tests.** `docs/translation.md` as the guide; `features.md`,
   `configuration.md`, `data-model.md`, `operations.md` and the CLI reference. Unit tests
   on both databases for 1 to 5; an integration test: a job exported, its file translated
   by a script, imported, reviewed in its workspace and merged, between two processes.

**Risks.**
- **The walker.** Every block editor, nested blocks, and blocks whose properties vary by
  language inside an invariant block list each need a case. The one reader of block
  values story `345` made is where to start.
- **The client.** Step 6's screens are ours, but a language's state on Umbraco's own
  variant picker needs a change in the fork.

## Acceptance criteria

- [x] A page's languages show which are up to date with the source language, which are
      behind and by which changes, and which have never been translated.
- [x] An editor sends a page, a branch or a selection, for translation into chosen
      languages, making one job for each language; only someone who may edit those languages can.
- [x] A page translated before sends only its new and changed texts, unless the whole page
      is chosen; what returns leaves every text that was not sent as it was.
- [x] On a site with workspaces switched off, sending is refused, saying translation
      needs them.
- [x] The job's file is XLIFF, holding each text to translate with its source and nothing
      that is not text: keys, pickers and settings stay on the site. A rich text's
      formatting survives a round trip through a translation tool.
- [x] What comes back goes into a new workspace for that job, as the language's draft, checked against the page's type; a unit that no
      longer fits is reported with its reason and the rest are kept.
- [x] Nothing a job returns is in Shared, or live, until its workspace is merged; the
      workspace is reviewed, corrected, previewed and merged as any other.
- [x] A change to the source after a job was sent is flagged on the job and in its
      workspace.
- [x] Merging records each text as translated from the source it was read at, so the
      page shows the language up to date until the source changes again.
- [x] Every operation the back office offers is a `crombolo` command too, here and with
      `--profile`, with `-o json`:
      - `translation status <page>`: each language's state, and what it is behind by;
      - `translation send <page…>`: a job for pages, a branch (`--descendants`) or
        dictionary items, into each `--to` language, changed texts or the whole page (`--all`);
      - `translation list`, `show <job>` and `cancel <job>`;
      - `translation export <job>` and `import <job> <file>`, which says the workspace it
        opened;
      - `translation mark <page> --language`: marks a language up to date by hand.
      Review and merge are the workspace's own commands.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [x] Dictionary items can be sent the same way.
- [x] Unit tests on SQLite and Postgres; an integration test of a job exported,
      translated, imported, reviewed and merged; `docs/translation.md` is the guide.

## As built

The guide is [`docs/translation.md`](../../translation.md). Where it differs from the plan:

- **Migration 126**, `AddTranslationJobs`. `translation_source` has a row per item and language
  with a hash per text, not a row per text. Job states are `sent`, `review`, `done` and
  `cancelled`.
- **Dictionary items are reviewed in the workspace's own dictionary** (story `392`), as its
  pages are.
- **Two languages merge in turn.** A block list every language shares, and a dictionary item,
  now merge by language in every workspace (`mergeBlockLanguages`, `mergeDictionaryLines`).
  Before, each language's job after the first would have been a conflict.
- **A source changed since it was sent** is flagged on the job and on the page's Info tab,
  which is read the same inside the workspace.
- **A selection** is pages chosen in a list, or picked on the Translations screen.
- **On a site with one language** none of the screens are there.
- **Umbraco's own variant picker** shows nothing of a language's state: it needs the fork, and
  was left out.
