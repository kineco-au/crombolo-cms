# 869 — People are mentioned by a handle

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** 0.116.0
**Depends on:** 870

## Story

As someone commenting on a page or a workspace, I want to mention people by a short handle, so that it is quick to write and always
the right person.

## Context

Asked for by the maintainer, 2026-12-26.

Mentions exist since `583`: typing *@* in a comment offers the people who may open the item, by name, and whoever is picked is told
in the Inbox, and by e-mail if they ask for it. What a handle adds:

- The name is written out in full, *@Ada Lovelace*, and only a name picked from the list counts. Typed by hand it tells nobody.
- Two people with the same name look the same, in the list and in the comment.
- The list looks for one word, so a surname after a space finds nobody.
- The command line takes people apart from the text, with `--mention`.

Nobody has a handle today: an account has a name, a sign-in name, often an e-mail address, and an e-mail address.

**Decided** (2026-12-26):

1. **A handle is letters only,** made from the person's name, *@adalovelace*, and theirs to change in their profile. An administrator
   can change anyone's.
2. **A comment shows the handle,** with the person's name and picture when it is pointed at.
3. **A handle typed by hand counts,** in the back office and on the command line. One of somebody who can't open the page is refused
   before the comment is posted.
4. **Groups can't be mentioned** in this story.

**Choices made while planning, approved with the design:**

- The letters are *a* to *z*, in small letters, so that anyone can type them: *José Núñez* is *@josenunez*. From 2 to 30 of them.
- The second Ada Lovelace is *@adalovelaceb*, as a number isn't a letter. A name with no such letters takes its handle from the
  sign-in name.
- An *@* followed by what is nobody's handle is text, and the comment is posted.

**The design is approved** (2026-12-26): boards 14 to 21, drawn for `868`, `869` and `870` together.

## Acceptance criteria

- [x] The design is approved.
- [x] Every account that a person signs in with has a handle of letters only, unique on the site; those there today are given one as
      the site is upgraded.
- [x] A person changes theirs in their profile, and is told at once if it is taken or isn't letters. An administrator changes
      anyone's, also where the site's users are managed elsewhere.
- [x] *@* offers people by handle and by any part of their name, each with their name and handle.
- [x] A handle typed by hand mentions the person, as one picked does, in the back office, in `--text` and over the remote protocol.
- [x] Only someone who may open the item can be mentioned, as now; a comment naming anyone else is refused, saying who, and what was
      written is kept.
- [x] A mention shows the handle, and the person's name and picture when pointed at or reached with the keyboard.
- [x] A handle changed later leaves earlier mentions with the right person, and another person's handle never takes them over.
- [x] Comments from before are shown, and edited, as they were.
- [x] Users and invitations carry the handle: the Users screens, the users file, and the remote protocol.
- [x] `crombolo users new`, `update`, `show` and `list` take and give it, and `--mention` takes one, here and with `--profile`.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **The handle** (`packages/data/src/handles.ts`) is `user_account.handle`, migration 176, with a unique index. Everyone there already is
  given one in the migration, by the order they were made. One made by an older server gets theirs from the hourly job, or as
  people are listed or mentioned.
- **Whom a text mentions** is worked out in one place, `packages/server/src/comment-mentions.ts`, for the back office, `--text`,
  `--mention`, the remote protocol and a rejection's note.
- **Kept by key.** `page_comment_told` has the person and the handle as written; the text is read with the one they have now. Someone
  deleted leaves theirs as words. Comments from before keep the name.
- **Refused by the handle typed:** "@gracehopper can't open this page. Take it out to post."
- **Changing one:** `crombolo/api/handle`, for oneself, and for anyone by an administrator. `handle-field.js` is in *Your
  profile* and in a box of its own under Users, where `user-details.js` stands in for the client's view. The screen's *Save*
  saves it, and leaving asks first; the box has a *Save* of its own only where users are managed elsewhere.
- **What is shown:** `mention.js`, with `crombolo-person` and the handle inside it.
- **Users files, the protocol and the command line** carry it: `users-handle` and `comment-handles` tell an older site apart.
- **Tests:** `user-handles`, `comment-handles`, `handle-api`, `comments-model`, `rejection-comments`, `users-cli`, `comments-cli`,
  `users-file`, `users-managed`, `remote`, and in the browser `comments` and `your-profile`.
