# Permissions: a dead verb, media in steps, what a bundle may bring, and the Site gate

**Status:** proposed · **Date:** 2026-12-20

Four inconsistencies left in the permissions after stories `650`, `655`, `663` and `674` tidied the
rest (`docs/permissions.md`). Each is independent: any of them can be accepted alone.

## 1. `pages:recycle-bin-restore` is granted but never asked for

**The problem.** Restoring a page from the recycle bin asks for `pages:move`
(`packages/content/src/policy.ts`, `restore: [D.Move]`), as moving it back into the tree is a move.
`pages:recycle-bin-restore` (`Umb.DocumentRecycleBin.Restore`) is still listed, named on the group
editor ("Restore pages from the recycle bin"), and given by the *Full control* level, but no check
reads it. A group given it alone cannot restore anything; a group without it, holding Move, can.
The Library already restores with Move alone and has no such verb.

**Proposal.** Retire the verb: the group editor no longer shows it, the levels stop granting it, and
a group file naming it is accepted and ignored until 1.0, when it is refused (story `619`), as
`workspaces:merge` was (story `650`). The doc says restore needs Move, as it does today.

**Alternative.** Make restore ask for it (Move *and* Restore, or Restore alone). That changes who can
restore on every site, and splits a right nobody has asked to split.

**Recommendation.** Retire it.

## 4. Media is all or nothing

**The problem.** Pages and the Library are given in steps: see, edit, publish, full control (delete,
restore). Media has *See* and *Upload and edit* (`media:update`), which covers adding, changing,
moving and deleting. Anyone who can add an image to a page can delete or move any media the site
uses, which a site with many editors cannot prevent.

**Proposal.** Split `media:update` as the Library's verbs are split, in levels that match:

| Level | Media |
|---|---|
| See | `media:read` |
| Upload and edit | and `media:create`, `media:update` (change, rename, replace a file) |
| Full control | and `media:move`, `media:delete` (and empty the recycle bin) |

Restore asks for Move, as pages and the Library do. A migration gives every group holding
`media:update` all four new verbs, so nothing anyone can do today changes; `media:update` keeps its
name and narrows. Merges follow (`docs/permissions.md`, "Each change, directly and at a merge").

**Alternative.** Only split delete off (`media:delete`), keeping the rest in *Upload and edit*.
Smaller; covers the case that does the harm.

**Open.** Whether folders follow the items (create and delete folders with the same verbs), and
whether a media workflow (story `673`) should need anything of these.

**Recommendation.** The full split, with the migration keeping today's rights.

## 7. `remote:apply-types` lets in more than types

**The problem.** *Apply types* lets a bundle or push change a site's definitions **and its views,
styles and code**, while installing code a bundle carries (`site/`, packages) is the separate
`remote:install-code`. The name says types; what it allows is everything in the site's files short
of installed code. A CI rule given it to ship a new page type also ships template and script
changes, which the name doesn't warn of.

**Proposal.** Split it along the areas a merge already uses (`CHANGE_NEEDS`):

- `remote:apply-types` — content, media and member types, data types and forms (Types and forms);
- `remote:apply-code` — templates, shared code, stylesheets and scripts (Code);

each refused, naming the files, when a bundle or push carries what it doesn't allow. A migration
gives every group and trust rule holding `remote:apply-types` both, so nothing changes until
someone narrows it; `crombolo remote trust` and the group editor's *Data Transfer* show both.

**Alternative.** Keep one verb and rename it *Apply types and code*, so the name is honest. No
narrowing possible.

**Recommendation.** The split; the rename if a smaller change is wanted now.

## 8. The Site area is a gate in front of four others

**The problem.** Pages, Media, Library and Translation each need the *Site* area as well
(`Umb.Section.Content`), because the back office shows them under Umbraco's Content section. A group
given Pages but not Site sees nothing and gets no hint why; the group editor lets the combination be
saved. It is a leftover of how the menu is built, not a right anyone means to give.

**Proposal.** Site stops being an area a group is given. Any of Pages, Media, Library or Translation
opens the menu they sit under; Site is removed from the group editor, the levels and group files
(accepted and ignored until 1.0, then refused, story `619`). A migration needs nothing: a group
holding Pages without Site gains what it was evidently meant to have.

**Alternative.** Keep Site, and have the group editor add it when any of the four is chosen and
refuse saving one of them without it. Keeps the model; removes the trap.

**Open.** Whether removing it needs a seam in the Umbraco client fork (the section's own condition),
or the plugin's section manifest can carry it.

**Recommendation.** Remove the Site area.

## Pros and cons

- **For:** each removes a way a site's groups say something different from what they do; 4 and 7
  let a site give narrower rights than it can now.
- **Against:** 4 and 7 add verbs and a migration each; 1 and 8 retire names group files and scripts
  may use, so they wait for 1.0 to be refused.

## Outline of the work

One story each, any order: 1 (S), 4 (M, a migration), 7 (M, a migration, the remote protocol),
8 (M, possibly a fork seam). Each with `crombolo` coverage where it adds or changes a verb, tests on
both databases, `docs/permissions.md` and release notes.
