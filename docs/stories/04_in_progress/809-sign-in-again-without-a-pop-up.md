# 809 — Sign in again without a pop-up

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** 0.112.0
**Depends on:** 808

## Story

As someone whose session has ended, I want to type my password in the dialog in front of me, so that I
carry on at once and a blocked pop-up never stands in the way.

## Context

The dialog (`plugin/sign-in/sign-in-dialog.js`) has one button, which opens the sign-in page in a pop-up
(`makeAuthorizationRequest`). The pop-up can be blocked, or lost behind the window. Story `808` gives the
dialog its new look and leaves that as it is.

Read in the code, 2026-12-24, not yet tried: the session is a cookie, so the pop-up is not needed for a
password. The dialog can post to the sign-in page's own endpoint (`/security/back-office/login`), then
call the client's public `keepAlive()`, which reads the session back, tells other tabs and closes the
dialog. The client already checks that the same person came back before it resumes the page. No change to
the fork is expected.

## Design

Approved by the maintainer, 2026-12-25, with its words: <https://claude.ai/artifact/WRDWdgrFxBtYEHpCdyYrLF>, artboards 71 and 73. High
contrast is on artboard 74.

## Decisions

Taken by the maintainer, 2026-12-24, with the design:

1. **The dialog takes the password itself,** and a two-factor code as a second step in the same card.
2. **A person who signs in with an identity provider** gets that provider's button, which opens the
   pop-up as today.
3. **The words:** "Password for maya@example.com", "Not you?", "Sign in as someone else?", "Your unsaved
   changes on this page will be lost.", "Cancel" and "Continue". The rest are the sign-in page's.

Taken on planning, 2026-12-24:

4. **How the dialog knows which to show:** the server tells the page how the person signed in while the
   session lasts, and the page keeps it in memory alone. Not known, the dialog shows today's button and
   the pop-up.
5. **A person with both a password and a provider** is shown the way they signed in this time.

## Proposed

- **Signing in** uses the page's endpoints and rules: `/security/back-office/login`, then
  `/security/back-office/verify-2fa` when it asks for a code. Refusals have the page's words. The code
  is shared with `login.js`, not copied.
- **The name is the signed-in person's,** and is not a field. The form carries it for password managers.
- **Someone else's session** in another tab is handled as the client does today.
- **Not you?** goes to the sign-in page for the whole window. With unsaved changes it asks first, in the
  same card.
- **A dialog that is not a timeout** (nobody has signed in yet) keeps today's button.
- **Local sign-in off** (`allowLocalLogin`): the dialog never asks for a password.

## Acceptance criteria

- [x] A session that ends asks for the password in the dialog. The right one closes it, opens no pop-up,
      and leaves the page as it was, unsaved changes and waiting requests included.
- [x] Two-factor is asked for in the same card. A wrong code can be tried again, and a challenge that
      took too long goes back to the password, saying so.
- [x] A wrong password, a locked account and too many attempts are refused, counted and audited exactly
      as on the page.
- [x] A person who signed in with a provider gets its button, and is signed in by the pop-up.
- [x] With local sign-in off, no password is asked for.
- [x] *Not you?* goes to the sign-in page, and asks first only when something is unsaved. *Cancel* goes
      back to the password.
- [x] Signing in from another tab still closes the dialog.
- [x] The password is in no log, address or stored value, and leaves the field when the dialog closes or
      the sign-in is refused.
- [ ] Focus starts in the password, stays in the dialog and returns to where it was. A refusal is read
      out. A password manager fills it.
- [x] The dialog is as drawn, on a phone and in high contrast too.
- [ ] Tests for what the dialog shows and when, browser tests for each way in, release notes.

## Implementation

- **No change to the client.** The dialog posts, then calls `keepAlive()`, which reads the session back, checks the person,
  tells other tabs and closes it. Tried first on a real site.
- **`plugin/sign-in/`:** `requests.js` (the calls and each refusal's words) and `form.js` (the code step and the fields' look)
  are shared with `assets/login.js`; `signed-in-with.js` and `session.js` learn how the person signed in; `leaving.js` is for *Not you?*.
- **How they signed in** is on the session: `user_login_session.signed_in_with`, migration 170. `signed-in-with` says it to a live
  session only. One from before the upgrade is not known, and gets the button that opens the sign-in page.
- **A provider's pop-up** goes through `external-login`, Umbraco's own address for it, which Crombolo did not have. The client
  tracks and closes the pop-up itself.
- **The name** is the user name the page had loaded, as that is what signs in.
- **The field is emptied after every answer,** so also when signing in did not complete, where the drawing keeps the dots.
- **Waiting** shows the button's own spinner, as on the page, not the three dots drawn.
- **Unsaved** is what the client's editors answer to `beforeunload`. *Gap:* a block's open panel does not answer it.
- **Gap:** with local sign-in off and one provider, *Not you?* goes straight to that provider, as the sign-in page does (446), which
  may sign the same person in again.
- **Gap:** no provider's logo on its button, as on the page (808).
- **Tried in a browser,** 2026-12-25: every criterion above that is ticked. Not tried: a password manager and a screen reader.
  The browser tests are written and have not run.

## Notes

- **No command:** this is one screen of the back office. `crombolo login` is not touched.
- Try the `keepAlive()` step first: the size rests on it.
