# 758 — A sensitive answer is held back from search, and once its form or field is gone

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.108.0
**Depends on:** none

## Story

As a site's owner, I want a sensitive answer held back everywhere from someone without *See
sensitive answers*, so that marking a field sensitive means what it says.

## Context

Found planning story `744`, 2026-12-22, read from the code. Two ways round the permission, each
needing a back-office account that may read form entries:

- **Search:** the entries' search matches every stored answer
  (`FormEntryRepository.list`, `packages/data/src/repositories/form-entries.ts`), whoever asks. The
  answer reads *Withheld*, but the entry being found says that the guess was right, so a phone
  number can be worked out a digit at a time.
- **A deleted form or field:** what is sensitive is read from the form as it is now
  (`redactSensitive`, `packages/server/src/forms.ts`). Once a form is deleted, or a field is taken
  out of it, nothing says that the stored answers were sensitive, and an open entry shows them.

Story `744` rebuilds the entries' lists for 0.109.0 and keeps both rules.

## Decisions

Taken 2026-12-22: fixed in 0.108.0, ahead of story `744`.

1. **Search** skips sensitive answers for someone without the permission, and matches them for
   someone with it.
2. **An answer whose form or field is gone** is *Withheld* from someone without the permission,
   whatever it was, since nothing says any longer whether it was sensitive.

## Acceptance criteria

- [x] Tests first show both today.
- [x] A search by someone without the permission finds no entry by a sensitive answer, its label
      included, and by one whose form or field is gone; the totals say nothing either. With the
      permission it finds them.
- [x] An entry of a deleted form, and one with an answer to a deleted field, read *Withheld* for
      those answers without the permission, and show them with it.
- [x] The same on every way in, each traced and tested: the Inbox, a form's own list, the CSV, the
      files received with entries, the live side's Inbox through another site's account, the
      `crombolo forms entries` and `crombolo inbox` commands, and the MCP server's.
- [ ] Tests on SQLite and Postgres. (Written for both and run on SQLite; Postgres runs in CI. The
      command line's and MCP's tests are SQLite's alone, as every test of a site folder is.)
- [x] `docs/forms.md`, and the release notes under `### Security`.

## Implementation

- **One rule.** `openFields(form)` (`packages/server/src/forms.ts`) is what anyone who reads entries
  may see: the fields the form has now and does not mark sensitive, none of a form that is gone.
  `redactSensitive` withholds everything else, so every list, entry, line of what an entry says and
  live-side read follows it. An unknown field was shown before; it is now withheld.
- **The search.** `searchFor(forms, search, sensitive)` gives `FormEntryRepository.list` the open
  fields by form (`FormEntryQuery.searchable`), left out with the permission, whose query is as it
  was. In SQL a matching value's form key and field alias must be in that list, given as one JSON
  parameter (`Dialect.textRows`: `json_each`, `jsonb_array_elements_text`), so thousands of forms
  meet no limit on parameters; asked for one form, only its fields are sent. The total is counted
  by the same query. `entriesShown` takes `sensitive`, so a caller has to say.
- **Another site's Inbox** sends `sensitive=false` for a person who may not see them there (story
  547), and the live site's `form-entries-held` already took it into the access its routes are
  given, so the search honours it. The site holding the entries has to be upgraded: an older one
  still searches every answer.
- **Found on the way, and closed by the same rules:**
  - an entry's file route served a sensitive field's file to someone who knew its address; now 404
    in the words of one that is not there;
  - `form-entries/delete` with `where`, a dry run too, told who may review entries whether a
    sensitive answer was the one guessed; 403 `needs-sensitive`, the same whether or not one
    matches, for a sensitive field and one the form no longer has. Refused rather than passed over,
    as the CSV is, since a request to delete someone's data must not look done when it is not;
  - the live site's audit named a sensitive file read for another site's Media; it says "a
    sensitive file", under the form's name;
  - a *Send email* handler sent an answer to a field taken out of the form since (an entry approved
    later, or a queued run); left out unless it includes sensitive answers (`leftOutFields`).
- **Checked and sound:** the CSV (refused with a sensitive field, no column for one that is gone,
  404 for a form that is gone, and takes no search); received files (listed from the forms and
  fields there are, a sensitive one's left out of the total); the languages list and the order,
  neither of which reads an answer; the overview's counts; a workspace's losses, which count
  values; the Inbox's change event, the switcher's mark, and the audit of a decision or a deletion,
  which carry no answer; the command line and MCP, which run the site's own routes as the person;
  an extension acting as itself, which never holds the permission.
- **Left as they are, being what a form's maker chose:** *Send to URL*, *Save as content* and a
  site's own handler are given every answer, as documented; a sensitive file someone with the
  permission adds to their own site's Media is media there, under its name.
- **A closed site's workspace (from story 755's build):** real, for `forms.js`, `deferred.js` and
  `bundle.js`, and for what they ask for (`/crombolo/forms/<key>`, `/crombolo/deferred`), with the
  back office at `/crombolo`. `besideWorkspaceSites` (`workspace-access.ts`) no longer sets them
  aside, in a commit of its own.
- **Tests.** `tests/sensitive-answers.test.ts`: the search at the ten addresses that take one, by a
  value, a label, a file's name, and after the field or form is taken away; each read; the file
  route; deleting; the CSV; 3,000 forms in one search. `tests/form-entries-approvals.test.ts`: two
  sites. `tests/form-entries-cli.test.ts`: the commands, and an agent over MCP.
  `tests/forms-handlers.test.ts`, `tests/received-files.test.ts`, `tests/workspace-islands.test.ts`,
  `tests/workspace-sites.test.ts`: the rest. Each leak's test was seen to fail before its fix.
