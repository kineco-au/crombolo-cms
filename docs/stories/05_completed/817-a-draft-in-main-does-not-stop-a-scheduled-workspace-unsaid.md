# 817 — A draft in Main does not stop a scheduled workspace unsaid

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.113.0
**Depends on:** 788, 789

## Story

As an editor who saves a page in Main, I want to be told when that stops a workspace that is scheduled, so
that a campaign does not fail to go live because of a draft I left.

## Context

Story `789` decided that a draft in Main is in nobody's way until it is published. But publishing a
workspace also publishes Main's unpublished changes to the same page, which has to be accepted
(`publishes-shared-draft`), and nobody is there to accept it at the scheduled time. So the draft does stop it.

Reproduced 2026-12-25, with Spring sale scheduled to change Home's *Body*:

1. An administrator saves Home in Main with a different *More*, a field the workspace never touches. Nothing is said.
2. At the next check the workspace is marked as unable to publish: "Publishing "Home" also publishes
   changes made to it in Main that were not published". Its scheduler is told.
3. If nobody acts, it is not published at its time.

The scheduler can see it coming. Whoever saved the draft, and could undo it, is told nothing.

## Decided

Maintainer, 2026-12-25: **whoever saves the draft is warned,** in the words publishing over a scheduled workspace
already uses ("Spring sale changes this on 4 January", *Save anyway*, *Cancel*), then allowed. Saved anyway, the
workspace still stops until someone settles it, and its scheduler is told, as now. Not chosen: publishing the
workspace without the draft, much larger; publishing the draft with it.

Maintainer, 2026-12-25, planning it: **agreeing to a draft as a workspace is scheduled covers that draft as it was.**
Today the agreement (`publishes-shared-draft:<page>` in `go_live_accepted`) covers any later edit too, so half-finished
text can go live unsaid. Edited again, whoever saves it is warned; saved anyway, the workspace stops and its
scheduler is told. Not chosen: keeping that and only warning.

Taken as defaults, not asked:

- **Any draft of a page the workspace publishes is warned of,** in a field it changes or not: either stops it.
- **Once warned, the same person is not asked again** for that page and that workspace's time.
- **The site's own code** is let through and the scheduler told, as in `789`.

## Plan

Planned 2026-12-25, after reading the code:

1. **The stop is for the languages published.** `planWorkspaceMerge` asks of the page's `edited` as a whole
   (`sharedEdited`), so an English draft stops a workspace that publishes German alone, though English is never
   published. It asks of each language's instead.
2. **The draft is noticed at the checkpoint** every write to Main passes (`scheduled-in-main.ts`), which sees a page's
   latest event already. A restored version, an import and a collected translation are covered with it, and a
   save that publishes too leaves no draft to ask about.
3. **Asked once, from the page's history:** not of someone who has saved a draft of it since the time was
   set. Nothing new is stored. A new time, or a new draft after a publish, asks again.
4. **An agreement names the draft it was for,** by its event. One made before the upgrade stands for the draft as it
   is at the upgrade.
5. **No new screen:** the dialog story `789` made asks it.

## Acceptance criteria

- [x] Whoever saves a draft in Main that would stop a scheduled workspace knows it before leaving the page.
- [x] It is told once for a page, not at every save.
- [x] A language or a page the workspace does not publish is not warned of.
- [x] `crombolo content update`, in a site's own folder, says the same, with `--accept scheduled` to go ahead.
- [x] A draft in a language the workspace does not publish no longer stops it.
- [x] A draft agreed to and then edited stops the workspace, its scheduler told; left alone, it does not.
- [x] *Save and publish* in one go is not asked about a draft it does not leave; nor is anyone where nothing is
      scheduled, with nothing more read for it.
- [x] Release notes, under breaking changes: a program saving a draft in Main can now be refused with a `409`.
- [x] A draft saved before the workspace was scheduled is still asked about as it is scheduled.
- [x] Tests on SQLite and Postgres, run on SQLite here and on Postgres by CI; `docs/workspaces.md`, "In the way";
      release notes.

## Implementation

- **Per language (plan 1).** `WorkspacePageMerge.cultures[].sharedEdited` carries Main's `edited` for each language;
  `planWorkspaceMerge` raises `publishes-shared-draft` only where a language it publishes has a draft (a page in none
  keeps the page's `edited`). `tests/workspace-languages.test.ts` changed with it: taking the site's Danish, nothing is
  asked, as only English is published.
- **At the checkpoint (plan 2).** `scheduled-in-main.ts` reads the plan its touches come from (`plannedIn`) and, for a
  page whose latest event this write moved and whose draft the plan would publish, adds the page, with no field, to what
  is in the way: the dialog of `789` says "Spring sale changes this on 4 January" / "Home" / *Save anyway*, *Cancel*.
  No new sentence. A save published in the same request leaves no draft; a write publishing in a second step
  (`askBeforeServing`) marks the page in `MainWriter.serving` and is not asked of the draft between.
- **Asked once (plan 3).** Not asked, only the scheduler told, where the page already had a draft in a language
  published (read at `begin`, from `edited`) and this person has an event on it in Main since the time was set and
  since its last publish. The command line on the box (`operator`) is asked each time.
- **Agreements (plan 4).** Scheduling names each draft agreed to as `publishes-shared-draft:<page>@<event>` in
  `go_live_accepted` (`draftsNamed`, through a new `named` option of the go-live service). `mergeBlockers` takes a named
  agreement over one by kind or page. Accepting again replaces a named one (`acceptedAgain`). One naming no event, kept
  before the upgrade, or held by an approval or a release, is named at the first edit let through, at the event the
  draft was at (`draftPinned`, `WorkspaceGoLiveRepository.agreed`); an approval's check and publish add the time's named
  agreements to its own. A scheduled one published first (the silent writer) moves an agreement on to its own event
  (`draftMoved`). No migration.
- **Choices.** A draft is an item with no `field` in `scheduled`. A release is not named at scheduling, only at the
  first edit; scheduling it, or an approved workspace, again re-agrees to the draft as it is.
- **Gaps.** `crombolo content update` has no `--profile`, so only the local command was built and tested; the criterion
  named it by mistake and was corrected as the story closed. Story `831` gives the command `--profile`. A publish in Main of one language of a page that keeps a draft in another moves its latest event, and is
  asked about as an edit. Postgres runs in CI only; the browser test `scheduled-clashes.browser.ts` (new: *Save anyway*
  on a draft) has not run here, but the same was seen on a throwaway site.

