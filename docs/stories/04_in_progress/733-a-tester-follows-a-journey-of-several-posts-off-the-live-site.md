# 733 — A tester follows a journey of several posts off the live site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 726

## Story

As someone trying a site's forms in a preview, I want to register, sign in, reset a password and
check out as the member I just made, so that I can try the whole journey without making anything
on the live site.

## Context

From the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md), "Not yet
covered" 5, 7 and 9, settled 2026-12-22 by the scratch store of story `726`: what a wrapped action
writes off the live site is kept for the tester's visit and then destroyed. This story makes the
steps that follow such a write work on what the store holds.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **A scratch store,** never real rows marked as temporary (story `726`).
2. **An intercepted e-mail is seen as it would look.** Its line on the "Intercepted, not
   performed" card offers *See the email*, which opens it beside the page, rendered from its
   template, with its links working.
3. **A developer's own wrapped operation is handed the visit's scratch:** `whenIntercepted({
   scratch, … })` gets `put`, `get` and `list` by kind, kept for the visit and destroyed with it.
   Its records show on story `734`'s *Temporary records* tab under the developer's kind.
4. **A write to a scratch record goes to the scratch store,** wrapped or not: an update or delete
   of a member, page or order the store holds changes it there, since it exists nowhere else.
5. **A real record referring to a scratch one is refused,** naming it: a write through Crombolo's
   own services that would point at a scratch record, and a job queued with one's key. The
   developer's own SQL cannot be checked, and the docs say so.

Confirmed with the plan, 2026-12-22: the panel shows an e-mail's HTML alone; an
e-mail a developer sends through their own wrapped operation has no panel, the card showing what
its `shows` gives; the refusal reads "Ada is a temporary record and can't be saved outside this
preview."

## Design

"An intercepted email can be seen" and "The email as it would look", on the board "Story 645:
server actions in the back office" (https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q), approved
2026-12-22.

## Acceptance criteria

- [ ] A wrapped action signing in a member the store holds starts a session for that member, for
      this visit alone: `member` in a page's and an action's context is the scratch member, and
      pages only members see open.
      *Met by the site's sign-in form, not from an action: Crombolo gives an action no way to sign
      anyone in, on the live site or off it. See Implementation, "Left for a decision".*
- [x] Signing in a member the live site has is real, as today. Signing out ends either.
- [x] A scratch member's session ends with the store, and is never a session on the live site.
- [x] A password reset, an e-mail confirmation and a change of details work for a scratch member:
      their tokens are the store's.
- [x] An intercepted e-mail Crombolo would send is rendered from its template and kept with the
      store; *See the email* opens it beside the page with its From, To and Subject, its links
      working. Closing it leaves the page as it was.
- [x] An upload a wrapped action takes is kept with the store and shown where the page shows it,
      and is destroyed with it. It is never in the media library.
- [x] `whenIntercepted` is handed the visit's scratch, with `put`, `get` and `list` by kind,
      typed.
- [x] An unwrapped action's update or delete of a scratch record changes it in the store, and a
      test creates a member in a wrapped action and updates it in an unwrapped one.
- [x] A real record referring to a scratch one, and a job queued with one's key, are refused,
      naming the record.
- [x] No command: a journey is followed in a browser. Story `728`'s command tries one action.
- [ ] Tests on SQLite and Postgres of a registration, sign-in, reset and checkout in one visit, of
      a second visit seeing none of it, and of the store's end.
      *Run on SQLite. Postgres is left to CI. The checkout is a cart filled in the same visit: the
      order it makes is story `738`'s.*
- [ ] A browser test of the journey on a workspace's site.
      *Written, `tests/browser/scratch-journey.browser.ts`, and not run: left to CI.*
- [x] `docs/rendering.md`, `docs/writing-components.md`, `docs/workspaces.md` and the release notes.

## Implementation

Built on `story-733`, 2026-12-22. No migration: everything a visit keeps is a row of
`scratch_record`, of a new kind.

