# 240 — Approvals from the command line

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** L
**Depends on:** 350, 352

## Story

As an approver on a site where publishing or pushing waits for approval, I want
to see what is waiting for me and approve, send back or decline it from the
CLI, so that a scripted publish or deploy does not stop at "waiting" until
someone opens the back office.

## Context

Found 2026-11-02, reviewing the CLI's gaps. `crombolo workflows new` writes an
approval workflow (story 028), and `content publish` on a page under one sends
it for approval, but nothing in the CLI lists the requests waiting, or
approves, sends back or withdraws one. The Approvals section does all of it
through `<backoffice>/crombolo/api/approvals/` (`waiting`, `in-flight`,
`history`, `request/{key}/approve|send-back|withdraw`).

A push held for approval on a remote (`remote.approvals`, docs/remote-protocol.md)
is decided through `POST <api>/jobs/{id}/approve|decline` or the remote's
approval page; the CLI can wait on the job but not decide it.

CI never approves (story 160): a CI token is refused on every decision, here as
everywhere else.

## Taken off hold (2026-11-15)

Story 349 settled what this was waiting for:

- **D1:** the site sets the CLI's access level (story 350). At `sign-in`, the
  production default, every command that reads or changes data needs a person.
  At `open` none does, but an approval decision always does. That settles the
  "three tiers" question below: starting and recovery, signing in, and the
  commands that only work with files never need a sign-in. A script acts as a
  person through a personal access token (story 351), which is where the
  "Scripts" note below goes. `--skip-approval` with a sign-in is limited to
  administrators.
- **D2:** editorial commands can act on a hosted site, approvals among them.
  The option is `--profile`, which replaces `--remote` (story 352).

What follows is the note written when the story was put on hold, kept for its
findings.

## On hold (2026-11-06)

Shelved while planning. The approval rules need a signed-in person and a local
command has none, so this waits on how the CLI identifies people.

### What the Context gets wrong

- `content publish` on a page under a workflow does not send it for approval. It
  is refused, with a hint at `--skip-approval`, so nothing on the command line can
  create a request. Only the back office can.
- `content publish` has no `--remote`, so the scripted publish the story describes
  does not exist yet.

### Decided so far

- **Decisions need a sign-in.** `approve`, `send-back` and `withdraw` act as a
  signed-in person. Nothing else can hold the stage-group and self-approval rules,
  and the history must name only people who really decided.
- **`--for-approval` on `content publish` and `content unpublish`** sends a page
  through its workflow. Where it may run was not settled, because a request needs a
  real user as its sender: send-backs go to them and the self-approval rule compares
  against them (`requested_by`).
- **Local sign-in comes first.** The next step was a new story, with this one
  depending on it: `crombolo login` also works against a local site, commands run as
  that user with their permissions and approvals, and commands with an audit trail,
  such as `publish`, require a signed-in user. Docs and setup steps change with it.

### Complications to settle in the sign-in story

- **Not a barrier.** Whoever holds the SQLite file or Postgres URL can skip the CLI,
  and `admin reset-password` lets them replace the administrator's password and sign
  in. Local sign-in gives real names and rules, not protection from them. The real
  protection for production is not handing out database URLs and using `--remote`,
  which belongs in `docs/operations.md`.
- **Audited does not mean sign-in is possible.** `upgrade` and `admin reset-password`
  are audited, but must work with no usable sign-in: the first may run with the
  database behind the code, and the second exists for lockouts.
- **Scope was left open between two rules:** audited commands only, or three tiers:
  - files only, no sign-in: `init`, `generate`, `components`, `types check`,
    `bundle build`, `--help`;
  - recovery and running the site, no sign-in but audited as the operator:
    `admin reset-password`, `upgrade`, `start`, `restart`, `login`;
  - anything that reads or changes the site's data, sign-in required, which also
    covers `export`, `content show`, audit reads and user lists.
- **Requiring it for every command does not work:** `init` runs before any user
  exists, containers and hosts run `start` and `upgrade` unattended, and file-only
  commands have no database to sign in against.
