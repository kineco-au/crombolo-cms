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

- **Visitors too.** The public site's sign-in, registration and profile actions, which `444`
  also sends to the source, answer 503 with "Signing in isn't available right now. Try again
  shortly." in place of a server error; a visitor already signed in keeps their session, which
  is checked here.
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

- [ ] With the source down, every member and group operation answers 503 naming the source,
      within the timeout.
- [ ] The Members and Member groups sections and the member editor show the message and Try
      again, and recover when the source answers.
- [ ] Visitor sign-in, registration and profile actions answer 503 with the message; a signed-in
      visitor's session keeps working.
- [ ] `/health`'s `members` entry says `degraded`, and since when, while the source is down,
      and answering once it is; `/health` answers 200 throughout and never waits on the source.
- [ ] Tests on both dialects, with a source that refuses and one that hangs; a browser
      journey; `configuration.md` (`members.timeoutMs`), `operations.md` (the health entry, and
      that `/health` stays 200 for it) and the release notes.

## Plan

1. **One failure, said once:** `members-remote.ts` turns a refused, failed or timed-out call to
   the source into a typed `MembersSourceDown { address }`, and records the outcome (last
   answered, down since) for the health check; `members.timeoutMs` (default 5000) in
   `config.ts`.
2. **The API:** the member and member group operations (`member-admin.ts` and the Management
   API handlers it serves) answer 503 with the problem naming the address.
3. **Visitors:** `site-members-remote.ts`'s sign-in, registration and profile paths answer 503
   with the visitor's message.
4. **The back office:** the Members and Member groups sections and the member editor show the
   message and Try again in place of the list or form (the plugin, re-registered views; no
   patching).
5. **`/health`** (`server.ts`): a `members` entry, from the recorded outcome plus a probe at
   most every 30 s; `degraded` while down, and no change to `/health`'s status.
6. **Tests,** both dialects: a source that refuses and one that hangs (the timeout), the API's
   503s, the visitor actions, `/health` down and back; a browser journey: the Members section
   with the source down, Try again after it answers.
7. **Docs:** `configuration.md`, `operations.md`, the release notes.

