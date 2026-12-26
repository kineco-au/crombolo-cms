# 868 — A person's picture is shown where they are named

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L · **Release:** 0.116.0
**Depends on:** 870

## Story

As someone working with others in the back office, I want to see each person's picture beside what they did, so that I know at a
glance who it was.

## Context

Asked for by the maintainer, 2026-12-26: a picture each person sets, shown as an icon on releases, published workspaces and
approvals.

Someone can set their own picture already (`026`), and an administrator anybody's. It shows at the top right and under Users, and
nowhere else. Comments and the Overview each draw initials their own way; releases, workspaces, approvals, the Inbox and the
History tab give a name alone. Their answers carry a person's key and name, and no picture.

**Decided** (2026-12-26):

1. **Where:** every list, card and comment that names a person: releases, published workspaces, approvals, the Inbox, comments,
   the History tab and the Overview. A name inside a sentence stays as text.
2. **Fitting it:** the picture is dragged and zoomed in the circle before it is saved.
3. **Who may open the file:** someone signed in to the back office. Today anyone with its address can.
4. **From a sign-in service:** used until the person sets their own.

**Choices made while planning, approved with the design:**

- Someone with no picture has their initials on a colour of their own, the same everywhere.
- Someone removed, or with no account on this site, such as an approver of a linked site, has initials.
- The picture is kept as a square image made from what was chosen, without the location and camera details a photo carries. The
  photo itself isn't kept.
- *Remove* leaves initials, and a sign-in service doesn't put its picture back. The person can choose to use it again.
- A service says where a picture is with the `picture` claim. Microsoft Entra doesn't send one: it is asked of Microsoft Graph, for
  which `@crombolo/entra` needs the `User.Read` permission. Sign-in never waits for a picture or fails for want of one.
- The address a service gives is fetched by the server, so only over https, never from a private address, with a limit on size
  and time.

**The design is approved** (2026-12-26): boards 14 to 21, drawn for `868`, `869` and `870` together.

## Acceptance criteria

- [x] The design is approved.
- [x] One element draws a person everywhere in the list above, in the sizes the design has, in both themes. The Overview's and the
      comments' own are gone.
- [x] A new picture is seen everywhere at once, on what was done before too.
- [x] A long list asks for its people's pictures together, not one request each.
- [x] The name is always there in words beside it, so the icon is skipped by a screen reader.
- [x] Choosing a picture shows it in the circle, to drag and zoom, with the keyboard too.
- [x] What is kept is a square image with no location or camera details. Pictures already there lose theirs, too.
- [x] A picture's file is a 404 to anyone not signed in to the back office. The release notes say under *Upgrading* that a site
      showing one to visitors should use a media item.
- [x] A sign-in service's picture is used until the person sets or removes theirs, and follows a change of it at their next sign-in.
- [x] Where the site's users are managed elsewhere, a person still sets their own.
- [x] `crombolo users update <user> --picture <file>` and `--no-picture`, here and with `--profile`, each run by a test.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **One element.** `crombolo-person` (`plugin/person.js`, `person-model.js`) draws a picture or initials, 24 pixels in a list, 32 in
  comments, history and activity, with the name in words and the icon skipped by a screen reader. What is put inside follows the
  name, which leaves room for a handle (`869`). Drawn too, beyond the list: a workspace's *Created by*, translations, the audit log
  and an extension's activity. The list of workspaces at the side keeps names alone: it is too narrow.
- **Asked for together.** `people-pictures.js` gathers everyone named in one moment into one `GET crombolo/api/people-pictures`, and
  keeps the answer. A change goes to every server as `pictureChanged` and to open pages as `Crombolo:People` `PictureChanged`.
- **What is kept.** `person-pictures.ts` makes a 512-pixel WebP under `people/`, with nothing of the photo's own details. Migration
  175 adds whose picture it is, and the service's, to `user_account`.
- **Pictures already there** are done by a sweep once the site runs, on the server that runs jobs, and again each hour until none is
  left. Until then, one is shown only without its details. One that can't be read is kept, not shown, and logged.
- **Who may read one.** `/media/people/` and crops of it need a back-office session or token; anyone else gets a 404 that isn't
  cached. `media.publicUrl` is never used for one. The remote protocol's media routes refuse them.
- **From a sign-in service** (`service-pictures.ts`): the `picture` claim, or Microsoft Graph with `User.Read`, fetched after the
  sign-in. `pictures: false` on a provider turns it off.
- **Fitting it** (`picture-dialog.js`, `picture-fit.js`): saved and removed at once, so *Save* on the page is for the language.
- **The command** goes through the remote protocol's `users-picture` for `--profile`; an older site says it needs a newer crombolo.
- **Tests:** `person-pictures`, `person-model`, `your-profile`, `users-cli`, `users-managed`, `remote`, and one in
  `tests/browser/your-profile.browser.ts`.