- **Audit coverage is uneven.** Only 29 commands declare an audit entry. `content`
  and `media` commands record through the content operations instead, and others
  that change things, such as `languages add` and `webhooks`, declare none.
- **Who signs in:** someone using Entra has no local password, and two-factor needs
  handling, so local sign-in may need a browser flow and a running server.
- **Scripts:** a script has no person, so it needs a stored user token or a remote
  with a CI rule, and containers may have no keychain. CI still never decides.
- **`--skip-approval`** should be limited to administrators once sign-in exists.
- **`admin reset-password`** should e-mail the administrator where a site has mail,
  so a reset cannot pass unnoticed. Its audit entry has only a self-declared name.
- **The rest of the cost:** read commands gain permission checks, many CLI tests and
  integration flows must sign in first, and the setup steps gain a sign-in.

### For this story, once unblocked

- **Routes:** the approvals API is back-office only and takes no page path. `--remote`
  needs routes under `<api>/environments/{id}/approvals`, with a capability of their
  own and a conformance check, since `approvals` already means a push may wait.
- **CI:** `Approvals` never checks `principal.ci`, so that refusal has to be added
  to the engine, for every decision.
- **`remote approve|decline --comment`:** `decide()` in `remote.ts` reads no body and
  a job has nowhere to keep a comment, so the audit entry would carry it.

## Decisions (2026-11-30)

- **One set of routes, local and hosted.** The commands use new remote-protocol routes,
  `<api>/environments/{id}/approvals/…`, under a capability of their own,
  `approval-requests`. `approvals` already means "a push may wait". On a local site the
  command runs the same routes in an in-process server as the signed-in person
  (`server.remoteAs`, as the workspace and changes commands do, story 386). With
  `--profile` it calls the hosted site's routes.
- **The CLI can send a page for approval.** `content publish|unpublish <page>
  --for-approval [--comment]` sends it through its workflow, as the back office's Send for
  approval does. Both commands gain `--profile` for it. Without this, a scripted publish
  still stops at a refusal.
- **What a script may do: send and withdraw, never decide.**
  - A personal access token may send a page for approval and withdraw its own request.
  - Only a signed-in person (`crombolo login`) approves or sends back, as the engine
    already insists (`refuseUnattended`).
  - The request names the token's person, so the self-approval rule and send-backs reach
    a real person.
  - A CI identity holds no access to pages, so sending is refused it by the page check
    already, and nothing new is added for it.
- **A push decision's comment is kept on the job** (migration 114, `0.87.0`):
  `decision_comment`. `GET jobs/{id}` answers it for an approval or a decline, and the
  audit entry carries it.

## Acceptance criteria

- [x] `crombolo approvals list [--waiting-for-me] [--history]` lists requests: the page,
      its workflow and stage, who sent it and when (names, not keys)
- [x] `crombolo approvals approve|send-back <page> [--stage] [--comment]` and
      `approvals withdraw <page>` act on a page's request, as the Approvals section does,
      with the same rules (an approver only for their stage's groups; no approving one's
      own request where the workflow forbids it; a comment where the workflow needs one)
- [x] `content publish|unpublish <page> --for-approval [--comment] [--culture] [--at]`
      sends a page for approval, refused with `--descendants` or `--skip-approval`; both take
      `--profile`
- [x] `crombolo remote approve|decline <job> [--profile] [--comment]` decides a held push,
      the comment kept on the job and answered by `remote job`; refused for the person who
      pushed it (`own-push`) and for CI
- [x] Each takes `--profile <name>` to act on a hosted site through the remote protocol,
      and the same routes run in process on a local site
- [x] `-o json`; audited as the back office's actions are
- [x] A token or CI identity refused on every approve and send-back; a token may send and
      withdraw its own
- [x] Tests on SQLite and Postgres; the conformance check for `approval-requests`

## Plan (2026-11-30)

