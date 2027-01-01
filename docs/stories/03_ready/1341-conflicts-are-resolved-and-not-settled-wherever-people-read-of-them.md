# 1341 — Conflicts are resolved, and not settled, wherever people read of them

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1333

## Story

As someone with a conflict to answer, I want one word for it everywhere, so that the page, the command line and the docs are plainly about the same thing.

## Context

**Decided by the maintainer, 2027-01-01:** “resolve” in everything people read. `1333` changed the publish page of workspaces and changes. The rest still says “settle”. `crombolo workspace resolve` has the word already.

## What to build

1. **Releases in the back office:** the *Settle* button and its dialog (`releases-model.js`, `release-parts.js`), and the server's sentences for them (“… can’t be settled here.” in `releases.ts`, “Settle each conflict with the workspace whose value is taken.” in `release-routes.ts`, and what the release's activity says was *Settled*). 0.118.0 already took (`1325`): the *Resolve* button of a release and the title and button of its dialog, *Resolve* in a workspace's go-live panel and in the list of workspaces, “Resolve its conflicts in the workspace first.”, and “Resolved: kept …”. Left here: the server's sentences for releases and what a release's activity says.
2. **`crombolo release resolve`** in place of `release settle`, and **`--resolve`** in place of `--settle` on `workspace publish`, `changes publish` and `release publish` (`publish-command.ts`), and wherever the same flag is taken. The old command and flag go on working, and are not in the help. The JSON keeps the fields it has.
3. **The rest of the command line's words:**
   - help: `release new`, `add` and `publish`, `workspace send`, `status` and `resolve`, `changes send-back`, and `--take` (`support/releases.ts`);
   - output: `support/linked-workspaces.ts` (“… to settle”), `support/kinds.ts`, `support/import-staging.ts`, and `workspace resolve` and `pull`.
4. **The server's other sentences about a conflict:** `workspaces.ts` (“Settle each conflict with "mine" or "theirs".”), `import-staging.ts`, `change-transfer.ts`, `schema-transfer.ts` and `extension-versions.ts`.
5. **The docs and guides:** `docs/workspaces.md`, `docs/changes.md`, `docs/content-transfer.md`, `docs/operations.md` and the demo site's guides, then `bun run generate`.

**What stays.** Names in the code, and the API's paths and fields (`POST /{key}/settle`, `settle`). Also “settle” where no conflict is meant: `crombolo upgrade check` and a start that is refused ask for something to be put right, which is a word of their own to choose.

**`--resolve` is taken already,** with another meaning: an answer to a finding, as `<key>=<answer>`, on `site apply`, `site revert`, `users import` and `members import`. None of those has `--settle`. Before building, check that no command would have both, and that the help of each says which it is.

## Acceptance criteria

- [ ] No screen, help, output or guide says a conflict is settled.
- [ ] `release settle` and `--settle` still work, answer as before, and are not in the help.
- [ ] The browser tests that find a button by its name find the new one.
