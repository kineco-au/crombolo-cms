# Publishing from a site's own back-office code

**Status:** the calls accepted, as story `785`; the named places and the promise proposed · **Date:** 2026-12-24

Give a site's own back-office code three things to rely on: a call for each publishing action, named
places in the publishing screens that it may fill or replace, and a promise about both that an upgrade
keeps or says it has broken. Asked for by people who host Crombolo, as three requests. They are one
proposal because each is little use without the others. What is said of today is from the docs and the
code, not tried.

## The problem

A site's own code runs in the back office from `backoffice.entryPoints`, its staff screens and its panels
(stories `431`, `437` and `438`). One that wants its own publish button, or a line in a page's status, has
this to work with:

- **Umbraco's extension registry.** An entry point is handed it, and `overwrites` replaces any element or
  action by its alias. Nothing says which aliases are safe to rely on. One renamed in an upgrade leaves
  the replacement matching nothing, with no error.
- **The Management API,** which does each step: open a workspace, save, publish there, merge. The order,
  the refusals, and the tidying up when one fails are in the plugin
  (`publish-to-main-model.js`, `covered-save.js`), for its own buttons.
- **`@crombolo/crombolo/workspace`** (story `553`), which reads and chooses the person's workspace. It is
  the one contract of this kind, and it is kept between releases.

So a button of the site's own either copies what ours do and drifts from them, or does less.

## Who this is for

The requests say "a developer of a back office extension". **An installed extension runs no code in the
back office:** story `431` retired that, and its screens are described and drawn for it. So this is for
the site's own code, or an ordinary npm package that the site's code imports. Letting extensions run code
there again is not proposed.

## The proposal

### 1. A call for each publishing action

A module beside the one for workspaces, `@crombolo/crombolo/publishing`:

| Call | What it does |
|---|---|
| `saveDraft(page, { into })` | Saves a page's draft into a workspace, or a new one |
| `publish(page, { cultures, below })` | Publishes it, with the pages below if asked |
| `schedule(page, { publishAt, unpublishAt, cultures })` | Sets its times |
| `unpublish(page, { cultures })` | Takes it down |
| `merge(workspace, { at })` | Merges a workspace, at a time if given |

- **Each does the whole job,** a workspace opened, merged and tidied up included, and answers one of
  three things: done, sent for approval, or refused and why.
- **Each can be tried,** `{ dryRun: true }`, answering what it would do, what it would lose and what
  would refuse it, and changing nothing.
- **No new way round anything.** Permissions, workflows, conflicts, merge choices and the audit log apply
  as they do to our own buttons, because the server applies them. The calls add no rights.
- **A failure says where the work is:** the workspace that holds it, or that it is still in the editor.
- **One behaviour.** Our own buttons are moved onto the same calls. That is what keeps them true.

### 2. Named places

| Place | Where |
|---|---|
| `page-actions` | The buttons at the foot of a page, and their menus |
| `page-status` | What a page says of its state |
| `workspace-actions` | What may be done with a workspace |
| `publish-dialog`, `schedule-dialog`, `unpublish-dialog` | A part inside each dialog |

- **Each is handed** the item, its language, its workspace and what the person may do.
- **Each says whether it is filled or replaced.** Adding to a place is always possible. Replacing what is
  there is offered where doing without ours is safe.
- **With nothing in a place,** the screen is as it is now.
- **Overwriting anything else** still works and is still at the site's own risk, and the docs say so.

The schedule dialog has one such opening already, for the merge's question (story `778`), which the plugin
fills itself.

### 3. The promise

- **Written down and typed.** The calls and places are in the docs and the public types, and are held by
  the export snapshot, as the rest of `@crombolo/crombolo` is.
- **A version of its own,** a whole number that goes up only when something is taken away or changes
  meaning. An entry point says which it was written for.
- **When an upgrade breaks one,** the start-up log, `crombolo status` and `crombolo upgrade check` name the
  module and what it used, and our own element shows in its place.

## How it would work

- **The calls** belong on the server for the most part: one request that opens, writes, merges and undoes
  what it opened. Today that is several requests from the browser, so a tab closed halfway leaves a
  workspace open. The command line does the same work in code of its own, and could use the same request.
- **What is typed but not saved** lives in the browser, in Umbraco's editor. A call for the page that is
  open has to save it first, as our buttons do, and one for another page does not.
- **The dialogs are Umbraco's.** Each place in one is an opening in the fork, kept at every update of the
  vendored client.
- **Knowing what a module uses** without running it means that it declares it. A place filled is declared
  when it is registered. A call used is an import, which the build of the site's code can read.

## Alternatives considered

- **Document the aliases that are safe today,** and nothing more. Cheap, and useful at once. Most of those
  aliases are Umbraco's and not ours to promise. It could be the first step.
- **The calls alone,** without the places. A site can put its own button in a panel or a screen now. This
  is most of the value for the least to keep.
- **Described places for installed extensions,** as their screens are: an extension answers what to show
  and nothing of it runs in the page. A different feature, and one that could use the same places later.
- **Leave it.** Sites go on copying our buttons, and find out at an upgrade.

## Pros and cons

**For.**
- A site's button does what ours does, including the parts nobody remembers: the failure halfway, the
  workflow that covers a page below.
- Our own buttons and the command line stop being two versions of the same steps.
- An upgrade says what it broke before an editor finds it.

**Against.**
- It is a promise for years. Every place is a part of the screen we can no longer move freely, and the
  publishing screens changed in most releases this month.
- Moving our own buttons onto new calls risks what works, for no change an editor sees.
- Openings in Umbraco's dialogs are more to carry in the fork.
- Few sites write back-office code. Those that host many are the ones asking.

## Recommendation

Accept the calls, and hold the places until the calls have been used. In order:

1. **The calls,** with our own buttons and the command line on them, marked as not yet promised.
2. **The version and what an upgrade says,** when the calls are promised.
3. **The places,** `page-actions` and `page-status` first, the dialogs last and only for a need someone
   can name.

Settle with story `618`, which says what 1.0 promises, whether any of this is promised in 1.0. The
suggestion is that it is not.

## Open decisions

1. **Who it is for.** Recommended: a site's own code and the packages it imports, as above.
2. **Before or after 1.0.** Recommended: after, so that 1.0 does not promise screens still changing.
3. **One request on the server, or steps in the browser.** Recommended: the server, so that nothing is
   left half done and every caller shares it.
4. **Whether a call may show our own dialogs,** for a conflict or a merge's question, or only answers that
   it needs one. Recommended: it answers, and a second set of calls opens the dialogs.
5. **Which places may be replaced and not only added to.** Recommended: none at first.
6. **What happens to a module written for an older version.** Recommended: it is left out and named, with
   ours in its place. The alternative is to run it and warn.
7. **Whether merging at a time is offered where no workflow applies.** Today only an approval can carry a
   time, though the merge itself can take one. Recommended: a story of its own.

## Outline of the work

- **The server:** one request for each action, with a dry run, its answers and what it undoes; tested on
  both databases against permissions, workflows, conflicts and merge choices.
- **The module:** `@crombolo/crombolo/publishing`, its types, and the open editor saved first.
- **Our own buttons** and the command line's `content publish`, `content unpublish` and `workspace merge`
  moved onto it, their tests unchanged.
- **The version:** declared by an entry point, checked at start, by `crombolo status` and by
  `crombolo upgrade check`.
- **The places:** registered by name, what each is handed, the fork's openings; drawn on the board and
  approved first.
- **Docs:** a page of its own, `rendering.md` ("Staff screens"), the release notes, and an example in the
  demo site.
