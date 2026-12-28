# 948 — Tests can’t pass by doing nothing

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who relies on Crombolo’s tests, I want a test to fail when what it asked for was refused, so that a green run means the thing was done.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. The large benchmark passed for weeks while every publish in its last two steps was refused: it
never looked at the answers (`945`). On 2026-12-28, 329 calls in 101 of the 945 test files send a change with `put`, `post` or `del` and do nothing with the answer.
Most are set-up for what the test is about, and a refusal there shows only as a confusing failure later, or not at all.

## Plan

1. **The helper refuses silence.** `put`, `post` and `del` in `tests/support/harness.ts` note whether the test read each answer: its status, its body or its
   headers. After each test, from the preload every run has (`tests/support/isolate.ts`), a refusal nobody read fails it, naming the call.
2. **A server error fails the test it happened in,** asked for or not, with what was logged. The few tests about server errors say so.
3. **The sweep:** the suite run with both, and each test that now fails looked at. One that was passing while doing nothing is a finding, fixed in 0.117.0.
4. **The load tests and benchmarks** the same. A test holds new test files to it.

## Acceptance criteria

- [x] A change a test sends and doesn’t look at fails the test when it is refused. A test shows that, on a refusal put there on purpose.
- [x] A server error in any test fails it, with the error. Tests about them are on a list, with why.
- [x] Every test that was passing while its steps were refused is listed here, with what it then showed.
- [x] The load tests and benchmarks check their answers too.
- [x] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says how a test expects a refusal.

## Implementation

- **What notes them.** `tests/support/answers.ts`. The harness's `call`, and `put`, `post` and `del` through it, keep each change's refusal (400 or more) until the
  test touches its status, headers or body: the answer stays a real `Response`, with those properties watched on it. `createServer` in `tests/support/harness.ts`
  watches the server's `fetch` and its listening `fetch` for a 500 or a throw, whoever asked. `tests/support/isolate.ts` settles both after every test and once at the end.
- **What counts as a server error:** a 500, or a request the server threw on. A 501 to 504 is an answer the server chose, so it is a refusal: noticed when a change is not looked at.
- **Requests that outlive a test** have a second to answer after it. A later one fails the next test, naming the line that sent it. One cut short by its server closing, or its caller leaving, is no fault.
- **A test about a server error** calls `expectServerError(…)` with part of the call or the error, and fails if it never comes. The list, with why, is in `docs/testing.md`, "Tests about server errors".
- **Held to it:** `tests/answers.test.ts` runs `tests/fixtures/answers-cases.ts` in a process of its own, where 11 tests have to fail and 5 pass; checks the list against the tests; and
  refuses a test that takes `createServer` from `@crombolo/server`. 15 test files did and now take the harness's.
- **Before the fix** all 11 passed: a delete, a save and a set-up refused with 404, a page answering 500 to a visitor, a request the server threw on.
- **Not covered:** servers in processes of their own (the integration suite's sites, the browser suite's), and refusals of requests a test sends other than through the harness's calls.

### What the sweep showed

The unit suite on SQLite, 2026-12-28, in four parts by the weights CI's shards use: 12,517 passed and 63 failed. Of the 63, 51 are about a server error and now say so.

Passing while a step was refused or failed:

| Test | What was refused | What it then showed |
| --- | --- | --- |
| `extension-activity`: what it did is recorded with whom it acted for | the extension's own route wrote its row, then answered 500: it returned the database's count, which can't be sent as JSON | the test's extension was wrong; mended, and both its changes are checked. What is recorded is right |
| `workspace-operations-files`: a type is given a template (3) | taking away a template the type never had, 404 | nothing hidden: the test now says there is none |
| `library-folders-transfer`: a folder that would come out of the bin | deleting an item from the bin that the delete before had removed for good, 404 | nothing hidden: the step is gone, and the delete is checked |
| `workspace-operations-cli`: media folder new, update, access set and rollback (2) | making the member group *Staff* again, 400 | nothing hidden: each makes a group of its own |
| `post-activity`: never has a password in it | the action's 422 | meant, and now said |
| `sign-in-changes`: a refusal is in the audit log | both changes, 403 | meant, and now said |
| `every-change-has-a-place`: no operation is refused by Main and by a workspace alike (2) | making a member type without an alias, which the server threw on | **a fault in the product**, below; the test is left failing |

`test-parallel`, the last of the 63, refuses hooks in `tests/support/`: it now leaves out the preload, whose hooks run for every file.

**After the mending** the whole unit suite on SQLite passed 12,578 and failed those two. On Postgres the changed test files, and the files with tests that run there
alone, passed; the first run there showed that a refused change nobody waited for could be missed, so the whole change is waited for and not only the server's answer.

**The fault:** a member type made through the API with no alias, or one with a space in it, is answered 500 after it was saved. It stays in the list with that alias and no file.
`packages/server/src/adapters/content.ts`, `create`: the type is saved before its file is written, and only the file's writer checks the alias.

**The load tests and benchmarks:** `memory-512`, `memory-shed` and `concurrency` already checked their answers. `large-site`, `media-library`, `affected-items` and `language-setting` now
check each change and each page rendered. `large-site` also asked for the pages it had moved at their old addresses, timing pages not found: it follows them now.
