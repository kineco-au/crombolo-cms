# 946 — Languages are settings of the whole site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 888, 897, 1119, 1120

## Story

As someone who looks after a site, I want a language added once for the whole site, so that its pages can be written in any workspace straight away and two people adding languages don’t block each other.

## Context

Decided by the maintainer, 2026-12-28, while settling what *Main takes changes only from a workspace* covers (`918`). A language isn’t a piece of content to
review: it touches every page, address, user group and hostname at once.

Today a workspace holds languages as a line in its copy of `schema/languages.ts`. Nothing can be written in one it adds until it is published (`897`), and two
workspaces that each add one stop each other. `896` and `898` were to mend those two; this replaces both, as neither can happen.

**What changes:**

- Languages are added, changed and removed in Main alone, by whoever may change them there today. *Main takes changes only from a workspace* and
  workflows don’t cover them, on purpose, and the docs say so.
- A workspace has Main’s languages as they are now, so its pages, Library items, blueprints, media and words can be written in a new one at once.
- **Not shown to visitors yet**, a switch on a language: its pages can be written, published and seen in a workspace’s site, and visitors get none of them, nor the language in any
  list, until it is turned off. So a language and its pages still go live together.
- `schema/languages.ts` stays, and a deploy of the site changes it as now. A workspace pushed from a checkout, or a change from another site, leaves Main’s
  languages alone and says so.

**It takes something away.** A workspace can change languages today, and `861`, `888` and `900` made that right in 0.116.0. Workspaces open at the upgrade, approved and scheduled ones among
them, may hold such a change, and scripts may write one through the API, an import or a pushed checkout. `crombolo languages` never had `--workspace`.

The switch and the *Languages* screen are drawn on a design board first.

## Plan

**Today.** The `language` table (`packages/data/src/schema/content.ts`) has no column for what visitors see. A workspace's languages are read through `workspaceLocalizationPort`
(`packages/server/src/adapters/workspace-languages.ts`) and published by `workspace-schema.ts`. `crombolo languages add`, `update` and `list` change or read `schema/languages.ts` in the
folder and have no `--profile`; `remove` has one. None has `--workspace`, so a workspace's language changes come from the back office, the API, an import and a pushed checkout.

1. **The switch:** a column by migration, shown by default, and `shown` in `language({…})` (`packages/schema`), its export, its sync and `packages/crombolo/src/schema.ts`. A file without it means shown.
   The default language is always shown: turning it off is refused, and so is making one that isn't shown the default.
2. **What visitors get:** `PublishedCache` (`packages/render/src/published-cache.ts`) builds a view for each language of `loadLanguages`. The visitors' cache leaves out those not shown; the
   draft and workspace caches keep them. A fallback goes through a language not shown to the next. The same filter in `site-search.ts`, `content-query.ts`, `media-listing.ts`, the hostnames
   that name a language, and what is queued for a search provider. Changing the switch drops the caches of every server and queues the search again.
3. **Languages out of workspaces:** `workspaceLocalizationPort` reads Main's and refuses a write, as do the staged files and a pushed `schema/languages.ts`, which is left out and named, as workflows are
   (`withMainOnly`, `674`). The languages in `workspace-schema.ts`, `workspace-language-removal.ts` and `app-languages.js` go. What undoes an earlier publish (`change-undo.ts`, `languagesPutBack`) stays and is done in Main.
4. **Removing in Main:** `languageHoldings` (`language-use.ts`) counts what open workspaces hold in its totals and doesn’t say which. It names each, with its counts. One approved or scheduled still stops it; in the others what is in the language goes with it.
5. **The commands:** routes for add, update and list with `--profile`, and `--hidden` and `--shown`.
6. **The upgrade:** a migration, and `crombolo upgrade check` names each workspace, after `workflowChanges` and migration 145.