1. **Routes** (`packages/server/src/remote-approvals.ts`, a module like `remote-undo.ts`,
   mounted from `remote.ts`'s `environments/{id}/…`), each calling `createApprovals`
   through `RemoteOptions.operations`, widened to carry `approvals`:
   - `GET approvals?mine&history&skip&take`: `waitingFor`, `finished` or the pending
     `requests`. Each request is answered with `nodeName`, the page's path, and names for
     `requestedBy` and each history step's person, looked up once.
   - `POST approvals/page/{pageKey}/send { action, cultures, comment, schedule }`: `send`.
   - `POST approvals/page/{pageKey}/approve|send-back { stage?, comment? }`, and
     `…/withdraw`: these find the page's open request (`forPage`), then call `approve`,
     `sendBack` or `withdraw`. A page with none is 404, "Nothing is waiting for approval
     on ⟨page⟩."
   - Refusals: `ApprovalRefused` keeps its status and sentence, with a `code`
     (`self-approval`, `not-your-stage`, `needs-comment`, `not-waiting`, `not-found`).
   - The capability `approval-requests` goes in discovery wherever approvals are on.
2. **The engine, for scripts** (`approvals.ts`): `withdraw` refuses CI, and allows a token
   only for its own request. `send` takes a token as its person. `approve` and `sendBack`
   are as they are. Tests are added for the gap the survey found: nothing yet checks the
   engine's refusal of a token.
3. **Held pushes** (`remote.ts`, `decide()`):
   - It reads an optional `{ comment }` and keeps it in `decision_comment`. That is
     migration 114, `AddPushDecisionComments`, on the jobs table, undone in every test
     rewind.
   - `describe(job)` answers `decisionComment`, and a decline's problem says it ("⟨name⟩
     declined it: ⟨comment⟩").
   - The audit's detail carries it.
   - `docs/remote-protocol.md` gains the body and the field.
4. **The CLI** (`packages/cli`):
   - **`approvals` topic:** `list`, `approve`, `send-back` and `withdraw`, each with
     `profileFlags`, `access: 'site'` and `section: ['content']`. `approve` and
     `send-back` are `access: 'person'`, so a decision needs a sign-in.
   - **Running the routes:** a shared helper (`support/approvals.ts`) calls them through
     `connectSite` when the site is hosted, after checking the capability ("needs a
     newer crombolo"), and through the in-process server (`work-site.ts`'s pattern) when
     it is local. Locally it acts as the signed-in person; with nobody signed in it never
     falls back to an administrator, and the refusal says to sign in.
   - **Marked audited elsewhere**, as the routes audit.
   - **`content publish|unpublish`** gain `--for-approval` and `--comment`, and
     `profileFlags`. With `--for-approval` the page goes to the send route (`--culture`
     and `--at`/`--until` as its cultures and schedule). Without it, a publish on a
     hosted site is refused, "publishing on a hosted site needs `--for-approval`; publish
     there in the back office", because a direct hosted publish is outside this story.
   - **`remote approve|decline <job>`** take `hostedFlags`, `--comment` and
     `access: 'person'`. `remote job` prints the decision's comment.
   - **Generated reference:** the topics go in `package.json`, and `approvals` goes in
     `CLI_PAGES`. Then `bun run cli:spec` for `clispec.json` and `docs/cli/commands.md`.
5. **Conformance** (`packages/remote-conformance`): an `approval-requests` check, skipped
   without the capability. It lists, sends a page it made for approval, withdraws it, and
   finds approving one's own request refused.
6. **Tests,** both dialects:
   - **`tests/approvals-cli.test.ts`, locally:** list as an approver and as a writer; a
     writer sends with `--for-approval`; `legal` approves its stage and `brand` the next,
     and the page is published; a send-back with and without a needed comment; withdrawn
     by its sender and refused to another; the self-approval refusal; nobody signed in is
     refused a decision.
   - **`tests/approvals-cli.test.ts`, hosted:** the same with `--profile`, against a served
     site; a token sends and withdraws but is refused approve and send-back; a site without
     the capability is refused by name.
   - **`tests/remote.test.ts`:** a push approved and declined with a comment, kept on the
     job; `own-push` and CI refused, as before.
   - **Generated files:** `cli-spec`, `cli-reference` and `cli-access` pick up the new
     commands.
7. **Docs:** `docs/cli/commands.md` (generated), `docs/workflows.md` (approvals on the command line), `docs/remote-protocol.md`, and the
   release notes (migration 114).

## Implementation

- **Routes** (`packages/server/src/remote-approvals.ts`, mounted in `remote.ts` where the
  engine is passed in, with the capability `approval-requests`):
  - `GET approvals` answers `requests` (the pending), `waitingFor` (`?mine`) or
    `finished` (`?history`), each request with the names of the people it names.
  - `POST approvals/pages/{page}/send|approve|send-back|withdraw` resolve the page by key or
    path (`resolveNodeRef`) and act on its open request (`forPage`).
  - An `ApprovalRefused` keeps its status and sentence.
  - The Content section is needed, and writes are refused below the `content` access level.
- **The engine:** `withdraw` refuses CI, and a token or a provider's sign-in for a request
  its person didn't send.
- **Held pushes** (migration 114 `AddPushDecisionComments`, `0.87.0`):
  - `decide()` reads `{ comment }` and keeps it in `remote_job.decision_comment`.
  - `describe` answers `decisionComment`.
  - A decline's problem has it as `detail`, and the audit detail carries it.
- **The CLI:**
  - `approvals list|approve|send-back|withdraw` (`commands/approvals/`) run through
    `support/approvals.ts`'s `onApprovals`. That opens `workSite` with `needsPerson`,
    refusing a local run with nobody signed in instead of acting as an administrator,
    and checks the hosted site offers the capability.
  - The decisions are audited elsewhere, by the routes.
  - `content publish|unpublish` gain `--for-approval`, `--comment` and `profileFlags`
    (`sendForApproval`). A hosted site without `--for-approval` is refused
    (`refuseHostedPublish`).
  - `remote approve|decline <job> --comment` are new, and `remote job` prints the
    comment.
  - The `approvals` topic is in `package.json` and on the Content page of the reference.
- **Conformance:** `approval-requests` lists the requests three ways and finds an unknown
  page with nothing to approve.
- **Tests:**
  - `tests/approvals-remote.test.ts`, both dialects: sent, listed with names, approved by
    path and by key, published; a stage that isn't yours, a reason to send back, sent
    back and withdrawn; a token sends and withdraws its own and is refused approve and
    send-back; nobody signed in is refused.
  - `tests/approvals-cli.test.ts`, a site folder: `--for-approval`, `approvals list`
    with and without `--waiting-for-me` and `--history`, approve by each stage, a
    send-back needing a reason, withdraw by its sender only, and nobody signed in refused.
  - `tests/remote.test.ts`: a push approved and declined with a comment, kept on the job
    and audited.
- **Docs:** `docs/workflows.md` ("From the command line"), `docs/remote-protocol.md` ("Page
  approvals", and a push decision's comment), `docs/cli/commands.md` (generated), the
  release notes.

### Changed from the plan

- **`approve` and `send-back` are `access: 'site'`, like the rest.** A decision still
  needs a person: locally `onApprovals` refuses nobody signed in, and the site refuses a
  token or CI. `access: 'person'` would also have demanded a local sign-in before acting
  on a hosted site.
- **Refusal codes by status:** `forbidden`, `invalid`, `not-found`, `not-waiting` and
  `conflict`. The engine gives a sentence, not a reason code, so `self-approval` and the
  like are told apart by their words.
- **The conformance check reads only:** sending a page needs a workflow on the site under
  test, which conformance doesn't set up.
- **No hosted CLI test.** The hosted path is the same routes, tested over the protocol
  with each person's sign-in, plus `workSite`'s hosted call, which the workspace
  commands' hosted tests cover.
