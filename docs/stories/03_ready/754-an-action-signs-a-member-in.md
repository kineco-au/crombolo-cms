# 754 — An action signs a member in

**Epic:** D — Members and identity · **Priority:** should · **Size:** M
**Depends on:** 733

## Story

As a developer, I want a server action to sign a member in, so that someone who has just registered,
or followed a link I sent them, is signed in without filling in a second form.

## Context

Found building story `733`, 2026-12-22. `site().members` can register, update and delete a member,
and nothing in an action can sign one in, on the live site or off it: members sign in through
`SignInForm`, which posts to `/umbraco/members/login`, or through an identity provider. The
maintainer chose to keep story `733` to the sign-in form and to plan this apart, since it is a new
way to start a session on the live site.

Read from the code (`packages/server/src/member-auth.ts`), what a sign-in is held to today and this
must not get round:

- A member who is locked out, or not approved, is refused.
- A member with a second factor is asked for it before the session starts.
- A member with no password signs in only through their identity provider (story `035`).
- A failed password counts towards the lockout, and the route is rate limited.
- Every failure gets one answer, in the same time, so it never says whether an account exists.

Off the live site, story `733` starts a temporary member's session for the visit alone. A sign-in
from a wrapped action does the same.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **What the action gives:** a password to check, `signIn({ email, password })`, as the form does;
   the member alone, `signIn(member)`, where the action vouches for them; or both, as two calls
   whose names say which one checks nothing (proposed).
2. **A member with a second factor:** never signed in by the action alone, which is told a code is
   needed and sends them to the form that takes it (proposed); or the action may say it is enough.
3. **A member who signs in only through a provider:** refused (proposed); or allowed where the
   action vouches for them.
4. **`register` signing in at once:** an option on it (`{ signIn: true }`) for the common case; or
   only the two calls one after the other (proposed).
5. **Signing out from an action:** `signOut()` in this story too (proposed); or left to the form.

## Acceptance criteria

- [ ] An action signs a member in and the page it answers with is drawn for them: `member` in the
      page's and the next action's context, and pages only members see open.
- [ ] A locked-out or unapproved member is refused, a wrong password counts towards the lockout,
      and the limit on attempts is the sign-in form's.
- [ ] A second factor and a member of a provider are treated as decided.
- [ ] A session already held is replaced, not reused, and the sign-in is recorded as the form's is.
- [ ] Off the live site a wrapped action signing in a temporary member starts a session for that
      visit alone, as the sign-in form does (story `733`), and signing in a live member from one is
      as decided there. An unwrapped action's sign-in is real.
- [ ] It is refused from a job, and from anything with no visitor to sign in, saying so.
- [ ] No command: a session belongs to a visitor's browser. `crombolo components intercept` lists
      the sign-in where it is intercepted.
- [ ] Tests on SQLite and Postgres of each refusal above, and of registering and signing in at once,
      live and off the live site.
- [ ] `docs/rendering.md` and the release notes.