**Decided by the maintainer, 2026-12-30:** a language change held in a workspace at the upgrade, added, changed or removed, is left out, and the workspace says which. The rest of it stays and is published as it would be, approved and scheduled ones among them: leaving this out asks for no new approval. Main's languages are changed by nobody but a person. Nothing is written in a language a workspace added, as that can't be done today (`897`), so no text is lost. `crombolo upgrade check` names each such workspace and the change, so that it can be published first.

**Decided by the maintainer, 2026-12-30:** an import, or a change from another site, with content in a language this site doesn't have is refused, naming each language and how to add it, whether or not the file carries the other site's languages. The command line has a flag that says which languages to bring in: `crombolo site import <file> --languages en-US,de-DE` brings in those and leaves the rest of the file's out. `site apply` takes it too, and both do with `--profile`. With no flag, every language in the file is brought in, or the import refused.

Settled here: what every language shares comes in as it would. A language left out is not touched here: what this site has in it stays as it is, a replace included. The report lists the languages left out, and any page or Library item left out because it has none of those named. A language named that the file has nothing in, or that this site doesn't have, is refused. The refusal for a language the site lacks gives both ways on: add it, or name the others with `--languages`. An empty site still takes its languages from its first file, only those named where the flag is given, and `site deploy` changes them as now.

**Since then, 2026-12-31,** the maintainer decided that no package brings what belongs to the whole site, an empty site being no exception. So a new site has its languages from its set-up (`1258`) and not from its first file, and `--languages` chooses among those the site has. Whether `site deploy` still changes them is a question in `1258`.

**Decided by the maintainer, 2026-12-30:** a language not shown yet can be mandatory, and counts as mandatory only once it is shown. Until then nothing is refused for want of it. Showing it says first how many live pages have nothing published in it; they stay live in their other languages, and need it at their next publish. `crombolo languages update --shown` says the number too.

**From people who host Crombolo, 2026-12-31** (from reading their code; nothing run). Languages reach their sites with content today in three ways: a move from another CMS by `contentImport()` with `firstContent: true`, which may go into a site that has content; a whole first site put over its live site by a replace, where the first site has gained a language; and an ordinary publish that adds one, carried as a change. They accept that each is refused by name before anything is written, and will add the language first, provided the way to add it is in the same release. That a host gets these in its own process is decided, below. They asked for:

- **What is missing, as data:** `contentImport` with a check, and staging a change, list the languages the site lacks with code, name, fallback, mandatory and default, not only in a sentence.
- **Adding, changing and removing a language in process** on a site in use, `vouchedBy: 'host'`, with no restart, taken up by every server, and where content editing is locked. Adding one that is there does nothing. A removal counts first what it takes away.
- **`languages` as an option of `contentImport()`**, as `--languages` is of the command.
- **Nothing broken in between:** a language added just before an import, mandatory or not, takes no page down and stops none being published until it is shown, and one with no content is in nothing visitors see. The switch above and the decision on a mandatory language not shown yet are meant to give this: a test says so for a host's order of work (add, not shown; import; show).
- **Two servers a few minutes apart:** a change made on 0.117 that carries a language, published once the receiving site is on this release, is refused by name as any other, and adds no language. The release notes say so.

**Drawn on a design board first:** the *Languages* list with the mark of one not shown; the language's editor with the switch, for an ordinary, a mandatory and the default language; showing it, with how many pages
go live; removing one, with the workspaces that hold something in it; the screen while a workspace is open, read only, with the way to Main; the mark in the language picker of a page; and what a workspace says of a change left out at the upgrade.

**Tests, failing first:** `tests/languages-not-shown.test.ts` (each place a visitor reads from), `workspace-languages.test.ts` rewritten for Main's languages, `change-undo-languages.test.ts` for a publish from before,
an upgrade with an open, an approved and a scheduled workspace, and the commands. SQLite and Postgres.

**What may break:** a 0.117.0 server beside this one doesn't know the switch and shows the language, so none is hidden until every server is upgraded; the release notes say so.

