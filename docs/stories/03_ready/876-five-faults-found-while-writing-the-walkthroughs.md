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
4. **"Yours to decide" is shown to the person who sent the workspace,** where nobody else is told they can't approve it.
   `approvals approve` then refuses: "There is no stage waiting for your decision".
5. **Removing a field in a workspace can do nothing and say it worked.** Open a workspace, add a field to a type in Main, then
   `types property remove … --workspace`. The type is then as it was when the workspace opened, so nothing is recorded as changed: `diff`,
   the request and the publish all leave it out, and the field stays in Main. Nothing is lost.

## Acceptance criteria

- [ ] `changes <id>` says how many files and pages the change holds, here and with `--profile`, with a test that reads the words.
- [ ] After an install, the message says what is so for that extension: live after a restart, or what else it waits for. It says nothing
      of screens running in a browser. The Marketplace and the command line say the same.
- [ ] "Set up approvals" and its Spanish name no section that doesn't exist, and following the walkthroughs fails where a command leaves out
      something the step gave it.
- [ ] "Yours to decide" is shown only to someone whose approval would be taken, in the Inbox and from the command line.
- [ ] Removing a field Main gained after the workspace opened is recorded, listed and asked for as any other removal is. The same is
      checked for a type, a language and a file, in the back office and from the command line.
- [ ] Each has a test that fails before its fix.
- [ ] No new command: these correct the ones there are.
- [ ] Release notes.
