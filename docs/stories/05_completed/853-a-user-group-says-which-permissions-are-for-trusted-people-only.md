# 853 — A user group says which permissions are for trusted people only

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** 854, 855, 856, 857

## Story

As an administrator setting up a user group, I want to see what *Settings* and *Code* let someone do before I turn them on, so
that I give them only to people I trust with it.

## Context

Asked for on 2026-12-26. A group's *Access* tab says one mild line for each area, and marks none:

- **Settings:** "Redirects, logs, webhooks, extensions and the site's other tools." It does not say that someone with it can
  hide the site from search engines, tell any address when content changes, change how extensions are set up, finish a
  waiting content import, or read who signed in, from where, and every change made.
- **Code:** "Templates, components, stylesheets, scripts and workflows", and types and forms once `854` is built. It does not say that what they write runs on the
  server, as the site, which `docs/permissions.md` ("What Code reaches") does.

What *Settings* alone does not give, so the words must not suggest it: installing or removing an extension and setting up
e-mail (administrators), changing a workflow (*Code* too), and managing users (*Users* too).

The words are in two places: `AREAS` in `packages/backoffice-host/plugin/group-editor-words.js`, and `SECTION_NAMES` in
`packages/core/src/permission-names.ts`, for `crombolo users groups sections`. The *Data Transfer* tab already marks its
strongest permissions in amber (`.transfer.warning` in `group-editor.js`).

A CI job acts as user groups too, chosen with `crombolo remote trust add --group` and `remote trust groups`. The back office's
*CI access* screen does not offer them.

## Plan

1. The design: boards 10 and 11 of "Designs for 0.114.0". Each of the seven keeps its description, and has an amber tag, *Trusted
   people only*, and a line of its own:
   - **Settings:** "They can hide the site from search engines, redirect visitors, and see who signed in and from where."
   - **Code:** "What they write runs on the server and can reach everything on it."
   - **Form entries:** "They can read names, email addresses and other personal details." Added on 2026-12-26: any access to
     entries is for trusted people.
   - **Members:** "They can read members' personal details, and change or delete their accounts." Added the same day.
   - **Custom tables** (`855`): "They can read rows that may hold personal details." Added the same day.
   - **Releases** (`856`): "They can choose what goes live together, and when." Added the same day.
   - **Users:** "They can see everyone's email address, and reset their passwords." Added the same day, with story `857`.
2. *Insights*, unmarked, is described as "The site's analytics: its most viewed pages, and what visitors search for." It says only
   "What visitors search the site for." today, which leaves out *Top pages*. Asked for on 2026-12-26.
3. The words and the amber mark on the *Access* tab.
4. The same words from the command line, and in `docs/permissions.md`.

## Acceptance criteria

- [x] The design and its words are approved before the build: boards 10 and 11, 2026-12-26.
- [x] A group's *Access* tab says what *Settings*, *Code*, *Form entries*, *Members*, *Custom tables*, *Releases* and *Users* let
      someone do, whether each is on or off, and marks them.
- [x] *Insights* is described by its new line on the *Access* tab, in `users groups sections` and in `docs/permissions.md`.
- [x] The mark is not by colour alone, and a screen reader is told it.
- [x] `crombolo users groups sections` says the same of *Settings*, *Code*, *Members*, *Custom tables*, *Releases* and *Users*, the
      permissions list of form entries, and `-o json` gives which are marked.
- [x] `remote trust add` and `remote trust groups` say so when a group given to a CI job holds one of the seven. They refuse
      nothing, and `-o json` is not broken by it.
- [x] `docs/permissions.md` has *What Settings reaches*, beside *What Code reaches*.
- [x] Who may do what is unchanged. No new command: the ones there are say more.
- [x] A test holds the back office's words for each to the command line's, with release notes.

## Implementation

- **The words** are `trusted` on an area in `group-editor-words.js`, and on `SECTION_NAMES` and form entries' three permissions in
  `permission-names.ts`. `tests/trusted-people.test.ts` holds one to the other, and *Insights*' and *Settings*' descriptions too.
- **The Access tab:** `#renderAreaHead` in `group-editor.js` draws every area's switch, name and line. A marked one has an icon and
  *Trusted people only* in words, and its switch is described by both, so a screen reader is told with it.
- **The command line:** `users groups sections` and `users groups permissions` say it beneath, and `-o json` has `trustedOnly`, with
  the words as `trusted`. Any of form entries' permissions counts.
- **A CI job's groups:** the site answers a trust rule with `trusted`, `{ group, areas }` for each group holding one of the seven
  (`trustedAreasOf`), and `remote trust add` and `remote trust groups` say a line for each. A site before 0.114.0 sends none, so
  nothing is said.
- **No colour on the command line:** it uses none anywhere, so the board's amber is words alone there.
