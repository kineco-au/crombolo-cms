# 461 — Members held by another site say when that site can't be reached

**Epic:** D — Members and identity · **Priority:** should · **Size:** S
**Depends on:** 444

## Story

As someone working on members from a site that holds none of its own (`444`), I want the
Members section to tell me when the site that holds them can't be reached, so that I never
take an error, or an empty list, for there being no members.

## Context

With `members.source` set, every member and member group read and write goes to the other
site's Management API as it is made. When that site does not answer, the call fails and the
section shows a generic error, or nothing, with no word of why or where.

## Decisions (2026-11-29)

- **The API answers 503** with a problem naming the source's address ("The members are held
  at ⟨address⟩, which isn't answering"), for every member and member group operation, read or
  write, within a short timeout of its own.
- **The back office says so** on the Members and Member groups sections and in a member's
  editor, in place of the list or the form, with a Try again; nothing is queued or kept.
- **The health check** gains an entry for the members source: answering, or not and since when.

Decided in planning (2026-11-29):

- **Visitors are unaffected** (reworded 2026-11-29, the user's call): planning took the public
  site's sign-in, registration and profile actions to go to the source, but `444` turns them
  off on such a site (404, "Members are kept at ⟨site⟩"), and they never call it. They stay
  off, answering at once whether or not the source answers; no visitor is signed in here.
- **The health check reports it, and stays 200** (settled 2026-11-29, below): the `members`
  entry says `degraded`, and since when, while the source doesn't answer. The entry comes from
  the last real member call and a probe at most every 30 seconds, so `/health` never waits on
  the source.
- **The timeout** is the existing one (`members-remote.ts`, 10 s), lowered to 5 s for these
  calls and configurable as `members.timeoutMs`.

**Settled (2026-11-29): `/health` does not fail while the source is down.** A site whose
members are held by another runs on its own otherwise: its pages, its back office and its own
content don't need the source. Were `/health` to answer 503 whenever the source didn't, a
host that puts a load balancer or a container scheduler on `/health` would take the whole site
out of rotation, and replace its nodes, each time the other site sleeps, restarts or is down,
so one site's outage would become both sites'. So the `members` entry reports `degraded`
(answering, or not and since when) and `/health` keeps answering 200 for it; monitoring sees
the outage, and the visitor and back-office messages say it to people. A host that wants the
stricter rule can read the entry.

## Acceptance criteria

- [x] With the source down, every member and group operation answers 503 naming the source,
      within the timeout.
- [x] The Members and Member groups sections and the member editor show the message and Try
      again, and recover when the source answers.
- [x] Visitor sign-in, registration and profile routes still answer `444`'s 404 at once while the
      source is down or hangs, and never call it.
- [x] `/health`'s `members` entry says `degraded`, and since when, while the source is down,
      and answering once it is; `/health` answers 200 throughout and never waits on the source.
- [x] Tests on both dialects, with a source that refuses and one that hangs; a browser
      journey; `configuration.md` (`members.timeoutMs`), `operations.md` (the health entry, and
      that `/health` stays 200 for it) and the release notes.

## Plan

1. **One failure, said once:** `members-remote.ts` turns a refused, failed or timed-out call to
   the source into a typed `MembersSourceDown { address }`, and records the outcome (last
   answered, down since) for the health check; `members.timeoutMs` (default 5000) in
   `config.ts`.
2. **The API:** the member and member group operations (`member-admin.ts` and the Management
   API handlers it serves) answer 503 with the problem naming the address.
3. **Visitors:** nothing to change (`444`'s `memberAuthOff`); a test holds that the routes answer
   at once with the source hanging.
4. **The back office:** the Members and Member groups sections and the member editor show the
   message and Try again in place of the list or form (the plugin, re-registered views; no
   patching).
5. **`/health`** (`server.ts`): a `members` entry, from the recorded outcome plus a probe at
   most every 30 s; `degraded` while down, and no change to `/health`'s status.
6. **Tests,** both dialects: a source that refuses and one that hangs (the timeout), the API's
   503s, the visitor actions, `/health` down and back; a browser journey: the Members section
   with the source down, Try again after it answers.
7. **Docs:** `configuration.md`, `operations.md`, the release notes.


## Built

- **One failure, said once** (`packages/server/src/members-remote.ts`): a refused
  connection, a 5xx or a call longer than `members.timeoutMs` throws `MembersSourceDown`
  (a `MembersSourceError('unreachable')` carrying `address`), "Members are kept at <site>,
  which isn't answering." The client records what each call heard (`reachability()`: last
  answered, down since, last heard); a 4xx, a refused account included, is an answer.
  `members.timeoutMs` (`config.ts`, 5000 by default, `MEMBERS_TIMEOUT_MS`) is a whole number
  of milliseconds, at least 1, or the boot is refused saying so.
- **The API:** the Management API's `onError` already answered 444's `unreachable` as a 503
  problem naming the source; every member and member group operation that asks the other
  site now does so within the timeout. Tests walk all fifteen of them against a site that
  refuses and one that hangs.
- **`/health`** (`server.ts`): a `members` entry on a site with `members.source`,
  `MembersSource.health()`: `{ status: 'answering' | 'degraded' | 'unknown', since,
  lastAnswered }`, from the last real call; when nothing has been heard for 30 seconds
  (`MEMBERS_PROBE_MS`) it starts one probe (one member group asked for) behind its answer
  and never waits for it. `ok`, and so the status code, are untouched.
- **The back office** (`packages/backoffice-host/plugin/`): `members-source.js` keeps the
  last answer in `sourceState`, shared by everything that shows it, and asks again as each
  screen opens (one answer shared for 2 seconds, `checkSource`). The condition
  `Crombolo.Condition.MembersSource` (`members-source-condition.js`) is appended to the
  Members and Member groups collection views (`answering: true`), and two workspace views
  with `answering: false` put `members-source-away.js`, the line and Try again, in their
  place; they swap back in place once it answers. A member's editor is a routable
  workspace whose load failing hides the form behind "Not found", so a workspace context
  (`members-source-member.js`) replaces its routes with the line's (parameters renamed, as
  the router keeps routes whose paths it already has), and reloads the page once it
  answers. The sidebar notice from 444 shares the answer, and no longer reloads.
