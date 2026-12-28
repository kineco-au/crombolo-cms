# 887 — A language permission holds when no language is named

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 862

## Story

As someone who looks after a site, I want a person limited to some languages held to them however they ask, so that nobody else's language goes live or comes down by them.

## Context

Found while building `862`, 2026-12-26. `languagesAllowed` (`packages/content/src/operations.ts`) passes when no language is named, and naming none means every
language. So someone limited to German, with Publish, can publish a page's English draft with `content publish` and no `--culture`: shown by a test.
By reading, not tested: unpublishing, publishing a page with those beneath it, several at once and bringing back use the same check. They need the permission
to publish or unpublish the page already; what they get past is the language.

`862` closed it for a save that publishes.

Two more, in the same check:

- **The back office's own save is refused for them** on a page whose shared blocks hold another language's words, though they changed none: the editor sends
  blocks in another shape than is stored. Shown through the Management API.
- **By reading, not tested:** a save sent to the Management API that gives a shared field a language may pass the check on shared fields.

## Acceptance criteria

- [x] A test shows each first.
- [x] Publishing, unpublishing, bringing back and scheduling with no language named, one page, several or a page with those beneath it, is refused
      for someone who may not use every language the page has, and changes nothing. A page that is the same in every language is as before.
- [x] Library items are held to the same.
- [x] The refusal says to name a language, on the command line with `--culture`.
- [x] Someone limited to some languages saves a page in the back office whose blocks hold others', and changes none of them.
- [x] A shared field can't be written by calling it a language's.
- [x] No new command. Tests on SQLite and Postgres, and release notes under `### Security`. (Postgres: CI run 52128963788 on the release commit, all four Postgres jobs green.)

## Implementation

- **One check** (`packages/content/src/own-languages.ts`), used by the operations of pages and of Library items. An act that
  names no language reaches every one the item has (`DocumentRepository.languagesOf`), and the refusal carries those the person may
  name, which the command line gives as `Name one with --culture: …`.
- **Asked first:** `languagesRefused` is asked of every page before any is written, before a workspace is opened for it, and in a dry
  run: by the publishing request, a schedule, `unschedule` and a rollback that publishes.
- **A save** compares both sides in one shape (`valuesCompared`): blocks as the editor is given them. The back office's save was
  refused because a language's own blocks, and those in shared fields, come back with where each shows written out.
- **A shared field** is read as the repository stores it (`valuesAsKept`): a language given to one is dropped, on the field and in a
  block, and a field that varies sent with no language is a write to each language not named.

**Which ways held, and which did not:**

| Way | No language named | Before |
| --- | --- | --- |
| Page: publish, unpublish, several, with those beneath, schedule, bring back | refused | did it, an empty list or a time for no language included |
| Page: save, save and publish, create, roll back | refused already | held (862) |
| Library: publish, unpublish, schedule, bring back, save, save and publish, create | refused | did it, another language named too |
| Library: roll back | refused already | held |
| Media: save, roll back; it is not published | refused already | held |
| Publishing a workspace: pages by language | refused already | held |
| Publishing a workspace, a release or an import, or undoing a change: Library items, media, a time for every language | refused | did it |
| Rolling back with `--publish`, on a hosted site | refused before the rollback | published every language, one named or not |
| A site's own code, and MCP | through the operations above | as those |
| A time that comes due | the site's own, asked when it was set | the same |

Tests cover each but these, which are by reading and share the same check: a release, an import and undoing a change
(`mergeRefusals`, tested through a workspace), a site's own code and MCP.

**Choices:**

- Taking down a mandatory language takes the whole page down, so naming it alone is refused where another live language is not theirs.
- `content rollback --culture … --publish` publishes only what is named for someone limited to some languages, and every language for
  anyone else, as it did.
- Moving, copying, sorting, deleting and restoring from the bin act on the whole page and name no language: left as they were.

**Not covered:** `crombolo content rollback` in a site's own folder acts as the operator, who holds the database, whoever is signed in.
A property a group may only read is still compared as stored, so blocks in one may be refused on a save that changed nothing
(by reading, not tested).
