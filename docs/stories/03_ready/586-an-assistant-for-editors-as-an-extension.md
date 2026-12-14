# 586 — An assistant for editors, as an extension

**Epic:** G — Trusting and extending bundles · **Priority:** could · **Size:** L
**Depends on:** 178, 179

## Story

As an editor, I want help drafting text, writing alt text for an image, summarising a
page and translating a field, from the field I am in, so that routine writing takes less
time; and as a site's owner I want to choose the model provider, or have none.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: most now
advertise AI help for editors.

Story `179` took the assistant out of the CMS on purpose: the CMS has no model provider,
no cloud SDK and no AI feature of its own, and an assistant is something an extension
provides. This story keeps to that. It is a first-party extension a site installs, not a
change to what `179` decided.

**What we have.** Extensions that name their publisher and ask for the permissions they
use, with screens described as data, and the back office vouching for its user to a
host's service (story `178`). The `agents` commands and `AGENTS.md` are for coding tools,
not editors.

**What it needs.**
- **A place in a field for an extension's action,** if extensions cannot add one today:
  to be checked before sizing.
- **The provider named by the site,** with its key in the site's settings, never in the
  extension; nothing is sent anywhere until one is named.
- **Everything proposed, nothing applied:** a suggestion is shown, and the editor takes
  it or not; it is saved by the editor's own save, with their permissions.

## Decisions

Open, to be asked one at a time before building:

1. **Whether to build it at all,** given `179`, or leave it to others and document how.
2. **Which providers first,** and whether a model the site runs itself is one.
3. **What it may read:** the field alone, the page, or the site's other content.

## Acceptance criteria

- [ ] The extension installs as any other, asking for the permissions it uses, and a site
      without it has nothing of an assistant.
- [ ] With no provider named, its actions say how to name one and send nothing.
- [ ] In a text field, rich text and an image's alt text, an editor asks for a draft, a
      rewrite, a summary or a translation, and sees a suggestion to accept or discard.
- [ ] A suggestion is never saved or published on its own.
- [ ] What is sent to the provider is listed in the extension's documentation, and each
      request is recorded in the extension's activity, without the text.
- [ ] An administrator can switch it off for a user group.
- [ ] From the command line: the extension is installed, granted and switched off with
      the `extension` commands there are; `crombolo extension settings` names the
      provider and its key; and the extension adds `crombolo assistant suggest <page>
      --property --action`, which prints a suggestion and saves nothing, so its actions
      can be tried and scripted without the back office.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests against a stand-in provider; no model provider's SDK is added to the
      CMS's own packages.
