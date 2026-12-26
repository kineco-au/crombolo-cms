# 870 — Your profile is a page

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** —

## Story

As someone who works in the back office, I want a page of my own with everything about my account, so that I can find it, link to it
and change it in one place.

## Context

Asked for by the maintainer, 2026-12-26, while planning `868` and `869`, which each add to it.

There is no such page. The picture at the top right opens a panel at the side, headed *Your profile*, which has grown to hold the
password, two-factor sign-in, linked sign-in services, the theme, signed-in devices, command-line tokens, whether comments are
e-mailed, *Your history* and, for an administrator, *View as*. Its *Edit* opens a second panel with the picture and the language, or
the person's page under Users for someone with that permission.

**Decided** (2026-12-26): a page with an address of its own holds all of it. The picture at the top right opens a short menu: *Your
profile*, *View as* for an administrator, and *Sign out*.

**The design is approved** (2026-12-26): boards 14 to 21, drawn for `868`, `869` and `870` together.

## Acceptance criteria

- [x] The design is approved.
- [ ] *Your profile* has an address of its own, which opens for anyone signed in to the back office, whatever their permissions.
- [ ] It holds everything the panel does today, and nothing is in both.
- [ ] A box an extension adds to the panel (`userProfileApp`) or an action it adds (`currentUserAction`) is on the page, with nothing for
      the extension to change.
- [ ] The picture at the top right opens the menu, with the keyboard too, in both themes and at a phone's width.
- [ ] Name and e-mail address are shown there, and changed where users are managed, as now.
- [ ] Leaving with something unsaved asks first.
- [ ] No new command: what the page changes has one, or is a person's own and done in the browser (`349`).
- [ ] The docs say so, with release notes.
