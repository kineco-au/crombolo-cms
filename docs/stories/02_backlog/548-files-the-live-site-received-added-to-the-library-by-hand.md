# 548 — Files the live site received, added to the Library by hand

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

## Acceptance criteria

- [ ] The live side's inbox lists files sent with entries and media made on the live
      site, each with where it came from.
- [ ] Add to Library makes a media item on this site, in the person's workspace, and
      leaves the original untouched.
- [ ] Nothing is copied without that action.
- [ ] A file of a sensitive field is hidden from someone without the sensitive right.
- [ ] Both sites' audits name the person who added a file.
- [ ] Check and tests are clean, with a test against two real sites.