- **The store's kinds** (`packages/data/src/scratch-records.ts`): beside `page` and `member`,
  `own` (a developer's record, its key a hash of its kind and key), and `session`, `token`,
  `email` and `file`, which go with the visit and are never listed or counted
  (`UNLISTED_SCRATCH`).
- **The visit** (`packages/server/src/scratch.ts`): every request to the site off the live site is
  now answered inside its visit (`inVisit` in `server.ts`). `visiting()` is the visit for code
  wrapped or not: none on the live site, in a job (`outsideVisit`, `owner-jobs.ts`) or in a
  bundle's or staff screen's route (`routes.ts`).
- **Signing in** (`packages/server/src/scratch-members.ts`, used by `member-auth.ts`): the session
  is a `session` row, found by the visit's cookie, bound to its visit and workspace and to the
  member's stamp; no cookie of its own. A live member with the sign-in name comes first.
  `register` in a wrapped action keeps the password's hash. `/umbraco/members/` on a workspace's
  address is now answered from the workspace (`besideWorkspaceSites`), and so 404 to a stranger
  on a workspace's host.
- **The reset:** `forgot-password` for a member of the store keeps a `token` and the `email`, on
  the address the visit is on, and sends nothing; `reset-password` spends the token once.
- **The card and the panel** (`packages/common/src/intercepted.ts`): the card is drawn as the
  artboard has it, its Close now at the top; *See the email* opens a popover with no script. The
  e-mail is at `/crombolo/scratch/emails/<id>` and an upload at `/crombolo/scratch/files/<id>/<name>`
  (`scratch-served.ts`), to their visit alone; the e-mail is in a sandbox by its frame and by its
  own policy, and its links open in a new tab.
- **`whenIntercepted({ scratch })`** (`packages/render/src/visit-scratch.ts`,
  `packages/server/src/scratch-own.ts`): `put`, `get` and `list`, typed; from a workspace's process
  over the channel its `site()` calls use. A `File` in a value becomes `{ name, type, size, url }`.
  `VisitScratch`, `ScratchFile` and `Scratched` are exported from `@crombolo/crombolo/server`.
- **Writes to and from a temporary record** (`site-content.ts`, `site-members.ts`,
  `scratch-refusals.ts`, `jobs.enqueue` in `core.ts`).
- **The tab and the command:** a developer's kinds follow Crombolo's; `workspace records --kind`
  takes any kind the list holds.

Taken by the build:

- A page or member the store holds as a changed copy of a live one is written there too by an
  action that is not wrapped, as decision 4's words are "the store holds".
- A developer's own record is recognised in a real one only when its key is a UUID.
- `jobs.enqueue` throws its refusal, as it can answer only an id.
- `member`, `page` and `order` are refused as a developer's kinds.
- An e-mail with only text is shown as text, its addresses as links; Crombolo's own words for a
  reset have no HTML.
- The e-mail's links open in a new tab: the back office's preview is itself a frame, which a
  sandboxed one may not move.
- `EmailPort` has an optional `from`, so the panel can say the sender; without it, the site's name.
- A second factor is refused to a member of the store's, in decision 5's words.
- The password's hash is in the file `components intercept --scratch` writes, when the action
  registers one with a password.

Left for a decision:

- **Signing in from an action.** `site().members` has no `signIn`, so "a wrapped action signing in"
  has nothing to intercept. The journey is followed with `SignInForm`. An action that signs in
  would be a new operation on the live site too.
- **An upload through `site()`.** There is none: the proposal supposed one. An upload is kept by
  the operation that stores it, wrapped, with `scratch.put`.
- **An e-mail that confirms an address.** Crombolo sends none; a site's own keeps its token with
  `scratch.put`, and a test follows one.

Words a person sees: "See the email", "Intercepted email", "From", "To", "Subject", "Send an
email" with "To <address>, <subject>", "Close"; "<name> is a temporary record and can't be saved
outside this preview."; the command's "A kind is one of member, page, …."

Tests, on SQLite: `scratch-journey` (a site and a real workspace process), `scratch-own`,
`scratch-visits`, `site-members`, `intercept`, `workspace-records`, `workspace-records-cli`,
`workspace-sites`, and the existing files of what was touched: 895 pass in 75 files, then 58 in
the four with tests added after. The browser test is written and not run; the journey was followed
once in Chromium by a throwaway script. The full suites and Postgres are not run here.
