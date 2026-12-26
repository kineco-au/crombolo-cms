# 870 — Your profile is a page

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** 0.116.0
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
- [x] *Your profile* has an address of its own, which opens for anyone signed in to the back office, whatever their permissions.
- [x] It holds everything the panel does today, and nothing is in both.
- [x] A box an extension adds to the panel (`userProfileApp`) or an action it adds (`currentUserAction`) is on the page, with nothing for
      the extension to change.
- [x] The picture at the top right opens the menu, with the keyboard too, in both themes and at a phone's width.
- [x] Name and e-mail address are shown there, and changed where users are managed, as now.
- [x] Leaving with something unsaved asks first.
- [x] No new command: what the page changes has one, or is a person's own and done in the browser (`349`).
- [x] The docs say so, with release notes.

## What the panel held

Found in the client's `packages/user/current-user` and our plugin, before anything was changed.

| In the panel | Registered as | Now |
|---|---|---|
| The person's name, as its heading | `Umb.Modal.CurrentUser` | The page's first card, and the head of the menu |
| *Logout* | `Umb.Modal.CurrentUser` | The menu, *Sign out* |
| *Your profile*, the box of actions | `userProfileApp` `Umb.UserProfileApp.CurrentUser.Profile` | *Signing in*, `Crombolo.UserProfileApp.SigningIn` |
| *Edit*: the picture and the language | `currentUserAction` `Umb.CurrentUser.Button.Edit` | The page's first card |
| *Edit*, for someone with Users: their page there | the same | Settings, Users, where name and e-mail are changed |
| *Change password* | `currentUserAction` `Umb.CurrentUser.Button.ChangePassword` | *Signing in*, *Password* |
| *View as a group…*, for an administrator | `currentUserAction` `Crombolo.CurrentUser.Button.ViewAs` | The menu, *View as* |
| *Configure Two-Factor*, where the site offers it | `currentUserAction` `Umb.CurrentUser.App.MfaLoginProviders` | *Signing in*, *Two-factor sign-in* |
| *External logins*, where a service can be linked by hand | `currentUserAction` `Umb.CurrentUser.App.ExternalLoginProviders` | *Signing in*, a line for each service |
| *Theme* | `userProfileApp` `Umb.UserProfileApp.CurrentUser.Theme` | *Appearance*, `Crombolo.UserProfileApp.Appearance` |
| *Signed in as you* | `userProfileApp` `Crombolo.UserProfileApp.SignedInDevices` | The same box, on the page |
| *Comments* | `userProfileApp` `Crombolo.UserProfileApp.Comments` | The same box, on the page |
| *Command-line tokens* | `userProfileApp` `Crombolo.UserProfileApp.CliTokens` | The same box, on the page |
| *Your recent history* | `userProfileApp` `Umb.UserProfileApp.CurrentUser.History` | The same box, on the page, headed *Your history* |
| An extension's box | `userProfileApp` | On the page, among the others by its weight |
| An extension's action | `currentUserAction` | On the page, in the first card |

## Implementation

- **The page** is a section of the plugin's (`profile.js`, `profile-page.js`) at `/crombolo/section/profile`. The client is not
  changed. The section has a new side, `none` (`sides.js`): a route and no tab.
- **Who may open it:** the server adds `Crombolo.Section.Profile` to everyone's sections (`shownSections`). No group is granted it.
  Someone whose groups open nothing lands there, where before they had an empty back office.
- **The boxes:** `Crombolo.UserProfileApp.Appearance` and `Crombolo.UserProfileApp.SigningIn` overwrite the client's two. The
  page draws every `userProfileApp` by weight, an extension's among them, and an extension's `currentUserAction` beside *Save*.
- **The menu** (`profile-menu.js`) overwrites the client's header app: arrows, Home, End, Escape and Tab work in it.
- **The picture and the language** wait for *Save*. The theme and comment e-mails take effect at once, as before.
- **Tokens:** *New token*, in the box's head, opens the form, and the sentence above it is gone, as drawn.
- **Not built:** the browser drawn under *Signed in as you*. That box lists terminals and agents, as it did.
- **Tests:** `tests/your-profile.test.ts`, and `tests/browser/your-profile.browser.ts`, which runs in CI.
