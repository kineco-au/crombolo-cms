# 876 — Five faults found while writing the walkthroughs

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.116.0
**Depends on:** —

## Story

As someone following a walkthrough, I want what Crombolo tells me to be true, so that I don't act on something wrong.

## Context

Found on 2026-12-26 by running the steps of `873` and `874` on a new site at 0.115.0. The maintainer asked for them to be fixed in
0.116.0.

1. **`crombolo changes <id>` says "undefined page(s)".** The server answers `pages` as a number and `changes.ts` reads it as a list.
   With `-o json` the answer is right.
2. **Installing an extension says two things that are no longer so.** "Its server code runs only once your site's developers turn it on
   and deploy the site": it ran after a restart. "Its screens run in the browser of everyone who uses the back office"
   (`SCREENS_NOTICE`, `marketplace.ts`): since `431` its screens are described, and the back office draws them.
3. **"Set up approvals" passes `--section approvals`,** which `854` took away. The command leaves it out and says so, and the group is made.
4. **"Yours to decide" is shown to the person who sent the workspace,** though they can't approve it.
   `approvals approve` then refuses: "There is no stage waiting for your decision".
5. **Removing a field in a workspace can do nothing and say it worked.** Open a workspace, add a field to a type in Main, then
   `types property remove … --workspace`. The type is then as it was when the workspace opened, so nothing is recorded as changed: `diff`,
   the request and the publish all leave it out, and the field stays in Main. Nothing is lost.

## Acceptance criteria

- [x] `changes <id>` says how many files and pages the change holds, here and with `--profile`, with a test that reads the words.
- [x] After an install, the message says what is so for that extension: live after a restart, or what else it waits for. It says nothing
      of screens running in a browser. The Marketplace and the command line say the same.
- [x] "Set up approvals" and its Spanish name no section that doesn't exist, and following the walkthroughs fails where a command leaves out
      something the step gave it.
- [x] "Yours to decide" is shown only to someone whose approval would be taken, in the Inbox and from the command line.
- [x] Removing a field Main gained after the workspace opened is recorded, listed and asked for as any other removal is. The same is
      checked for a type, a language and a file, in the back office and from the command line.
- [x] Each has a test that fails before its fix.
- [x] No new command: these correct the ones there are.
- [x] Release notes.

## Implementation

1. `changes.ts` reads files and pages as a number or a list, so an older or newer site reads rightly. `tests/changes-cli.test.ts`.
2. `SCREENS_NOTICE` and the sentence about developers are gone. One with server code says "It takes effect when the site restarts.", and one
   an administrator turned off "… is turned off until it is enabled again." The command line prints the server's message.
3. `--section approvals` is out of the walkthroughs, and *Approvals* out of the back-office ones. `tests/docs-commands.test.ts` refuses a
   section that is gone in any doc's command, and `follow()` in `cli-site.integration.ts` fails on "is left out:". The integration files run
   only in CI, so that criterion waits for it.
4. A group's `mine` also counts someone who may only send back, as it draws the marks and *Send back*. The tag now reads `can.approve`
   of the part instead, in `workspace-review-model.js` and `workspace-requests.ts`, which an older site answers too. Whoever sent a
   workspace and is in the approving group still finds it in their Inbox and under `--waiting-for-me`, to send back.
5. The back office was already right: every request there brings the workspace's unchanged files to Main's first. The command line did not,
   and recorded the change against what the workspace opened with. A second change to a type the workspace had changed also replaced the
   first. `edit` in `workspace-schema.ts` now writes these: see `docs/workspaces.md`, "A change from the command line starts from Main as it
   is now". `tests/workspace-removals.test.ts`. No command removes a language or a stylesheet or script, so those are checked in the back
   office alone.
