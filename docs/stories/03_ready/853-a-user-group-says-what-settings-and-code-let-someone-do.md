# 853 — A user group says what Settings and Code let someone do

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** —

## Story

As an administrator setting up a user group, I want to see what *Settings* and *Code* let someone do before I turn them on, so
that I give them only to people I trust with it.

## Context

Asked for on 2026-12-26. A group's *Access* tab says one mild line for each area, and marks none:

- **Settings:** "Redirects, logs, webhooks, extensions and the site's other tools." It does not say that someone with it can
  hide the site from search engines, tell any address when content changes, change how extensions are set up, finish a
  waiting content import, or read who signed in, from where, and every change made.
- **Code:** "Templates, components, stylesheets, scripts and workflows." It does not say that what they write runs on the
  server, as the site, which `docs/permissions.md` ("What Code reaches") does.

What *Settings* alone does not give, so the words must not suggest it: installing or removing an extension and setting up
e-mail (administrators), changing a workflow (*Code* too), and managing users (*Users* too).

The words are in two places: `AREAS` in `packages/backoffice-host/plugin/group-editor-words.js`, and `SECTION_NAMES` in
`packages/core/src/permission-names.ts`, for `crombolo users groups sections`. The *Data Transfer* tab already marks its
strongest permissions in amber (`.transfer.warning` in `group-editor.js`).

A CI job acts as user groups too, chosen with `crombolo remote trust add --group` and `remote trust groups`. The back office's
*CI access* screen does not offer them.

## Plan

1. A design board: the *Access* tab with both areas on and off, and the final words. Approved before anything is built.
   A first draft of the words, which must stay true where changes wait in a workspace or for approval:
   - **Settings:** "Search engine visibility, redirects, webhooks, extension settings and the audit log."
   - **Code:** "Templates, components, scripts and workflows. Code runs on the server, so give it only to people you'd let
     deploy."
2. The words and the amber mark on the *Access* tab.
3. The same words from the command line, and in `docs/permissions.md`.

## Acceptance criteria

- [ ] The design and its words are approved before the build.
- [ ] A group's *Access* tab says what *Settings* and *Code* let someone do, whether each is on or off, and marks both.
- [ ] The mark is not by colour alone, and a screen reader is told it.
- [ ] `crombolo users groups sections` says the same, and `-o json` gives which are marked.
- [ ] `remote trust add` and `remote trust groups` say so when a group given to a CI job holds *Settings* or *Code*. They refuse
      nothing, and `-o json` is not broken by it.
- [ ] `docs/permissions.md` has *What Settings reaches*, beside *What Code reaches*.
- [ ] Who may do what is unchanged. No new command: the ones there are say more.
- [ ] A test holds the back office's words for both to the command line's, with release notes.
