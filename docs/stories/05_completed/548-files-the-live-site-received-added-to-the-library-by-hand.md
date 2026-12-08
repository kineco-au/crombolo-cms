# 548 — Files the live site received, added to Media by hand

**Epic:** J — Forms · **Priority:** should · **Size:** M
**Depends on:** 545, 546, 547

## Story

As an editor on a working copy, I want to see the files visitors and members sent to the
live site, and to add one to my Library when I want to use it, so that such files reach
my content only when I choose and the same way as any other media.

## Context

A live site receives files in two ways:

- **With a form entry:** a file in its media store with no media item, linked from the
  entry (542 reads it through the source and never copies it).
- **From a member or an extension:** real media items, made through an extension's media
  capability.

Neither reaches the working copy. Copying them across automatically would add a second
direction of travel beside changes, with rules for what happens when both sites hold
something at the same place, and would bring visitors' files into a site where they were
never asked for.

## Shape

- **Received files, in the live side's inbox** (547): one list of both kinds, with who
  or which form each came from, when, its size and type, and a preview where the type
  has one. Filters by where it came from.
- **Add to Library** on a file: the person picks a folder, and a copy is made as a media
  item on this site, in their workspace where workspaces are on. From there it is media
  like any other and reaches the live site in a change. The received file is left as it
  is, and still linked from its entry.
- **Adding is never automatic,** and there is no setting that makes it so.
- **A media item made on the live site** offers the same action from the live side's
  Media (546). A copy keeps no tie to the original: changing or deleting either leaves
  the other.
- **Download** is offered beside it.
- **Permissions:** seeing the list needs the form-entry right for a form's files (and
  the sensitive toggle for a sensitive field's), or the Media right for media items.
  Adding needs the right to create media on this site.
- **The copy is audited on both sites,** naming the person.

## Decided in planning (2026-12-08)

1. **One route on the live site lists what it received:** `received/files?from=&form=&skip=
   &take=`, GET only, behind a `received-files` capability. It walks the forms' file fields
   and the media made there (546's `madeThere`), newest first, each with where it came from
   (a form and its entry, a member, an extension), when, its size and type, and whether a
   sensitive field holds it, paged together. The live site applies its account's rights;
   this side drops a sensitive field's file for someone without the sensitive right.
2. **The live site's audit is written as the file is read:** Add to Library fetches the file
   with `for=library` and the person named (`Crombolo-Acting-For`), and the live site records
   "<person> on <site> added <file> to their Library". No write route, so a locked live site
   takes it as it is.
3. **A file added before says so and may be added again:** this site's audit gives "Added
   on <date> by <person>, to <folder>", linking to the media item; Add makes another copy.
   Nothing else ties a copy to its original.
4. **The copy goes where an upload by the person would:** their workspace on this side
   (opened for them where the site requires one), or Shared where they work there; the
   folder picker shows that place's folders.


- [x] The live side's inbox lists files sent with entries and media made on the live
      site, each with where it came from.
- [x] Add to Library makes a media item on this site, in the person's workspace, and
      leaves the original untouched.
- [x] Nothing is copied without that action.
- [x] A file of a sensitive field is hidden from someone without the sensitive right.
- [x] Both sites' audits name the person who added a file.
- [x] Check and tests are clean, with a test against two real sites.

## Built

- **Called "Add to Media", not "Add to Library":** in Crombolo the Library is where elements,
  forms and menus are kept, and the copy is a media item.
- **The live site** (`remote-received.ts`, capability `received-files`):
  `received/files?from&form&skip&take&sensitive`, entry files from the forms' file fields and
  media members made there, newest first, paged together, by the account's Form entries,
  sensitive and Media rights, never CI. Ids `e-<entry>-<n>` and `m-<media key>`.
  `received/files/{id}/file?for=library` streams the file and records the audit naming the
  person and the site.
- **This side** (`live-received.ts`): `live/received…` reads filtered by this site's rights,
  each item with its earlier copies from this site's audit; `POST live/received/{id}/library`
  `{ folder }` runs where an upload would (`PostMedia`'s workspace scope), fetches the file
  streamed under the upload limit, makes the media item and audits it here.
- **The back office:** Received → Files in the live side's Approvals (`received-files-view.js`,
  `received-files-model.js`, `received-files-client.js`), a folder picker reading this side's
  media (`library-folder-picker.js`), and Add to Media on Live Media's items made there.
- Tests: `received-files` (both sites, two real sites), `received-files-model`.