- **Tests** (`tests/members-elsewhere.test.ts`, both dialects): the holding site is now
  reached through a front that can hang or fail and answer again at one address. Every
  operation 503 with a site that refuses and one that hangs (timeout 300 ms), and nothing
  written; the five operations that never ask it answering 200; a failing site and the
  section working again; the timeout's default and refusals; visitors' routes answering
  404 at once without asking it; `/health` degraded and since when, the time kept while it
  stays down, answering once back, 200 and under 200 ms throughout; the probe's 30 seconds;
  the plugin's registrations, `shownFor`, `awayRoute` and the shared answer. Browser:
  `members-elsewhere.browser.ts`, the Members list, the Member groups list and a member's
  editor with the source failing (`serve.ts` runs a front five ports on, switched by
  `MEMBERS_SOURCE_SWITCH`), Try again while still down, then the editor and the list back.
- **Docs:** `configuration.md` (`members.timeoutMs` and what happens while the site is
  away), `operations.md` ("`/health` on a site whose members another site holds", and that
  it stays 200), `testing.md` (the front) and the release notes. No migration.

## Changed from the plan

- **Visitors: nothing to change, and not built as worded.** The decision says the public
  site's sign-in, registration and profile actions go to the source; they don't. 444 turned
  them off on a site whose members another holds (`memberAuthOff`): every
  `/umbraco/members/*` route and the Delivery API's member routes answer 404, "Members are
  kept at <site>: they sign in, register and are managed there.", and no visitor is ever
  signed in here, so there is no session to keep. Visitors sign in on the site that holds
  the members. Sending them to the source instead would reverse 444's settled design, so
  that was left for a decision rather than made here; a test holds that, with the source
  hanging, those routes answer at once without asking it. `site().members` keeps answering
  a failure as `forbidden` with the not-answering sentence: a 503 is not among the outcomes
  its types allow (`RefusalStatus`), and adding one is a change to the public API of site
  code, not this story's.
- **Operations that never ask the source answer as before:** `POST …/member/validate`
  (checks the form against this site's member types), `…/item/member/ancestors` (always
  none) and this site's own references to a member (`referenced-by`,
  `referenced-descendants`, `are-referenced`). A test holds each at 200 with the source down.
- **`unknown`** is a third status, before anything has asked the source: the first
  `/health` starts the probe and the next one knows.
- **The member group editor** is not replaced (only the lists and a member's editor were
  asked for): with the source down it opens empty, and its Save fails with the 503's
  sentence.
