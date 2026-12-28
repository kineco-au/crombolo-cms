# 946 — Languages are settings of the whole site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 888, 897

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
them, may hold such a change, and scripts may use `crombolo languages … --workspace`.

**To decide when it is planned:** what becomes of a language change held in a workspace at the upgrade: named and left out, or offered for Main; what a bundle
or an import that brings a language does; and whether a language not shown yet can be a mandatory one. The switch and the *Languages* screen are drawn on a
design board first.

## Acceptance criteria

- [ ] A language added in Main can be written in, compared and shown on its site in every open workspace, with no update from Main.
- [ ] Adding, changing or removing one in a workspace is refused in the back office, the API and the command line, saying to do it in Main.
- [ ] Removing one in Main says first which open workspaces hold something in it, with counts, and what becomes of that.
- [ ] While a language isn’t shown to visitors, nothing of it is served or listed: pages, addresses, the sitemap, search, the Delivery API, the helpers a template lists
      languages with, and a front end built apart. Someone signed in to the back office can preview it.
- [ ] Turning the switch off shows all that was published in it at once.
- [ ] A language change held in a workspace from before the upgrade is handled as decided, and never lost unsaid. `crombolo upgrade check` names those workspaces.
- [ ] Undoing a publish made before the upgrade that added or removed a language still does what it says, or is refused with why.
- [ ] `crombolo languages add` and `update` set the switch, and `list` shows it, here and with `--profile`. An older site says that it can’t.
- [ ] The docs and release notes say what a script does instead, with tests on SQLite and Postgres.