**Order:** after `1119` and `1120`. `1114` names languages among what opens read only in Main; with this story they are changed there, so its screen leaves them as they are. Before `886`, which raises the event, and `875`. The pairs and sequences have no language operation: a change to a setting of Main isn't in a workspace, and `languages-not-shown` tries it. Size L.

**Design board approved by the maintainer, 2026-12-30** (version `1798644139-da0b`, https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW): artboards 49 to 58, *Languages*, with *Not shown to visitors*. The board's files are its record: build from them.

## For people who host Crombolo

**Decided by the maintainer, 2026-12-31 (question 51, A):** people who host get calls in their own process for a language on a site in use, beside `1256`'s for member types.

1. **A language added, changed or removed.** They bring one with content today, which this story ends.
2. **Knowing what is missing before importing:** `contentCheck()` lists the languages the site lacks as data, and `contentImport()` takes the list of languages to bring, as `--languages` does.

They call from a one-off process beside the site's running servers, on the same database. From the code, not tried: a language saved, dropped or deleted writes a line that every server reads at its next poll, 5 seconds apart, and sooner on Postgres, which tells them. Their order is the languages before the replace, and removals after it.

**Built with `1256`:** `setLanguage`, `removeLanguage` and `missingLanguages` of `contentCheck()` ([api](../../api.md), "Setting member types and languages"), with `tests/host-definitions.test.ts`. A language saved now tells the running servers, which it didn't where only its name or fallback changed or it was new. **Still for this story:** `languages` as an option of `contentImport()`, which comes with `--languages`; `shown` in `setLanguage`; and which open workspaces hold something in a language that goes.

## Acceptance criteria

- [ ] The list of `1096` in `docs/architecture.md` loses each writer this takes away.
- [ ] A language added in Main can be written in, compared and shown on its site in every open workspace, with no update from Main.
- [ ] Adding, changing or removing one in a workspace is refused in the back office, the API and the command line, saying to do it in Main.
- [ ] Removing one in Main says first which open workspaces hold something in it, with counts, and what becomes of that.
- [ ] While a language isn’t shown to visitors, nothing of it is served or listed: pages, addresses, the sitemap, search, the Delivery API, the helpers a template lists
      languages with, and a front end built apart. Someone signed in to the back office can preview it.
- [ ] Turning the switch off shows all that was published in it at once.
- [ ] A mandatory language not shown yet stops no publish, by hand, from a workspace or at a set time. Once shown it does, and pages already live without it stay live. The screen and `crombolo languages update --shown` say how many those are.
- [ ] An import, or a change from another site, with content in a language the site lacks is refused, naming the languages and both ways on. With `--languages` only those named come in, in the site's folder and with `--profile`, on a dry run as well. What the site has in the others stays as it is, a replace included, and the report lists what was left out. One the file has nothing in, or the site lacks, is refused.
- [ ] A language change held in a workspace from before the upgrade is handled as decided, and never lost unsaid. `crombolo upgrade check` names those workspaces.
- [ ] Undoing a publish made before the upgrade that added or removed a language still does what it says, or is refused with why.
- [ ] `crombolo languages add` and `update` set the switch, and `list` shows it, here and with `--profile`, which `add`, `update` and `list` don’t have today. An older site says that it can’t.
- [ ] A host adds, changes or removes a language on a site in use in its own process, whole or nothing, in the audit log as the host's, with content locked and `runtimeInstalls` off. Adding one that is there does nothing. A call that only adds needs no check and no `accept`.
- [ ] Before a removal, the check names the language and what is in it, by kind with counts. The call made later takes what was shown, and is refused where more would go, with nothing written.
- [ ] Called from a process beside a running server, on SQLite and on Postgres: that server serves and offers the language, and no longer a removed one, within its poll of 5 seconds and with no restart.
- [ ] `contentCheck()` lists the languages the site lacks as data, and `contentImport()` takes the languages to bring, with the refusals `--languages` has.
- [ ] The calls are supported API, in the API docs, and say that they are there: the export itself and a capability.
- [ ] The docs and release notes say what a script does instead, with tests on SQLite and Postgres.
